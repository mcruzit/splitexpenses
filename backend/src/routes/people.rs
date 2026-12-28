use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    Json,
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::json;
use sqlx::FromRow;

use crate::error::{AppError, AppResult};
use crate::services::debt_service::recalculate_and_save_debts;
use crate::services::notifications::NotificationService;
use crate::state::AppState;

#[derive(Debug, Serialize, FromRow)]
pub struct PersonResponse {
    pub id: i32,
    pub group_id: i32,
    pub name: String,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Deserialize)]
pub struct PersonRequest {
    pub name: Option<String>,
}

fn client_endpoint(headers: &HeaderMap) -> Option<&str> {
    headers
        .get("x-client-endpoint")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty())
}

pub async fn add_person_to_group(
    State(state): State<AppState>,
    Path(group_uuid): Path<String>,
    headers: HeaderMap,
    Json(payload): Json<PersonRequest>,
) -> AppResult<(StatusCode, Json<PersonResponse>)> {
    let clean_name = payload
        .name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            AppError::bad_request("INVALID_PERSON_NAME", "El nombre de la persona es requerido.")
        })?;

    let group: Option<(i32, String)> =
        sqlx::query_as("SELECT id, name FROM groups WHERE uuid = $1")
            .bind(&group_uuid)
            .fetch_optional(&state.pool)
            .await?;

    let Some((group_id, group_name)) = group else {
        return Err(AppError::not_found(
            "GROUP_NOT_FOUND",
            "Grupo no encontrado.",
        ));
    };

    let person: PersonResponse = sqlx::query_as(
        "INSERT INTO persons (group_id, name) VALUES ($1, $2) RETURNING id, group_id, name, created_at",
    )
    .bind(group_id)
    .bind(clean_name)
    .fetch_one(&state.pool)
    .await
    .map_err(|err| {
        if let sqlx::Error::Database(db_err) = &err {
            if db_err.code().as_deref() == Some("23505") {
                return AppError::conflict(
                    "PERSON_ALREADY_EXISTS",
                    "Una persona con este nombre ya existe en el grupo.",
                );
            }
        }
        AppError::Database(err)
    })?;

    recalculate_and_save_debts(&state.pool, &state.exchange_rates, group_id).await?;

    let push_payload = NotificationService::build_push_payload(
        &format!("Grupo: {group_name}"),
        &format!("{clean_name} se ha unido al grupo."),
        &group_uuid,
    );
    state
        .notifications
        .send_push_to_group(&state.pool, group_id, &push_payload, client_endpoint(&headers))
        .await;
    state
        .notifications
        .broadcast_to_group(
            &group_uuid,
            json!({ "type": "GROUP_UPDATED", "uuid": group_uuid, "reason": "Person added" }),
        )
        .await;

    Ok((StatusCode::CREATED, Json(person)))
}

#[derive(Debug, FromRow)]
struct UpdatedPersonRow {
    id: i32,
    group_id: i32,
    name: String,
    created_at: DateTime<Utc>,
    group_name: String,
}

