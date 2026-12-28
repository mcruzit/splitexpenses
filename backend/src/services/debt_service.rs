use std::collections::HashMap;

use rust_decimal::Decimal;
use sqlx::{FromRow, PgPool};

use crate::domain::currency::normalize_currency;
use crate::domain::debt::{compute_balances_and_debts, DebtExpenseInput, PersonBrief};
use crate::domain::expense::SplitAmount;
use crate::error::{AppError, AppResult};
use crate::services::exchange_rate::ExchangeRateService;

pub async fn resolve_missing_rates_for_group(
    pool: &PgPool,
    fx: &ExchangeRateService,
    group_id: i32,
    default_currency: &str,
) -> AppResult<Vec<(String, Decimal)>> {
    let target = normalize_currency(Some(default_currency));
    let rows: Vec<(String,)> = sqlx::query_as(
        "SELECT DISTINCT currency FROM expenses WHERE group_id = $1 AND currency <> $2 AND (exchange_rate IS NULL OR exchange_rate <= 0)",
    )
    .bind(group_id)
    .bind(target)
    .fetch_all(pool)
    .await?;

    let mut resolved = Vec::with_capacity(rows.len());
    for (raw_curr,) in rows {
        let curr = normalize_currency(Some(&raw_curr));
        if curr == target {
            resolved.push((raw_curr, Decimal::ONE));
            continue;
        }
        match fx.get_exchange_rate(curr, target).await {
            Ok(data) => resolved.push((raw_curr, data.rate)),
            Err(_) => {
                return Err(AppError::service_unavailable(
                    "EXCHANGE_RATE_UNAVAILABLE",
                    format!(
                        "No se pudo obtener la cotización automática de {curr} a {target}. Editá la tasa manualmente en esos gastos."
                    ),
                ));
            }
        }
    }

    Ok(resolved)
}

#[derive(FromRow)]
struct GroupModeRow {
    default_currency: String,
    settlement_mode: String,
}

#[derive(FromRow)]
struct PaidDebtRow {
    from_person_id: i32,
    to_person_id: i32,
    currency: String,
    amount: Decimal,
}

#[derive(FromRow)]
struct PersonRow {
    id: i32,
    name: String,
}

#[derive(FromRow)]
struct ExpenseRow {
    id: i32,
    person_id: Option<i32>,
    amount: Decimal,
    currency: String,
    exchange_rate: Option<Decimal>,
}

#[derive(FromRow)]
struct SplitRow {
    expense_id: i32,
    person_id: i32,
    amount: Decimal,
}

fn debt_key(from_person_id: i32, to_person_id: i32, currency: &str, amount: Decimal) -> String {
    format!(
        "{from_person_id}_{to_person_id}_{}_{:.2}",
        normalize_currency(Some(currency)),
        amount
    )
}

