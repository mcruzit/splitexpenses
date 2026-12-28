use std::net::SocketAddr;
use std::sync::Arc;

use gastos_backend::config::Config;
use gastos_backend::db::initialize_db;
use gastos_backend::routes::build_router;
use gastos_backend::services::exchange_rate::ExchangeRateService;
use gastos_backend::services::notifications::NotificationService;
use gastos_backend::state::AppState;
use sqlx::postgres::PgPoolOptions;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt, EnvFilter};

#[tokio::main]
async fn main() {
    tracing_subscriber::registry()
        .with(EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")))
        .with(tracing_subscriber::fmt::layer())
        .init();

    let config = match Config::from_env() {
        Ok(cfg) => Arc::new(cfg),
        Err(err) => {
            tracing::error!(error = %err, "Configuración inválida");
            std::process::exit(1);
        }
    };

    let pool = match PgPoolOptions::new()
        .max_connections(10)
        .connect(&config.database_url)
        .await
    {
        Ok(pool) => pool,
        Err(err) => {
            tracing::error!(error = %err, "Fallo al conectar con PostgreSQL");
            std::process::exit(1);
        }
    };

    if let Err(err) = initialize_db(&pool).await {
        tracing::error!(error = %err, "Fallo al inicializar la base de datos");
        std::process::exit(1);
    }

    let notifications = NotificationService::new(
        config.vapid_public_key.clone(),
        config.vapid_private_key.clone(),
        config.vapid_subject.clone(),
    );

    let state = AppState {
        pool,
        config: config.clone(),
        exchange_rates: ExchangeRateService::new(),
        notifications,
    };

    let app = build_router(state);
    let addr = SocketAddr::from(([0, 0, 0, 0], config.port));
    let listener = match tokio::net::TcpListener::bind(addr).await {
        Ok(l) => l,
        Err(err) => {
            tracing::error!(error = %err, %addr, "Fallo al hacer bind del puerto");
            std::process::exit(1);
        }
    };

    tracing::info!(%addr, "Servidor Rust corriendo en http://localhost:{}", config.port);

    if let Err(err) = axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await
    {
        tracing::error!(error = %err, "Error en el servidor HTTP");
        std::process::exit(1);
    }
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };

    #[cfg(unix)]
    let terminate = async {
        if let Ok(mut sig) =
            tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
        {
            sig.recv().await;
        }
    };

    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }

    tracing::info!("Señal de apagado recibida, cerrando servidor...");
}
