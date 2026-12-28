use axum::{
    routing::{get, patch, post, put},
    Router,
};
use tower_http::{cors::CorsLayer, trace::TraceLayer};

use crate::state::AppState;

pub mod debts;
pub mod exchange_rates;
pub mod expenses;
pub mod groups;
pub mod health;
pub mod people;
pub mod push;
pub mod ws;

pub fn build_router(state: AppState) -> Router {
    Router::new()
        .route("/api/health", get(health::health_check))
        .route("/api/vapid-public-key", get(push::get_vapid_public_key))
        .route(
            "/api/groups/{group_uuid}/push/subscribe",
            post(push::subscribe_push_notification),
        )
        .route("/api/exchange-rates", get(exchange_rates::get_exchange_rate))
        .route("/api/groups", post(groups::create_group))
        .route("/api/groups/summaries", post(groups::get_group_summaries))
        .route(
            "/api/groups/{group_uuid}",
            get(groups::get_group)
                .put(groups::update_group)
                .delete(groups::delete_group),
        )
        .route(
            "/api/groups/{group_uuid}/people",
            post(people::add_person_to_group),
        )
        .route(
            "/api/groups/{group_uuid}/people/{person_id}",
            put(people::update_person).delete(people::delete_person),
        )
        .route(
            "/api/groups/{group_uuid}/expenses",
            post(expenses::add_expense_to_group),
        )
        .route(
            "/api/groups/{group_uuid}/expenses/{expense_id}",
            put(expenses::update_expense).delete(expenses::delete_expense),
        )
        .route(
            "/api/groups/{group_uuid}/debts/{debt_id}",
            patch(debts::update_debt_status),
        )
        .route("/api/groups/{group_uuid}/ws", get(ws::ws_handler))
        .layer(CorsLayer::permissive())
        .layer(TraceLayer::new_for_http())
        .with_state(state)
}
