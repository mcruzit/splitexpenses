use std::sync::Arc;
use std::time::{Duration, Instant};

use chrono::Utc;
use reqwest::Client;
use rust_decimal::prelude::FromPrimitive;
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use tokio::sync::RwLock;

use crate::domain::currency::{normalize_currency, round_rate};
use crate::error::{AppError, AppResult};

const CACHE_TTL: Duration = Duration::from_secs(30 * 60);
const REQUEST_TIMEOUT: Duration = Duration::from_secs(4);

#[derive(Debug, Clone)]
struct MepCache {
    rate: Decimal,
    updated_at: String,
    fetched_at: Instant,
}

#[derive(Debug, Clone)]
struct UsdRates {
    ars: Option<Decimal>,
    brl: Decimal,
    eur: Decimal,
}

impl UsdRates {
    fn get(&self, currency: &str) -> Option<Decimal> {
        match currency {
            "USD" => Some(Decimal::ONE),
            "ARS" => self.ars,
            "BRL" => Some(self.brl),
            "EUR" => Some(self.eur),
            _ => None,
        }
    }
}

#[derive(Debug, Clone)]
struct UsdRatesCache {
    rates: UsdRates,
    updated_at: String,
    fetched_at: Instant,
}

#[derive(Debug, Clone, Serialize)]
pub struct ExchangeRateResponse {
    pub from: String,
    pub to: String,
    #[serde(with = "rust_decimal::serde::float")]
    pub rate: Decimal,
    pub source_label: String,
    pub updated_at: String,
    pub stale: bool,
}

#[derive(Debug, Deserialize)]
struct DolarApiResponse {
    venta: Option<f64>,
    compra: Option<f64>,
    #[serde(rename = "fechaActualizacion")]
    fecha_actualizacion: Option<String>,
}

#[derive(Debug, Deserialize)]
struct OpenErApiResponse {
    rates: Option<OpenErRates>,
    time_last_update_utc: Option<String>,
}

#[derive(Debug, Deserialize)]
struct OpenErRates {
    #[serde(rename = "ARS")]
    ars: Option<f64>,
    #[serde(rename = "BRL")]
    brl: Option<f64>,
    #[serde(rename = "EUR")]
    eur: Option<f64>,
}

#[derive(Debug, Deserialize)]
struct CurrencyApiResponse {
    usd: Option<CurrencyApiRates>,
    date: Option<String>,
}

#[derive(Debug, Deserialize)]
struct CurrencyApiRates {
    ars: Option<f64>,
    brl: Option<f64>,
    eur: Option<f64>,
}

#[derive(Clone)]
pub struct ExchangeRateService {
    client: Client,
    mep_cache: Arc<RwLock<Option<MepCache>>>,
    usd_cache: Arc<RwLock<Option<UsdRatesCache>>>,
}

impl Default for ExchangeRateService {
    fn default() -> Self {
        Self::new()
    }
}

impl ExchangeRateService {
    pub fn new() -> Self {
        let client = Client::builder()
            .timeout(REQUEST_TIMEOUT)
            .build()
            .unwrap_or_else(|_| Client::new());

        Self {
            client,
            mep_cache: Arc::new(RwLock::new(None)),
            usd_cache: Arc::new(RwLock::new(None)),
        }
    }

    async fn fetch_json<T: serde::de::DeserializeOwned>(&self, url: &str) -> Result<T, String> {
        let response = self
            .client
            .get(url)
            .header("Accept", "application/json")
            .send()
            .await
            .map_err(|e| format!("Error de red al consultar {url}: {e}"))?;

        if !response.status().is_success() {
            return Err(format!("HTTP {} al consultar {url}", response.status()));
        }

        response
            .json::<T>()
            .await
            .map_err(|e| format!("Respuesta JSON inválida desde {url}: {e}"))
    }

    async fn fetch_dolar_mep(&self) -> Result<(Decimal, String, bool), String> {
        {
            let guard = self.mep_cache.read().await;
            if let Some(cached) = guard.as_ref() {
                if cached.fetched_at.elapsed() < CACHE_TTL {
                    return Ok((cached.rate, cached.updated_at.clone(), false));
                }
            }
        }

        let res: Result<(Decimal, String), String> = async {
            let data: DolarApiResponse = self
                .fetch_json("https://dolarapi.com/v1/dolares/bolsa")
                .await?;
            let raw = data
                .venta
                .filter(|v| v.is_finite() && *v > 0.0)
                .or_else(|| data.compra.filter(|v| v.is_finite() && *v > 0.0))
                .ok_or_else(|| "Cotización MEP inválida recibida de DolarAPI".to_string())?;
            let rate = Decimal::from_f64(raw)
                .filter(|r| *r > Decimal::ZERO)
                .ok_or_else(|| "No se pudo convertir la cotización MEP".to_string())?;
            let updated_at = data
                .fecha_actualizacion
                .unwrap_or_else(|| Utc::now().to_rfc3339());
            Ok((rate, updated_at))
        }
        .await;

        match res {
            Ok((rate, updated_at)) => {
                let mut guard = self.mep_cache.write().await;
                *guard = Some(MepCache {
                    rate,
                    updated_at: updated_at.clone(),
                    fetched_at: Instant::now(),
                });
                Ok((rate, updated_at, false))
            }
            Err(err) => {
                let guard = self.mep_cache.read().await;
                if let Some(cached) = guard.as_ref() {
                    tracing::warn!(error = %err, "DolarAPI falló; usando caché previa MEP");
                    return Ok((cached.rate, cached.updated_at.clone(), true));
                }
                Err(err)
            }
        }
    }

