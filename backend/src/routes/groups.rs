use std::collections::{BTreeMap, HashMap};

use axum::{
    extract::{Path, State},
    http::StatusCode,
    Json,
};
use chrono::{DateTime, Utc};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use serde_json::json;
use sqlx::FromRow;
use uuid::Uuid;

use crate::domain::currency::{normalize_currency, round_money};
use crate::domain::debt::{
    compute_balances_and_debts, compute_consolidated_total, DebtExpenseInput, PersonBalance,
    PersonBrief,
};
use crate::domain::expense::SplitAmount;
use crate::error::{AppError, AppResult};
use crate::services::debt_service::{recalculate_and_save_debts, resolve_missing_rates_for_group};
use crate::services::notifications::NotificationService;
use crate::state::AppState;

#[derive(Debug, Serialize, FromRow)]
pub struct GroupRow {
    pub id: i32,
    pub uuid: String,
    pub name: String,
    pub default_currency: String,
    pub settlement_mode: String,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Serialize, FromRow)]
pub struct PersonDto {
    pub id: i32,
    pub group_id: i32,
    pub name: String,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, FromRow)]
struct ExpenseDbRow {
    id: i32,
    group_id: i32,
    description: String,
    currency: String,
    amount: Decimal,
    person_id: Option<i32>,
    category: String,
    split_type: String,
    exchange_rate: Option<Decimal>,
    rate_source: Option<String>,
    date: String,
    payer_name: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct ExpenseDto {
    pub id: i32,
    pub group_id: i32,
    pub description: String,
    pub currency: String,
    #[serde(with = "rust_decimal::serde::float")]
    pub amount: Decimal,
    pub person_id: Option<i32>,
    pub category: String,
    pub split_type: String,
    #[serde(with = "rust_decimal::serde::float_option")]
    pub exchange_rate: Option<Decimal>,
    pub rate_source: Option<String>,
    pub date: String,
    pub payer_name: String,
    pub splits: Vec<SplitAmount>,
}

#[derive(Debug, FromRow)]
struct SplitDbRow {
    expense_id: i32,
    person_id: i32,
    amount: Decimal,
}

#[derive(Debug, FromRow)]
struct DebtDbRow {
    id: i32,
    from_person_id: i32,
    to_person_id: i32,
    amount: Decimal,
    currency: String,
    is_paid: bool,
}

#[derive(Debug, Serialize)]
pub struct DebtDto {
    pub id: i32,
    pub from_person_id: i32,
    pub to_person_id: i32,
    #[serde(with = "rust_decimal::serde::float")]
    pub amount: Decimal,
    pub currency: String,
    pub is_paid: bool,
}

#[derive(Debug, Serialize)]
pub struct GroupDetailResponse {
    pub id: i32,
    pub uuid: String,
    pub name: String,
    pub default_currency: String,
    pub settlement_mode: String,
    pub created_at: DateTime<Utc>,
    pub people: Vec<PersonDto>,
    pub expenses: Vec<ExpenseDto>,
    pub debts: Vec<DebtDto>,
    pub balances: BTreeMap<String, Vec<PersonBalance>>,
    #[serde(with = "rust_decimal::serde::float_option")]
    pub consolidated_total: Option<Decimal>,
}

#[derive(Debug, Deserialize)]
pub struct CreateGroupRequest {
    pub name: Option<String>,
    pub default_currency: Option<String>,
    pub settlement_mode: Option<String>,
}

pub async fn create_group(
    State(state): State<AppState>,
    Json(payload): Json<CreateGroupRequest>,
) -> AppResult<(StatusCode, Json<GroupRow>)> {
    let clean_name = payload
        .name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            AppError::bad_request("INVALID_GROUP_NAME", "El nombre del grupo es requerido.")
        })?;

    let uuid = Uuid::new_v4().to_string();
    let safe_currency = normalize_currency(payload.default_currency.as_deref());
    let safe_mode = if payload.settlement_mode.as_deref() == Some("consolidated") {
        "consolidated"
    } else {
        "per_currency"
    };

    let group: GroupRow = sqlx::query_as(
        "INSERT INTO groups (name, uuid, default_currency, settlement_mode) VALUES ($1, $2, $3, $4) RETURNING id, uuid, name, default_currency, settlement_mode, created_at",
    )
    .bind(clean_name)
    .bind(&uuid)
    .bind(safe_currency)
    .bind(safe_mode)
    .fetch_one(&state.pool)
    .await?;

    Ok((StatusCode::CREATED, Json(group)))
}

