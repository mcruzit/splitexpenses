use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    Json,
};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use serde_json::json;
use sqlx::FromRow;

use crate::domain::currency::{normalize_currency, round_money, round_rate};
use crate::domain::expense::{
    build_validated_splits, normalize_category, normalize_date, SplitAmount, SplitInput,
};
use crate::error::{AppError, AppResult};
use crate::services::debt_service::recalculate_and_save_debts;
use crate::services::exchange_rate::ExchangeRateService;
use crate::services::notifications::NotificationService;
use crate::state::AppState;

#[derive(Debug, Deserialize)]
pub struct ExpenseRequest {
    pub description: Option<String>,
    pub amount: Option<Decimal>,
    pub currency: Option<String>,
    pub person_id: Option<i32>,
    pub date: Option<String>,
    pub category: Option<String>,
    pub split_type: Option<String>,
    pub splits: Option<Vec<SplitInput>>,
    pub exchange_rate: Option<Decimal>,
    pub rate_source: Option<String>,
}

#[derive(Debug, FromRow)]
struct GroupInfoRow {
    id: i32,
    name: String,
    default_currency: String,
    settlement_mode: String,
}

#[derive(Debug, FromRow)]
struct PersonSimpleRow {
    id: i32,
    name: String,
}

#[derive(Debug, FromRow)]
struct SavedExpenseRow {
    id: i32,
    group_id: i32,
    person_id: Option<i32>,
    description: String,
    amount: Decimal,
    currency: String,
    category: String,
    split_type: String,
    exchange_rate: Option<Decimal>,
    rate_source: Option<String>,
    date: String,
}

#[derive(Debug, Serialize)]
pub struct ExpenseResponse {
    pub id: i32,
    pub group_id: i32,
    pub person_id: Option<i32>,
    pub description: String,
    #[serde(with = "rust_decimal::serde::float")]
    pub amount: Decimal,
    pub currency: String,
    pub category: String,
    pub split_type: String,
    #[serde(with = "rust_decimal::serde::float_option")]
    pub exchange_rate: Option<Decimal>,
    pub rate_source: Option<String>,
    pub date: String,
    pub payer_name: String,
    pub splits: Vec<SplitAmount>,
}

fn client_endpoint(headers: &HeaderMap) -> Option<&str> {
    headers
        .get("x-client-endpoint")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty())
}

async fn resolve_expense_exchange_rate(
    fx: &ExchangeRateService,
    currency: &str,
    default_currency: &str,
    settlement_mode: &str,
    exchange_rate: Option<Decimal>,
    rate_source: Option<&str>,
) -> AppResult<(Option<Decimal>, Option<&'static str>)> {
    if currency == default_currency {
        return Ok((Some(Decimal::ONE), None));
    }

    if let Some(parsed) = exchange_rate {
        if parsed <= Decimal::ZERO {
            return Err(AppError::bad_request(
                "INVALID_EXCHANGE_RATE",
                "La tasa de cambio debe ser un número mayor a cero.",
            ));
        }
        let src = if rate_source == Some("manual") {
            "manual"
        } else {
            "auto"
        };
        return Ok((Some(round_rate(parsed)), Some(src)));
    }

    match fx.get_exchange_rate(currency, default_currency).await {
        Ok(data) => Ok((Some(data.rate), Some("auto"))),
        Err(_) => {
            if settlement_mode == "consolidated" {
                Err(AppError::bad_request(
                    "EXCHANGE_RATE_REQUIRED",
                    format!(
                        "No se pudo obtener la cotización automática de {currency} a {default_currency}. Ingresala manualmente."
                    ),
                ))
            } else {
                Ok((None, None))
            }
        }
    }
}