    async fn fetch_usd_international_rates(&self) -> Result<(UsdRates, String, bool), String> {
        {
            let guard = self.usd_cache.read().await;
            if let Some(cached) = guard.as_ref() {
                if cached.fetched_at.elapsed() < CACHE_TTL {
                    return Ok((cached.rates.clone(), cached.updated_at.clone(), false));
                }
            }
        }

        let primary: Result<(UsdRates, String), String> = async {
            let data: OpenErApiResponse = self
                .fetch_json("https://open.er-api.com/v6/latest/USD")
                .await?;
            let r = data
                .rates
                .ok_or_else(|| "Tasas faltantes en open.er-api.com".to_string())?;
            let brl = r
                .brl
                .filter(|v| v.is_finite() && *v > 0.0)
                .and_then(Decimal::from_f64)
                .ok_or_else(|| "Tasa BRL inválida recibida de open.er-api.com".to_string())?;
            let eur = r
                .eur
                .filter(|v| v.is_finite() && *v > 0.0)
                .and_then(Decimal::from_f64)
                .ok_or_else(|| "Tasa EUR inválida recibida de open.er-api.com".to_string())?;
            let ars = r
                .ars
                .filter(|v| v.is_finite() && *v > 0.0)
                .and_then(Decimal::from_f64);
            let updated_at = data
                .time_last_update_utc
                .unwrap_or_else(|| Utc::now().to_rfc3339());
            Ok((UsdRates { ars, brl, eur }, updated_at))
        }
        .await;

        let fetched = match primary {
            Ok(ok) => Ok(ok),
            Err(primary_err) => {
                let fallback: Result<(UsdRates, String), String> = async {
                    let data: CurrencyApiResponse = self
                        .fetch_json("https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json")
                        .await?;
                    let r = data
                        .usd
                        .ok_or_else(|| "Tasas faltantes en respaldo currency-api".to_string())?;
                    let brl = r
                        .brl
                        .filter(|v| v.is_finite() && *v > 0.0)
                        .and_then(Decimal::from_f64)
                        .ok_or_else(|| {
                            "Tasa BRL inválida recibida de respaldo currency-api".to_string()
                        })?;
                    let eur = r
                        .eur
                        .filter(|v| v.is_finite() && *v > 0.0)
                        .and_then(Decimal::from_f64)
                        .ok_or_else(|| {
                            "Tasa EUR inválida recibida de respaldo currency-api".to_string()
                        })?;
                    let ars = r
                        .ars
                        .filter(|v| v.is_finite() && *v > 0.0)
                        .and_then(Decimal::from_f64);
                    let updated_at = data.date.unwrap_or_else(|| Utc::now().to_rfc3339());
                    Ok((UsdRates { ars, brl, eur }, updated_at))
                }
                .await;

                fallback.map_err(|fb_err| {
                    format!(
                        "No se pudieron obtener cotizaciones internacionales: {primary_err}; {fb_err}"
                    )
                })
            }
        };

        match fetched {
            Ok((rates, updated_at)) => {
                let mut guard = self.usd_cache.write().await;
                *guard = Some(UsdRatesCache {
                    rates: rates.clone(),
                    updated_at: updated_at.clone(),
                    fetched_at: Instant::now(),
                });
                Ok((rates, updated_at, false))
            }
            Err(err) => {
                let guard = self.usd_cache.read().await;
                if let Some(cached) = guard.as_ref() {
                    tracing::warn!(error = %err, "APIs internacionales fallaron; usando caché previa");
                    return Ok((cached.rates.clone(), cached.updated_at.clone(), true));
                }
                Err(err)
            }
        }
    }

