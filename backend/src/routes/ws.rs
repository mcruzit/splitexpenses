use axum::{
    extract::{
        ws::{Message, WebSocket, WebSocketUpgrade},
        Path, State,
    },
    response::IntoResponse,
};
use futures_util::{SinkExt, StreamExt};
use serde::Deserialize;
use tokio::sync::mpsc;
use uuid::Uuid;

use crate::state::AppState;

#[derive(Debug, Deserialize)]
struct WsIncomingMessage {
    #[serde(rename = "type")]
    msg_type: Option<String>,
    uuid: Option<String>,
}

pub async fn ws_handler(
    ws: WebSocketUpgrade,
    Path(group_uuid): Path<String>,
    State(state): State<AppState>,
) -> impl IntoResponse {
    ws.on_upgrade(move |socket| handle_socket(socket, group_uuid, state))
}

async fn handle_socket(socket: WebSocket, initial_uuid: String, state: AppState) {
    let conn_id = Uuid::new_v4();
    let (mut sender, mut receiver) = socket.split();
    let (tx, mut rx) = mpsc::unbounded_channel::<Message>();

    if !initial_uuid.trim().is_empty() {
        state
            .notifications
            .subscribe_ws(initial_uuid.trim(), conn_id, tx.clone())
            .await;
    }

    let send_task = tokio::spawn(async move {
        while let Some(msg) = rx.recv().await {
            if sender.send(msg).await.is_err() {
                break;
            }
        }
    });

    while let Some(result) = receiver.next().await {
        match result {
            Ok(Message::Text(text)) => {
                if let Ok(data) = serde_json::from_str::<WsIncomingMessage>(&text) {
                    if data.msg_type.as_deref() == Some("subscribe") {
                        if let Some(new_uuid) = data.uuid.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                            state
                                .notifications
                                .subscribe_ws(new_uuid, conn_id, tx.clone())
                                .await;
                        }
                    }
                }
            }
            Ok(Message::Close(_)) => break,
            Ok(_) => {}
            Err(err) => {
                tracing::debug!(error = %err, conn_id = %conn_id, "WebSocket receive error");
                break;
            }
        }
    }

    state.notifications.unsubscribe_ws_all(conn_id).await;
    send_task.abort();
}
