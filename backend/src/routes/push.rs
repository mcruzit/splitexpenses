use axum::{
    extract::{Path, State},
    http::StatusCode,
    Json,
};
use serde::Deserialize;
use serde_json::{json, Value};

use crate::error::{AppError, AppResult};
use crate::state::AppState;

pub async fn get_vapid_public_key(State(state): State<AppState>) -> AppResult<Json<Value>> {
    match &state.config.vapid_public_key {
        Some(key) if !key.is_empty() => Ok(Json(json!({ "public_key": key }))),
        _ => Err(AppError::internal(
            "VAPID_NOT_CONFIGURED",
            "La clave pública VAPID no está configurada en el servidor.",
        )),
    }
}

#[derive(Debug, Deserialize)]
pub struct PushSubscribeRequest {
    pub subscription: Value,
}

pub async fn subscribe_push_notification(
    State(state): State<AppState>,
    Path(group_uuid): Path<String>,
    Json(payload): Json<PushSubscribeRequest>,
) -> AppResult<(StatusCode, Json<Value>)> {
    let endpoint = payload
        .subscription
        .get("endpoint")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            AppError::bad_request(
                "INVALID_PUSH_SUBSCRIPTION",
                "La suscripción push debe incluir un endpoint válido.",
            )
        })?;

    let group_id: Option<i32> = sqlx::query_scalar("SELECT id FROM groups WHERE uuid = $1")
        .bind(&group_uuid)
        .fetch_optional(&state.pool)
        .await?;

    let Some(group_id) = group_id else {
        return Err(AppError::not_found(
            "GROUP_NOT_FOUND",
            "Grupo no encontrado.",
        ));
    };

    let _ = endpoint;

    sqlx::query(
        r#"
        INSERT INTO push_subscriptions (subscription_info, group_id)
        VALUES ($1, $2)
        ON CONFLICT (group_id, (subscription_info->>'endpoint'))
        DO UPDATE SET subscription_info = EXCLUDED.subscription_info
        "#,
    )
    .bind(&payload.subscription)
    .bind(group_id)
    .execute(&state.pool)
    .await?;

    Ok((
        StatusCode::CREATED,
        Json(json!({ "message": "Suscripción guardada." })),
    ))
}