pub async fn update_person(
    State(state): State<AppState>,
    Path((group_uuid, person_id)): Path<(String, i32)>,
    headers: HeaderMap,
    Json(payload): Json<PersonRequest>,
) -> AppResult<Json<PersonResponse>> {
    let clean_name = payload
        .name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| AppError::bad_request("INVALID_PERSON_NAME", "El nombre es requerido."))?;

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

    let updated: Option<UpdatedPersonRow> = sqlx::query_as(
        r#"
        UPDATE persons p SET name = $1
        FROM groups g
        WHERE p.id = $2 AND p.group_id = g.id AND g.uuid = $3
        RETURNING p.id, p.group_id, p.name, p.created_at, g.name AS group_name
        "#,
    )
    .bind(clean_name)
    .bind(person_id)
    .bind(&group_uuid)
    .fetch_optional(&state.pool)
    .await
    .map_err(|err| {
        if let sqlx::Error::Database(db_err) = &err {
            if db_err.code().as_deref() == Some("23505") {
                return AppError::conflict(
                    "PERSON_ALREADY_EXISTS",
                    "Ya existe una persona con ese nombre en el grupo.",
                );
            }
        }
        AppError::Database(err)
    })?;

    let Some(row) = updated else {
        return Err(AppError::not_found(
            "PERSON_NOT_FOUND",
            "Persona no encontrada en el grupo especificado.",
        ));
    };

    let push_payload = NotificationService::build_push_payload(
        &format!("Grupo: {}", row.group_name),
        &format!(
            "El nombre de una persona ha sido actualizado a \"{}\".",
            row.name
        ),
        &group_uuid,
    );
    state
        .notifications
        .send_push_to_group(&state.pool, group_id, &push_payload, client_endpoint(&headers))
        .await;
    state
        .notifications
        .broadcast_to_group(
            &group_uuid,
            json!({ "type": "GROUP_UPDATED", "uuid": group_uuid, "reason": "Person updated" }),
        )
        .await;

    Ok(Json(PersonResponse {
        id: row.id,
        group_id: row.group_id,
        name: row.name,
        created_at: row.created_at,
    }))
}

pub async fn delete_person(
    State(state): State<AppState>,
    Path((group_uuid, person_id)): Path<(String, i32)>,
    headers: HeaderMap,
) -> AppResult<StatusCode> {
    let group: Option<(i32, String)> =
        sqlx::query_as("SELECT id, name FROM groups WHERE uuid = $1")
            .bind(&group_uuid)
            .fetch_optional(&state.pool)
            .await?;

    let Some((group_id, group_name)) = group else {
        return Err(AppError::not_found(
            "GROUP_NOT_FOUND",
            "Grupo no encontrado.",
        ));
    };

    let belongs: Option<i32> = sqlx::query_scalar(
        "SELECT p.id FROM persons p JOIN groups g ON p.group_id = g.id WHERE p.id = $1 AND g.uuid = $2",
    )
    .bind(person_id)
    .bind(&group_uuid)
    .fetch_optional(&state.pool)
    .await?;

    if belongs.is_none() {
        return Err(AppError::not_found(
            "PERSON_NOT_FOUND",
            "La persona no pertenece al grupo especificado o no existe.",
        ));
    }

    let has_expense: Option<i32> =
        sqlx::query_scalar("SELECT id FROM expenses WHERE person_id = $1 LIMIT 1")
            .bind(person_id)
            .fetch_optional(&state.pool)
            .await?;
    if has_expense.is_some() {
        return Err(AppError::conflict(
            "PERSON_HAS_EXPENSES",
            "No se puede eliminar a una persona con gastos registrados. Elimina sus gastos primero.",
        ));
    }

    let has_split: Option<i32> =
        sqlx::query_scalar("SELECT id FROM expense_splits WHERE person_id = $1 LIMIT 1")
            .bind(person_id)
            .fetch_optional(&state.pool)
            .await?;
    if has_split.is_some() {
        return Err(AppError::conflict(
            "PERSON_HAS_SPLITS",
            "No se puede eliminar a una persona que participa en gastos registrados. Editá o eliminá esos gastos primero.",
        ));
    }

    sqlx::query("DELETE FROM persons WHERE id = $1")
        .bind(person_id)
        .execute(&state.pool)
        .await?;

    recalculate_and_save_debts(&state.pool, &state.exchange_rates, group_id).await?;

    let push_payload = NotificationService::build_push_payload(
        &format!("Grupo: {group_name}"),
        "Una persona ha sido eliminada del grupo.",
        &group_uuid,
    );
    state
        .notifications
        .send_push_to_group(&state.pool, group_id, &push_payload, client_endpoint(&headers))
        .await;
    state
        .notifications
        .broadcast_to_group(
            &group_uuid,
            json!({ "type": "GROUP_UPDATED", "uuid": group_uuid, "reason": "Person deleted" }),
        )
        .await;

    Ok(StatusCode::NO_CONTENT)
}