    pub async fn get_exchange_rate(
        &self,
        from_raw: &str,
        to_raw: &str,
    ) -> AppResult<ExchangeRateResponse> {
        let from = normalize_currency(Some(from_raw));
        let to = normalize_currency(Some(to_raw));

        if from == to {
            return Ok(ExchangeRateResponse {
                from: from.to_string(),
                to: to.to_string(),
                rate: Decimal::ONE,
                source_label: "Misma moneda".to_string(),
                updated_at: Utc::now().to_rfc3339(),
                stale: false,
            });
        }

        let involves_ars = from == "ARS" || to == "ARS";

        if involves_ars {
            let mut usd_rates_opt: Option<(UsdRates, String, bool)> = None;
            let mut stale = false;
            let (mep, updated_at, used_fallback_ars) = match self.fetch_dolar_mep().await {
                Ok((rate, upd, is_stale)) => {
                    stale |= is_stale;
                    (rate, upd, false)
                }
                Err(mep_err) => {
                    tracing::warn!(
                        error = %mep_err,
                        "No se pudo obtener Dólar MEP, intentando respaldo internacional"
                    );
                    let intl = self
                        .fetch_usd_international_rates()
                        .await
                        .map_err(|e| AppError::service_unavailable("EXCHANGE_RATE_UNAVAILABLE", e))?;
                    let ars = intl.0.ars.filter(|r| *r > Decimal::ZERO).ok_or_else(|| {
                        AppError::service_unavailable(
                            "EXCHANGE_RATE_UNAVAILABLE",
                            "No se pudo obtener la cotización de ARS.",
                        )
                    })?;
                    stale |= intl.2;
                    let upd = intl.1.clone();
                    usd_rates_opt = Some(intl);
                    (ars, upd, true)
                }
            };

            if from == "USD" && to == "ARS" {
                return Ok(ExchangeRateResponse {
                    from: from.to_string(),
                    to: to.to_string(),
                    rate: round_rate(mep),
                    source_label: if used_fallback_ars {
                        "Cotización internacional (respaldo)"
                    } else {
                        "Dólar MEP · DolarAPI"
                    }
                    .to_string(),
                    updated_at,
                    stale,
                });
            }

            if from == "ARS" && to == "USD" {
                return Ok(ExchangeRateResponse {
                    from: from.to_string(),
                    to: to.to_string(),
                    rate: round_rate(Decimal::ONE / mep),
                    source_label: if used_fallback_ars {
                        "Cotización internacional (respaldo)"
                    } else {
                        "Dólar MEP · DolarAPI"
                    }
                    .to_string(),
                    updated_at,
                    stale,
                });
            }

            let intl = match usd_rates_opt {
                Some(v) => v,
                None => {
                    let v = self
                        .fetch_usd_international_rates()
                        .await
                        .map_err(|e| AppError::service_unavailable("EXCHANGE_RATE_UNAVAILABLE", e))?;
                    stale |= v.2;
                    v
                }
            };

            let rate = if to == "ARS" {
                let from_rate = intl.0.get(from).filter(|r| *r > Decimal::ZERO).ok_or_else(|| {
                    AppError::service_unavailable(
                        "EXCHANGE_RATE_UNAVAILABLE",
                        format!("No se pudo calcular la tasa {from} → {to}."),
                    )
                })?;
                mep / from_rate
            } else {
                let to_rate = intl.0.get(to).filter(|r| *r > Decimal::ZERO).ok_or_else(|| {
                    AppError::service_unavailable(
                        "EXCHANGE_RATE_UNAVAILABLE",
                        format!("No se pudo calcular la tasa {from} → {to}."),
                    )
                })?;
                to_rate / mep
            };

            if rate <= Decimal::ZERO {
                return Err(AppError::service_unavailable(
                    "EXCHANGE_RATE_UNAVAILABLE",
                    format!("No se pudo calcular la tasa {from} → {to}."),
                ));
            }

            return Ok(ExchangeRateResponse {
                from: from.to_string(),
                to: to.to_string(),
                rate: round_rate(rate),
                source_label: if used_fallback_ars {
                    "Cotización internacional (respaldo)"
                } else {
                    "Dólar MEP + internacional"
                }
                .to_string(),
                updated_at,
                stale,
            });
        }

        // Pares sin ARS (BRL, USD, EUR)
        let intl = self
            .fetch_usd_international_rates()
            .await
            .map_err(|e| AppError::service_unavailable("EXCHANGE_RATE_UNAVAILABLE", e))?;
        let from_rate = intl.0.get(from).filter(|r| *r > Decimal::ZERO).ok_or_else(|| {
            AppError::service_unavailable(
                "EXCHANGE_RATE_UNAVAILABLE",
                format!("No se pudo calcular la tasa {from} → {to}."),
            )
        })?;
        let to_rate = intl.0.get(to).filter(|r| *r > Decimal::ZERO).ok_or_else(|| {
            AppError::service_unavailable(
                "EXCHANGE_RATE_UNAVAILABLE",
                format!("No se pudo calcular la tasa {from} → {to}."),
            )
        })?;
        let rate = to_rate / from_rate;
        if rate <= Decimal::ZERO {
            return Err(AppError::service_unavailable(
                "EXCHANGE_RATE_UNAVAILABLE",
                format!("No se pudo calcular la tasa {from} → {to}."),
            ));
        }

        Ok(ExchangeRateResponse {
            from: from.to_string(),
            to: to.to_string(),
            rate: round_rate(rate),
            source_label: "Cotización internacional".to_string(),
            updated_at: intl.1,
            stale: intl.2,
        })
    }
}
