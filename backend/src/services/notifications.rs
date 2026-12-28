use std::collections::HashMap;
use std::sync::Arc;

use axum::extract::ws::Message;
use futures_util::future::join_all;
use serde_json::{json, Value};
use sqlx::PgPool;
use tokio::sync::{mpsc, RwLock};
use uuid::Uuid;
use web_push::{
    ContentEncoding, HyperWebPushClient, SubscriptionInfo, VapidSignatureBuilder, WebPushClient,
    WebPushError, WebPushMessageBuilder,
};

#[derive(Clone)]
struct PushConfig {
    client: Arc<HyperWebPushClient>,
    private_key: String,
    subject: String,
}

#[derive(Clone)]
pub struct NotificationService {
    ws_groups: Arc<RwLock<HashMap<String, HashMap<Uuid, mpsc::UnboundedSender<Message>>>>>,
    push: Option<PushConfig>,
}

impl NotificationService {
    pub fn new(
        vapid_public_key: Option<String>,
        vapid_private_key: Option<String>,
        vapid_subject: String,
    ) -> Self {
        let push = match (vapid_public_key, vapid_private_key) {
            (Some(_pub), Some(priv_key)) => {
                let client = HyperWebPushClient::new();
                Some(PushConfig {
                    client: Arc::new(client),
                    private_key: priv_key,
                    subject: vapid_subject,
                })
            }
            _ => {
                tracing::warn!(
                    "ADVERTENCIA: Las claves VAPID no están configuradas. Las notificaciones push no funcionarán."
                );
                None
            }
        };

        Self {
            ws_groups: Arc::new(RwLock::new(HashMap::new())),
            push,
        }
    }

    pub async fn subscribe_ws(
        &self,
        group_uuid: &str,
        conn_id: Uuid,
        tx: mpsc::UnboundedSender<Message>,
    ) {
        let mut groups = self.ws_groups.write().await;
        groups
            .entry(group_uuid.to_string())
            .or_default()
            .insert(conn_id, tx);
        tracing::info!(group_uuid = %group_uuid, conn_id = %conn_id, "Client subscribed to group WS");
    }

    pub async fn unsubscribe_ws_all(&self, conn_id: Uuid) {
        let mut groups = self.ws_groups.write().await;
        groups.retain(|uuid, clients| {
            let removed = clients.remove(&conn_id).is_some();
            if removed {
                tracing::info!(group_uuid = %uuid, conn_id = %conn_id, "Client unsubscribed from group WS");
            }
            !clients.is_empty()
        });
    }

    pub async fn broadcast_to_group(&self, group_uuid: &str, message: Value) {
        let payload = match serde_json::to_string(&message) {
            Ok(p) => p,
            Err(err) => {
                tracing::error!(error = %err, "Failed to serialize WebSocket message");
                return;
            }
        };

        let mut stale_ids = Vec::new();
        {
            let groups = self.ws_groups.read().await;
            if let Some(clients) = groups.get(group_uuid) {
                for (&conn_id, tx) in clients {
                    if tx.send(Message::Text(payload.clone().into())).is_err() {
                        stale_ids.push(conn_id);
                    }
                }
            }
        }

        if !stale_ids.is_empty() {
            let mut groups = self.ws_groups.write().await;
            if let Some(clients) = groups.get_mut(group_uuid) {
                for conn_id in stale_ids {
                    clients.remove(&conn_id);
                }
                if clients.is_empty() {
                    groups.remove(group_uuid);
                }
            }
        }
    }

    pub fn build_push_payload(title: &str, body: &str, group_uuid: &str) -> String {
        json!({
            "title": title,
            "body": body,
            "data": {
                "uuid": group_uuid,
                "url": format!("/group/{group_uuid}")
            }
        })
        .to_string()
    }

    pub async fn fetch_group_subscriptions(pool: &PgPool, group_id: i32) -> Vec<Value> {
        sqlx::query_scalar::<_, Value>(
            "SELECT subscription_info FROM push_subscriptions WHERE group_id = $1",
        )
        .bind(group_id)
        .fetch_all(pool)
        .await
        .unwrap_or_else(|err| {
            tracing::error!(error = %err, group_id, "Fallo al leer suscripciones push");
            Vec::new()
        })
    }

    pub async fn send_push_to_group(
        &self,
        pool: &PgPool,
        group_id: i32,
        payload: &str,
        exclude_endpoint: Option<&str>,
    ) {
        if self.push.is_none() {
            return;
        }
        let subscriptions = Self::fetch_group_subscriptions(pool, group_id).await;
        self.send_push_to_subscriptions(pool, subscriptions, payload, exclude_endpoint)
            .await;
    }

    pub async fn send_push_to_subscriptions(
        &self,
        pool: &PgPool,
        subscriptions: Vec<Value>,
        payload: &str,
        exclude_endpoint: Option<&str>,
    ) {
        let Some(push_cfg) = self.push.clone() else {
            return;
        };

        let futures = subscriptions.into_iter().filter_map(|sub_val| {
            let endpoint = sub_val
                .get("endpoint")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string())?;

            if let Some(excluded) = exclude_endpoint {
                if endpoint == excluded {
                    return None;
                }
            }

            let pool = pool.clone();
            let push_cfg = push_cfg.clone();
            let payload = payload.to_string();

            Some(async move {
                let sub_info: SubscriptionInfo = match serde_json::from_value(sub_val) {
                    Ok(info) => info,
                    Err(err) => {
                        tracing::warn!(error = %err, endpoint = %endpoint, "Suscripción push inválida");
                        return;
                    }
                };

                let mut sig_builder =
                    match VapidSignatureBuilder::from_base64(&push_cfg.private_key, &sub_info) {
                        Ok(b) => b,
                        Err(err) => {
                            tracing::error!(error = %err, "Error inicializando firma VAPID");
                            return;
                        }
                    };
                sig_builder.add_claim("sub", push_cfg.subject.as_str());
                let signature = match sig_builder.build() {
                    Ok(sig) => sig,
                    Err(err) => {
                        tracing::error!(error = %err, "Error firmando VAPID");
                        return;
                    }
                };

                let mut builder = WebPushMessageBuilder::new(&sub_info);
                builder.set_payload(ContentEncoding::Aes128Gcm, payload.as_bytes());
                builder.set_vapid_signature(signature);

                let message = match builder.build() {
                    Ok(msg) => msg,
                    Err(err) => {
                        tracing::error!(error = %err, "Error construyendo mensaje push");
                        return;
                    }
                };

                match push_cfg.client.send(message).await {
                    Ok(()) => {}
                    Err(WebPushError::EndpointNotValid(_))
                    | Err(WebPushError::EndpointNotFound(_)) => {
                        tracing::info!(
                            endpoint = %endpoint,
                            "Suscripción expirada o inválida, eliminando"
                        );
                        let _ = sqlx::query(
                            "DELETE FROM push_subscriptions WHERE subscription_info->>'endpoint' = $1",
                        )
                        .bind(&endpoint)
                        .execute(&pool)
                        .await;
                    }
                    Err(err) => {
                        tracing::error!(error = %err, endpoint = %endpoint, "Error al enviar notificación push");
                    }
                }
            })
        });

        join_all(futures).await;
    }
}