pub async fn recalculate_and_save_debts(
    pool: &PgPool,
    fx: &ExchangeRateService,
    group_id: i32,
) -> AppResult<()> {
    let group_info: Option<GroupModeRow> =
        sqlx::query_as("SELECT default_currency, settlement_mode FROM groups WHERE id = $1")
            .bind(group_id)
            .fetch_optional(pool)
            .await?;

    let Some(group_info) = group_info else {
        return Ok(());
    };

    let default_currency = normalize_currency(Some(&group_info.default_currency));
    let settlement_mode = if group_info.settlement_mode == "consolidated" {
        "consolidated"
    } else {
        "per_currency"
    };

    let missing_rates = if settlement_mode == "consolidated" {
        resolve_missing_rates_for_group(pool, fx, group_id, default_currency).await?
    } else {
        Vec::new()
    };

    let mut tx = pool.begin().await?;

    for (raw_curr, rate) in missing_rates {
        sqlx::query(
            r#"
            UPDATE expenses
            SET exchange_rate = $1, rate_source = COALESCE(rate_source, 'auto')
            WHERE group_id = $2 AND currency = $3 AND (exchange_rate IS NULL OR exchange_rate <= 0)
            "#,
        )
        .bind(rate)
        .bind(group_id)
        .bind(raw_curr)
        .execute(&mut *tx)
        .await?;
    }

    // 1. Conservar claves de deudas previamente marcadas como pagadas
    let paid_rows: Vec<PaidDebtRow> = sqlx::query_as(
        "SELECT from_person_id, to_person_id, currency, amount FROM debts WHERE group_id = $1 AND is_paid = TRUE",
    )
    .bind(group_id)
    .fetch_all(&mut *tx)
    .await?;

    let mut paid_keys: HashMap<String, usize> = HashMap::new();
    for row in paid_rows {
        let key = debt_key(row.from_person_id, row.to_person_id, &row.currency, row.amount);
        *paid_keys.entry(key).or_insert(0) += 1;
    }

    // 2. Eliminar deudas anteriores del grupo
    sqlx::query("DELETE FROM debts WHERE group_id = $1")
        .bind(group_id)
        .execute(&mut *tx)
        .await?;

    // 3. Obtener personas, gastos y divisiones personalizadas
    let people_rows: Vec<PersonRow> =
        sqlx::query_as("SELECT id, name FROM persons WHERE group_id = $1 ORDER BY id")
            .bind(group_id)
            .fetch_all(&mut *tx)
            .await?;

    let expense_rows: Vec<ExpenseRow> = sqlx::query_as(
        "SELECT id, person_id, amount, currency, exchange_rate FROM expenses WHERE group_id = $1",
    )
    .bind(group_id)
    .fetch_all(&mut *tx)
    .await?;

    let split_rows: Vec<SplitRow> = sqlx::query_as(
        r#"
        SELECT es.expense_id, es.person_id, es.amount
        FROM expense_splits es
        JOIN expenses e ON es.expense_id = e.id
        WHERE e.group_id = $1
        "#,
    )
    .bind(group_id)
    .fetch_all(&mut *tx)
    .await?;

    let mut splits_by_expense: HashMap<i32, Vec<SplitAmount>> = HashMap::new();
    for split in split_rows {
        splits_by_expense
            .entry(split.expense_id)
            .or_default()
            .push(SplitAmount {
                person_id: split.person_id,
                amount: split.amount,
            });
    }

    let people: Vec<PersonBrief> = people_rows
        .into_iter()
        .map(|p| PersonBrief {
            id: p.id,
            name: p.name,
        })
        .collect();

    let expenses: Vec<DebtExpenseInput> = expense_rows
        .into_iter()
        .map(|e| DebtExpenseInput {
            person_id: e.person_id,
            amount: e.amount,
            currency: e.currency,
            exchange_rate: e.exchange_rate,
            splits: splits_by_expense.remove(&e.id).unwrap_or_default(),
        })
        .collect();

    let computed =
        compute_balances_and_debts(&people, &expenses, settlement_mode, default_currency);

    // 4. Insertar nuevas deudas preservando estado pagado cuando coincida exactamente
    for debt in computed.debts {
        let key = debt_key(debt.from_person_id, debt.to_person_id, &debt.currency, debt.amount);
        let is_paid = if let Some(remaining) = paid_keys.get_mut(&key) {
            if *remaining > 0 {
                *remaining -= 1;
                true
            } else {
                false
            }
        } else {
            false
        };

        sqlx::query(
            "INSERT INTO debts (group_id, from_person_id, to_person_id, amount, currency, is_paid) VALUES ($1, $2, $3, $4, $5, $6)",
        )
        .bind(group_id)
        .bind(debt.from_person_id)
        .bind(debt.to_person_id)
        .bind(debt.amount)
        .bind(debt.currency)
        .bind(is_paid)
        .execute(&mut *tx)
        .await?;
    }

    tx.commit().await?;
    Ok(())
}
