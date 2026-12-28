use axum::{
    extract::{Query, State},
    Json,
};
use serde::Deserialize;

use crate::domain::currency::parse_strict_currency;
use crate::error::{AppError, AppResult};
use crate::services::exchange_rate::ExchangeRateResponse;
use crate::state::AppState;

#[derive(Debug, Deserialize)]
pub struct ExchangeRateQuery {
    pub from: Option<String>,
    pub to: Option<String>,
}

pub async fn get_exchange_rate(
    State(state): State<AppState>,
    Query(query): Query<ExchangeRateQuery>,
) -> AppResult<Json<ExchangeRateResponse>> {
    let from = parse_strict_currency(query.from.as_deref()).ok_or_else(|| {
        AppError::bad_request("INVALID_CURRENCY", "Moneda no soportada.")
    })?;
    let to = parse_strict_currency(query.to.as_deref()).ok_or_else(|| {
        AppError::bad_request("INVALID_CURRENCY", "Moneda no soportada.")
    })?;

    let rate = state.exchange_rates.get_exchange_rate(from, to).await?;
    Ok(Json(rate))
}