pub async fn get_group(
    State(state): State<AppState>,
    Path(group_uuid): Path<String>,
) -> AppResult<Json<GroupDetailResponse>> {
    let group: Option<GroupRow> = sqlx::query_as(
        "SELECT id, uuid, name, default_currency, settlement_mode, created_at FROM groups WHERE uuid = $1",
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

    let default_currency = normalize_currency(Some(&group.default_currency)).to_string();
    let settlement_mode = if group.settlement_mode == "consolidated" {
        "consolidated".to_string()
    } else {
        "per_currency".to_string()
    };

    let people: Vec<PersonDto> = sqlx::query_as(
        "SELECT id, group_id, name, created_at FROM persons WHERE group_id = $1 ORDER BY name",
    )
    .bind(group.id)
    .fetch_all(&state.pool)
    .await?;

    let expense_rows: Vec<ExpenseDbRow> = sqlx::query_as(
        r#"
        SELECT e.id, e.group_id, e.description, e.currency, e.amount, e.person_id, e.category,
               e.split_type, e.exchange_rate, e.rate_source,
               TO_CHAR(e.date, 'YYYY-MM-DD') AS date,
               p.name AS payer_name
        FROM expenses e
        LEFT JOIN persons p ON e.person_id = p.id
        WHERE e.group_id = $1
        ORDER BY e.date DESC, e.created_at DESC
        "#,
    )
    .bind(group.id)
    .fetch_all(&state.pool)
    .await?;

    let split_rows: Vec<SplitDbRow> = sqlx::query_as(
        r#"
        SELECT es.expense_id, es.person_id, es.amount
        FROM expense_splits es
        JOIN expenses e ON es.expense_id = e.id
        WHERE e.group_id = $1
        "#,
    )
    .bind(group.id)
    .fetch_all(&state.pool)
    .await?;

    let mut splits_by_expense: HashMap<i32, Vec<SplitAmount>> = HashMap::new();
    for split in split_rows {
        splits_by_expense
            .entry(split.expense_id)
            .or_default()
            .push(SplitAmount {
                person_id: split.person_id,
                amount: round_money(split.amount),
            });
    }

    let mut expenses = Vec::with_capacity(expense_rows.len());
    let mut debt_inputs = Vec::with_capacity(expense_rows.len());

    for row in expense_rows {
        let splits = splits_by_expense.remove(&row.id).unwrap_or_default();
        let curr = normalize_currency(Some(&row.currency)).to_string();
        debt_inputs.push(DebtExpenseInput {
            person_id: row.person_id,
            amount: row.amount,
            currency: curr.clone(),
            exchange_rate: row.exchange_rate,
            splits: splits.clone(),
        });
        expenses.push(ExpenseDto {
            id: row.id,
            group_id: row.group_id,
            description: row.description,
            currency: curr,
            amount: round_money(row.amount),
            person_id: row.person_id,
            category: if row.category.is_empty() {
                "otros".to_string()
            } else {
                row.category
            },
            split_type: if row.split_type.is_empty() {
                "equal".to_string()
            } else {
                row.split_type
            },
            exchange_rate: row.exchange_rate,
            rate_source: row.rate_source,
            date: row.date,
            payer_name: row.payer_name.unwrap_or_else(|| "N/A".to_string()),
            splits,
        });
    }

    let debt_rows: Vec<DebtDbRow> = sqlx::query_as(
        r#"
        SELECT d.id, d.from_person_id, d.to_person_id, d.amount, d.currency, d.is_paid
        FROM debts d
        WHERE d.group_id = $1
        ORDER BY d.is_paid ASC, d.amount DESC
        "#,
    )
    .bind(group.id)
    .fetch_all(&state.pool)
    .await?;

    let debts: Vec<DebtDto> = debt_rows
        .into_iter()
        .map(|d| DebtDto {
            id: d.id,
            from_person_id: d.from_person_id,
            to_person_id: d.to_person_id,
            amount: round_money(d.amount),
            currency: normalize_currency(Some(&d.currency)).to_string(),
            is_paid: d.is_paid,
        })
        .collect();

    let people_brief: Vec<PersonBrief> = people
        .iter()
        .map(|p| PersonBrief {
            id: p.id,
            name: p.name.clone(),
        })
        .collect();

    let computed = compute_balances_and_debts(
        &people_brief,
        &debt_inputs,
        &settlement_mode,
        &default_currency,
    );
    let consolidated_total = compute_consolidated_total(&debt_inputs, &default_currency);

    Ok(Json(GroupDetailResponse {
        id: group.id,
        uuid: group.uuid,
        name: group.name,
        default_currency,
        settlement_mode,
        created_at: group.created_at,
        people,
        expenses,
        debts,
        balances: computed.balances_by_currency,
        consolidated_total,
    }))
}

#[derive(Debug, Deserialize)]
pub struct GroupSummariesRequest {
    pub uuids: Option<Vec<String>>,
}

#[derive(Debug, FromRow)]
struct GroupSummaryBaseRow {
    id: i32,
    uuid: String,
    name: String,
    default_currency: String,
    settlement_mode: String,
}

#[derive(Debug, FromRow)]
struct GroupPersonNameRow {
    group_id: i32,
    name: String,
}

#[derive(Debug, FromRow)]
struct GroupExpenseSummaryRow {
    group_id: i32,
    currency: String,
    amount: Decimal,
    exchange_rate: Option<Decimal>,
}

#[derive(Debug, FromRow)]
struct GroupDebtStatsRow {
    group_id: i32,
    total_debts_count: i32,
    pending_debts_count: i32,
}

#[derive(Debug, Serialize)]
pub struct GroupSummaryDto {
    pub id: i32,
    pub uuid: String,
    pub name: String,
    pub default_currency: String,
    pub settlement_mode: String,
    pub people_count: usize,
    pub initials: Vec<String>,
    pub totals_by_currency: BTreeMap<String, f64>,
    #[serde(with = "rust_decimal::serde::float_option")]
    pub consolidated_total: Option<Decimal>,
    pub total_debts_count: i32,
    pub pending_debts_count: i32,
}

pub async fn get_group_summaries(
    State(state): State<AppState>,
    Json(payload): Json<GroupSummariesRequest>,
) -> AppResult<Json<Vec<GroupSummaryDto>>> {
    let uuids: Vec<String> = payload
        .uuids
        .unwrap_or_default()
        .into_iter()
        .map(|u| u.trim().to_string())
        .filter(|u| !u.is_empty())
        .take(20)
        .collect();

    if uuids.is_empty() {
        return Ok(Json(Vec::new()));
    }

    let groups: Vec<GroupSummaryBaseRow> = sqlx::query_as(
        "SELECT id, uuid, name, default_currency, settlement_mode FROM groups WHERE uuid = ANY($1)",
    )
    .bind(&uuids)
    .fetch_all(&state.pool)
    .await?;

    if groups.is_empty() {
        return Ok(Json(Vec::new()));
    }

    let group_ids: Vec<i32> = groups.iter().map(|g| g.id).collect();

    let people_rows: Vec<GroupPersonNameRow> = sqlx::query_as(
        "SELECT group_id, name FROM persons WHERE group_id = ANY($1) ORDER BY id ASC",
    )
    .bind(&group_ids)
    .fetch_all(&state.pool)
    .await?;

    let expense_rows: Vec<GroupExpenseSummaryRow> = sqlx::query_as(
        "SELECT group_id, currency, amount, exchange_rate FROM expenses WHERE group_id = ANY($1)",
    )
    .bind(&group_ids)
    .fetch_all(&state.pool)
    .await?;

    let debt_rows: Vec<GroupDebtStatsRow> = sqlx::query_as(
        r#"
        SELECT group_id,
               COUNT(*)::int AS total_debts_count,
               COUNT(*) FILTER (WHERE NOT is_paid)::int AS pending_debts_count
        FROM debts
        WHERE group_id = ANY($1)
        GROUP BY group_id
        "#,
    )
    .bind(&group_ids)
    .fetch_all(&state.pool)
    .await?;

    let mut people_by_group: HashMap<i32, Vec<String>> = HashMap::new();
    for p in people_rows {
        people_by_group.entry(p.group_id).or_default().push(p.name);
    }

    let mut expenses_by_group: HashMap<i32, Vec<DebtExpenseInput>> = HashMap::new();
    let mut totals_by_group: HashMap<i32, BTreeMap<String, Decimal>> = HashMap::new();
    for row in expense_rows {
        let curr = normalize_currency(Some(&row.currency)).to_string();
        expenses_by_group
            .entry(row.group_id)
            .or_default()
            .push(DebtExpenseInput {
                person_id: None,
                amount: row.amount,
                currency: curr.clone(),
                exchange_rate: row.exchange_rate,
                splits: Vec::new(),
            });
        let entry = totals_by_group
            .entry(row.group_id)
            .or_default()
            .entry(curr)
            .or_insert(Decimal::ZERO);
        *entry = round_money(*entry + row.amount);
    }

    let mut debts_by_group: HashMap<i32, (i32, i32)> = HashMap::new();
    for row in debt_rows {
        debts_by_group.insert(
            row.group_id,
            (row.total_debts_count, row.pending_debts_count),
        );
    }

    use rust_decimal::prelude::ToPrimitive;
    let mut summary_map: HashMap<String, GroupSummaryDto> = HashMap::new();
    for g in groups {
        let names = people_by_group.remove(&g.id).unwrap_or_default();
        let people_count = names.len();
        let initials = names
            .iter()
            .take(4)
            .map(|n| {
                n.trim()
                    .chars()
                    .next()
                    .map(|c| c.to_uppercase().to_string())
                    .unwrap_or_else(|| "?".to_string())
            })
            .collect();

        let (total_debts_count, pending_debts_count) =
            debts_by_group.get(&g.id).copied().unwrap_or((0, 0));
        let default_currency = normalize_currency(Some(&g.default_currency)).to_string();
        let settlement_mode = if g.settlement_mode == "consolidated" {
            "consolidated".to_string()
        } else {
            "per_currency".to_string()
        };
        let group_expenses = expenses_by_group.remove(&g.id).unwrap_or_default();
        let consolidated_total = compute_consolidated_total(&group_expenses, &default_currency);
        let totals_by_currency: BTreeMap<String, f64> = totals_by_group
            .remove(&g.id)
            .unwrap_or_default()
            .into_iter()
            .map(|(k, v)| (k, round_money(v).to_f64().unwrap_or(0.0)))
            .collect();

        summary_map.insert(
            g.uuid.clone(),
            GroupSummaryDto {
                id: g.id,
                uuid: g.uuid,
                name: g.name,
                default_currency,
                settlement_mode,
                people_count,
                initials,
                totals_by_currency,
                consolidated_total,
                total_debts_count,
                pending_debts_count,
            },
        );
    }

    let ordered: Vec<GroupSummaryDto> = uuids
        .iter()
        .filter_map(|u| summary_map.remove(u))
        .collect();

    Ok(Json(ordered))
}

#[derive(Debug, Deserialize)]
pub struct UpdateGroupRequest {
    pub name: Option<String>,
    pub default_currency: Option<String>,
    pub settlement_mode: Option<String>,
}

pub async fn update_group(
    State(state): State<AppState>,
    Path(group_uuid): Path<String>,
    Json(payload): Json<UpdateGroupRequest>,
) -> AppResult<Json<GroupRow>> {
    let clean_name = payload
        .name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    if clean_name.is_none()
        && payload.default_currency.is_none()
        && payload.settlement_mode.is_none()
    {
        return Err(AppError::bad_request(
            "EMPTY_UPDATE",
            "Se requiere un nombre, moneda principal o modo de liquidación para actualizar.",
        ));
    }

    if let Some(mode) = payload.settlement_mode.as_deref() {
        if mode != "per_currency" && mode != "consolidated" {
            return Err(AppError::bad_request(
                "INVALID_SETTLEMENT_MODE",
                "Modo de liquidación inválido.",
            ));
        }
    }

    let existing: Option<GroupSummaryBaseRow> = sqlx::query_as(
        "SELECT id, uuid, name, default_currency, settlement_mode FROM groups WHERE uuid = $1",
    )
    .bind(&group_uuid)
    .fetch_optional(&state.pool)
    .await?;

    let Some(existing) = existing else {
        return Err(AppError::not_found(
            "GROUP_NOT_FOUND",
            "Grupo no encontrado.",
        ));
    };

    let prev_currency = normalize_currency(Some(&existing.default_currency));
    let next_name = clean_name.unwrap_or(&existing.name).to_string();
    let next_currency = match payload.default_currency.as_deref() {
        Some(c) => normalize_currency(Some(c)),
        None => prev_currency,
    };
    let next_mode = match payload.settlement_mode.as_deref() {
        Some(m) => m,
        None if existing.settlement_mode == "consolidated" => "consolidated",
        None => "per_currency",
    };

    let currency_changed = next_currency != prev_currency;
    let mode_changed = next_mode != existing.settlement_mode;

    // Resolver tasas antes de abrir la transacción
    let mut new_rates: Vec<(String, Decimal, bool)> = Vec::new();
    if currency_changed {
        let distinct_rows: Vec<(String,)> =
            sqlx::query_as("SELECT DISTINCT currency FROM expenses WHERE group_id = $1")
                .bind(existing.id)
                .fetch_all(&state.pool)
                .await?;
        for (raw_curr,) in distinct_rows {
            let curr = normalize_currency(Some(&raw_curr));
            if curr == next_currency {
                new_rates.push((raw_curr, Decimal::ONE, true));
            } else {
                let rate_data = state
                    .exchange_rates
                    .get_exchange_rate(curr, next_currency)
                    .await
                    .map_err(|_| {
                        AppError::service_unavailable(
                            "EXCHANGE_RATE_UNAVAILABLE",
                            format!(
                                "No se pudo obtener la cotización automática de {curr} a {next_currency}. Reintentá en unos momentos."
                            ),
                        )
                    })?;
                new_rates.push((raw_curr, rate_data.rate, false));
            }
        }
    } else if mode_changed && next_mode == "consolidated" {
        resolve_missing_rates_for_group(&state.pool, &state.exchange_rates, existing.id, next_currency)
            .await?;
    }

    let mut tx = state.pool.begin().await?;
    if currency_changed {
        for (raw_curr, rate, is_same) in new_rates {
            let rate_source: Option<&str> = if is_same { None } else { Some("auto") };
            sqlx::query(
                "UPDATE expenses SET exchange_rate = $1, rate_source = $2 WHERE group_id = $3 AND currency = $4",
            )
            .bind(rate)
            .bind(rate_source)
            .bind(existing.id)
            .bind(raw_curr)
            .execute(&mut *tx)
            .await?;
        }
    }

    let updated: GroupRow = sqlx::query_as(
        "UPDATE groups SET name = $1, default_currency = $2, settlement_mode = $3 WHERE uuid = $4 RETURNING id, uuid, name, default_currency, settlement_mode, created_at",
    )
    .bind(&next_name)
    .bind(next_currency)
    .bind(next_mode)
    .bind(&group_uuid)
    .fetch_one(&mut *tx)
    .await?;

    tx.commit().await?;

    if currency_changed || mode_changed {
        recalculate_and_save_debts(&state.pool, &state.exchange_rates, existing.id).await?;
    }

    let push_payload = NotificationService::build_push_payload(
        "Grupo Actualizado",
        &format!("El grupo ha sido actualizado a \"{}\".", updated.name),
        &updated.uuid,
    );
    state
        .notifications
        .send_push_to_group(&state.pool, existing.id, &push_payload, None)
        .await;
    state
        .notifications
        .broadcast_to_group(
            &updated.uuid,
            json!({ "type": "GROUP_UPDATED", "uuid": updated.uuid, "reason": "Group updated" }),
        )
        .await;

    Ok(Json(updated))
}

pub async fn delete_group(
    State(state): State<AppState>,
    Path(group_uuid): Path<String>,
) -> AppResult<StatusCode> {
    let group: Option<(i32, String, String)> =
        sqlx::query_as("SELECT id, name, uuid FROM groups WHERE uuid = $1")
            .bind(&group_uuid)
            .fetch_optional(&state.pool)
            .await?;

    let Some((group_id, group_name, uuid)) = group else {
        return Err(AppError::not_found(
            "GROUP_NOT_FOUND",
            "Grupo no encontrado.",
        ));
    };

    // Leer suscripciones ANTES de borrar el grupo (evita perderlas por ON DELETE CASCADE)
    let subscriptions =
        NotificationService::fetch_group_subscriptions(&state.pool, group_id).await;

    let deleted = sqlx::query("DELETE FROM groups WHERE uuid = $1")
        .bind(&group_uuid)
        .execute(&state.pool)
        .await?;

    if deleted.rows_affected() == 0 {
        return Err(AppError::not_found(
            "GROUP_NOT_FOUND",
            "Grupo no encontrado.",
        ));
    }

    let push_payload = NotificationService::build_push_payload(
        "Grupo Eliminado",
        &format!("El grupo {group_name} ha sido eliminado."),
        &uuid,
    );
    state
        .notifications
        .send_push_to_subscriptions(&state.pool, subscriptions, &push_payload, None)
        .await;
    state
        .notifications
        .broadcast_to_group(
            &uuid,
            json!({ "type": "GROUP_UPDATED", "uuid": uuid, "reason": "Group deleted" }),
        )
        .await;

    Ok(StatusCode::NO_CONTENT)
}