pub async fn add_expense_to_group(
    State(state): State<AppState>,
    Path(group_uuid): Path<String>,
    headers: HeaderMap,
    Json(payload): Json<ExpenseRequest>,
) -> AppResult<(StatusCode, Json<ExpenseResponse>)> {
    let clean_description = payload
        .description
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            AppError::bad_request(
                "INVALID_EXPENSE_FIELDS",
                "Descripción, monto válido y pagador son requeridos.",
            )
        })?
        .to_string();

    let amount = payload.amount.filter(|a| *a > Decimal::ZERO).ok_or_else(|| {
        AppError::bad_request(
            "INVALID_EXPENSE_FIELDS",
            "Descripción, monto válido y pagador son requeridos.",
        )
    })?;

    let person_id = payload.person_id.ok_or_else(|| {
        AppError::bad_request(
            "INVALID_EXPENSE_FIELDS",
            "Descripción, monto válido y pagador son requeridos.",
        )
    })?;

    let group: Option<GroupInfoRow> = sqlx::query_as(
        "SELECT id, name, default_currency, settlement_mode FROM groups WHERE uuid = $1",
    )
    .bind(&group_uuid)
    .fetch_optional(&state.pool)
    .await?;

    let Some(group) = group else {
        return Err(AppError::not_found(
            "GROUP_NOT_FOUND",
            "Grupo no encontrado.",
        ));
    };

    let default_currency = normalize_currency(Some(&group.default_currency));
    let people: Vec<PersonSimpleRow> =
        sqlx::query_as("SELECT id, name FROM persons WHERE group_id = $1 ORDER BY id")
            .bind(group.id)
            .fetch_all(&state.pool)
            .await?;

    let payer = people.iter().find(|p| p.id == person_id).ok_or_else(|| {
        AppError::bad_request(
            "PAYER_NOT_IN_GROUP",
            "La persona que pagó no pertenece al grupo.",
        )
    })?;
    let payer_name = payer.name.clone();
    let group_person_ids: Vec<i32> = people.iter().map(|p| p.id).collect();

    let safe_currency = normalize_currency(payload.currency.as_deref().or(Some(default_currency)));
    let safe_category = normalize_category(payload.category.as_deref());
    let safe_date = normalize_date(payload.date.as_deref());
    let (split_type, normalized_splits) = build_validated_splits(
        amount,
        payload.split_type.as_deref(),
        payload.splits.as_deref(),
        &group_person_ids,
    )?;

    let (exchange_rate, rate_source) = resolve_expense_exchange_rate(
        &state.exchange_rates,
        safe_currency,
        default_currency,
        &group.settlement_mode,
        payload.exchange_rate,
        payload.rate_source.as_deref(),
    )
    .await?;

    let rounded_amount = round_money(amount);

    let mut tx = state.pool.begin().await?;
    let saved: SavedExpenseRow = sqlx::query_as(
        r#"
        INSERT INTO expenses (group_id, person_id, description, amount, currency, category, split_type, exchange_rate, rate_source, date)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        RETURNING id, group_id, person_id, description, amount, currency, category, split_type, exchange_rate, rate_source, TO_CHAR(date, 'YYYY-MM-DD') AS date
        "#,
    )
    .bind(group.id)
    .bind(person_id)
    .bind(&clean_description)
    .bind(rounded_amount)
    .bind(safe_currency)
    .bind(safe_category)
    .bind(split_type)
    .bind(exchange_rate)
    .bind(rate_source)
    .bind(safe_date)
    .fetch_one(&mut *tx)
    .await?;

    for split in &normalized_splits {
        sqlx::query(
            "INSERT INTO expense_splits (expense_id, person_id, amount) VALUES ($1, $2, $3)",
        )
        .bind(saved.id)
        .bind(split.person_id)
        .bind(split.amount)
        .execute(&mut *tx)
        .await?;
    }

    tx.commit().await?;

    recalculate_and_save_debts(&state.pool, &state.exchange_rates, group.id).await?;

    let push_payload = NotificationService::build_push_payload(
        "Nuevo Gasto Añadido",
        &format!("Se ha añadido un nuevo gasto: \"{clean_description}\"."),
        &group_uuid,
    );
    state
        .notifications
        .send_push_to_group(&state.pool, group.id, &push_payload, client_endpoint(&headers))
        .await;
    state
        .notifications
        .broadcast_to_group(
            &group_uuid,
            json!({ "type": "GROUP_UPDATED", "uuid": group_uuid, "reason": "New expense added" }),
        )
        .await;

    Ok((
        StatusCode::CREATED,
        Json(ExpenseResponse {
            id: saved.id,
            group_id: saved.group_id,
            person_id: saved.person_id,
            description: saved.description,
            amount: round_money(saved.amount),
            currency: saved.currency,
            category: saved.category,
            split_type: saved.split_type,
            exchange_rate: saved.exchange_rate,
            rate_source: saved.rate_source,
            date: saved.date,
            payer_name,
            splits: normalized_splits,
        }),
    ))
}

