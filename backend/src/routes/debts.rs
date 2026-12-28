use axum::{
    body::Bytes,
    extract::{Path, State},
    Json,
};
use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::error::{AppError, AppResult};
use crate::state::AppState;

#[derive(Debug, Deserialize)]
pub struct UpdateDebtRequest {
    pub is_paid: Option<bool>,
}

#[derive(Debug, Serialize)]
pub struct UpdateDebtResponse {
    pub id: i32,
    pub is_paid: bool,
    pub message: &'static str,
}

pub async fn update_debt_status(
    State(state): State<AppState>,
    Path((group_uuid, debt_id)): Path<(String, i32)>,
    body: Bytes,
) -> AppResult<Json<UpdateDebtResponse>> {
    let explicit_is_paid: Option<bool> = if body.is_empty() {
        None
    } else {
        let parsed: UpdateDebtRequest = serde_json::from_slice(&body).map_err(|_| {
            AppError::bad_request(
                "INVALID_JSON",
                "El cuerpo de la solicitud JSON no es válido.",
            )
        })?;
        parsed.is_paid
    };

    let updated: Option<(i32, bool)> = match explicit_is_paid {
        Some(value) => {
            sqlx::query_as(
                r#"
                UPDATE debts d
                SET is_paid = $1
                FROM groups g
                WHERE d.id = $2 AND d.group_id = g.id AND g.uuid = $3
                RETURNING d.id, d.is_paid
                "#,
            )
            .bind(value)
            .bind(debt_id)
            .bind(&group_uuid)
            .fetch_optional(&state.pool)
            .await?
        }
        None => {
            sqlx::query_as(
                r#"
                UPDATE debts d
                SET is_paid = NOT d.is_paid
                FROM groups g
                WHERE d.id = $1 AND d.group_id = g.id AND g.uuid = $2
                RETURNING d.id, d.is_paid
                "#,
            )
            .bind(debt_id)
            .bind(&group_uuid)
            .fetch_optional(&state.pool)
            .await?
        }
    };

    let Some((id, is_paid)) = updated else {
        return Err(AppError::not_found(
            "DEBT_NOT_FOUND",
            "Deuda no encontrada.",
        ));
    };

    state
        .notifications
        .broadcast_to_group(
            &group_uuid,
            json!({ "type": "GROUP_UPDATED", "uuid": group_uuid, "reason": "Debt status changed" }),
        )
        .await;

    Ok(Json(UpdateDebtResponse {
        id,
        is_paid,
        message: "Estado de la deuda actualizado.",
    }))
}
