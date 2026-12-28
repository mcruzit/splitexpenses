use std::sync::Arc;

use sqlx::PgPool;

use crate::config::Config;
use crate::services::exchange_rate::ExchangeRateService;
use crate::services::notifications::NotificationService;

#[derive(Clone)]
pub struct AppState {
    pub pool: PgPool,
    pub config: Arc<Config>,
    pub exchange_rates: ExchangeRateService,
    pub notifications: NotificationService,
}