#[derive(Debug, FromRow)]
struct ExistingExpenseRow {
    date: String,
    category: String,
    currency: String,
    exchange_rate: Option<Decimal>,
    rate_source: Option<String>,
}

pub async fn update_expense(
    State(state): State<AppState>,
    Path((group_uuid, expense_id)): Path<(String, i32)>,
    headers: HeaderMap,
    Json(payload): Json<ExpenseRequest>,
) -> AppResult<Json<ExpenseResponse>> {
    let clean_description = payload
        .description
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            AppError::bad_request(
                "INVALID_EXPENSE_FIELDS",
                "Descripción, monto y un pagador válido son requeridos.",
            )
        })?
        .to_string();

    let amount = payload.amount.filter(|a| *a > Decimal::ZERO).ok_or_else(|| {
        AppError::bad_request(
            "INVALID_EXPENSE_FIELDS",
            "Descripción, monto y un pagador válido son requeridos.",
        )
    })?;

    let person_id = payload.person_id.ok_or_else(|| {
        AppError::bad_request(
            "INVALID_EXPENSE_FIELDS",
            "Descripción, monto y un pagador válido son requeridos.",
        )
    })?;

    let group: Option<GroupInfoRow> = sqlx::query_as(
        "SELECT id, name, default_currency, settlement_mode FROM groups WHERE uuid = $1",
    )
    .bind(&group_uuid)
    .fetch_optional(&state.pool)
    .await?;

    let Some(group) = group else {
        return Err(AppError::not_found(
            "GROUP_NOT_FOUND",
            "Grupo no encontrado.",
        ));
    };

    let existing: Option<ExistingExpenseRow> = sqlx::query_as(
        r#"
        SELECT TO_CHAR(date, 'YYYY-MM-DD') AS date, category, currency, exchange_rate, rate_source
        FROM expenses
        WHERE id = $1 AND group_id = $2
        "#,
    )
    .bind(expense_id)
    .bind(group.id)
    .fetch_optional(&state.pool)
    .await?;

    let Some(existing) = existing else {
        return Err(AppError::not_found(
            "EXPENSE_NOT_FOUND",
            "Gasto no encontrado.",
        ));
    };

    let default_currency = normalize_currency(Some(&group.default_currency));
    let people: Vec<PersonSimpleRow> =
        sqlx::query_as("SELECT id, name FROM persons WHERE group_id = $1 ORDER BY id")
            .bind(group.id)
            .fetch_all(&state.pool)
            .await?;

    let payer = people.iter().find(|p| p.id == person_id).ok_or_else(|| {
        AppError::bad_request(
            "PAYER_NOT_IN_GROUP",
            "La persona que pagó no pertenece al grupo.",
        )
    })?;
    let payer_name = payer.name.clone();
    let group_person_ids: Vec<i32> = people.iter().map(|p| p.id).collect();

    let safe_currency = normalize_currency(
        payload
            .currency
            .as_deref()
            .or(Some(existing.currency.as_str()))
            .or(Some(default_currency)),
    );
    let safe_category = payload
        .category
        .as_deref()
        .map(|c| normalize_category(Some(c)))
        .unwrap_or_else(|| normalize_category(Some(&existing.category)));
    let safe_date = match payload.date.as_deref() {
        Some(d) if !d.trim().is_empty() => normalize_date(Some(d)),
        _ => normalize_date(Some(&existing.date)),
    };

    let (split_type, normalized_splits) = build_validated_splits(
        amount,
        payload.split_type.as_deref(),
        payload.splits.as_deref(),
        &group_person_ids,
    )?;

    let same_currency_as_before = safe_currency == normalize_currency(Some(&existing.currency));
    let effective_rate = if payload.exchange_rate.is_some() {
        payload.exchange_rate
    } else if same_currency_as_before {
        existing.exchange_rate
    } else {
        None
    };
    let effective_source = if payload.exchange_rate.is_some() {
        payload.rate_source.as_deref()
    } else if same_currency_as_before {
        existing.rate_source.as_deref()
    } else {
        None
    };

    let (exchange_rate, rate_source) = resolve_expense_exchange_rate(
        &state.exchange_rates,
        safe_currency,
        default_currency,
        &group.settlement_mode,
        effective_rate,
        effective_source,
    )
    .await?;

    let rounded_amount = round_money(amount);

    let mut tx = state.pool.begin().await?;
    let updated: SavedExpenseRow = sqlx::query_as(
        r#"
        UPDATE expenses
        SET description = $1, amount = $2, currency = $3, person_id = $4, category = $5,
            split_type = $6, exchange_rate = $7, rate_source = $8, date = $9
        WHERE id = $10 AND group_id = $11
        RETURNING id, group_id, person_id, description, amount, currency, category, split_type, exchange_rate, rate_source, TO_CHAR(date, 'YYYY-MM-DD') AS date
        "#,
    )
    .bind(&clean_description)
    .bind(rounded_amount)
    .bind(safe_currency)
    .bind(person_id)
    .bind(safe_category)
    .bind(split_type)
    .bind(exchange_rate)
    .bind(rate_source)
    .bind(safe_date)
    .bind(expense_id)
    .bind(group.id)
    .fetch_one(&mut *tx)
    .await?;

    sqlx::query("DELETE FROM expense_splits WHERE expense_id = $1")
        .bind(expense_id)
        .execute(&mut *tx)
        .await?;

    for split in &normalized_splits {
        sqlx::query(
            "INSERT INTO expense_splits (expense_id, person_id, amount) VALUES ($1, $2, $3)",
        )
        .bind(expense_id)
        .bind(split.person_id)
        .bind(split.amount)
        .execute(&mut *tx)
        .await?;
    }

    tx.commit().await?;

    recalculate_and_save_debts(&state.pool, &state.exchange_rates, group.id).await?;

    let push_payload = NotificationService::build_push_payload(
        &format!("Grupo: {}", group.name),
        &format!("Se ha actualizado el gasto: \"{}\".", updated.description),
        &group_uuid,
    );
    state
        .notifications
        .send_push_to_group(&state.pool, group.id, &push_payload, client_endpoint(&headers))
        .await;
    state
        .notifications
        .broadcast_to_group(
            &group_uuid,
            json!({ "type": "GROUP_UPDATED", "uuid": group_uuid, "reason": "Expense updated" }),
        )
        .await;

    Ok(Json(ExpenseResponse {
        id: updated.id,
        group_id: updated.group_id,
        person_id: updated.person_id,
        description: updated.description,
        amount: round_money(updated.amount),
        currency: updated.currency,
        category: updated.category,
        split_type: updated.split_type,
        exchange_rate: updated.exchange_rate,
        rate_source: updated.rate_source,
        date: updated.date,
        payer_name,
        splits: normalized_splits,
    }))
}

pub async fn delete_expense(
    State(state): State<AppState>,
    Path((group_uuid, expense_id)): Path<(String, i32)>,
    headers: HeaderMap,
) -> AppResult<StatusCode> {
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

    let deleted = sqlx::query("DELETE FROM expenses WHERE id = $1 AND group_id = $2")
        .bind(expense_id)
        .bind(group_id)
        .execute(&state.pool)
        .await?;

    if deleted.rows_affected() == 0 {
        return Err(AppError::not_found(
            "EXPENSE_NOT_FOUND",
            "Gasto no encontrado.",
        ));
    }

    recalculate_and_save_debts(&state.pool, &state.exchange_rates, group_id).await?;

    let push_payload = NotificationService::build_push_payload(
        "Grupo Actualizado",
        "Se ha eliminado un gasto.",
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
            json!({ "type": "GROUP_UPDATED", "uuid": group_uuid, "reason": "Expense deleted" }),
        )
        .await;

    Ok(StatusCode::NO_CONTENT)
}
