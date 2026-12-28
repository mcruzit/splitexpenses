use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Duration;

use futures_util::StreamExt;
use gastos_backend::build_router;
use gastos_backend::config::Config;
use gastos_backend::db::initialize_db;
use gastos_backend::services::exchange_rate::ExchangeRateService;
use gastos_backend::services::notifications::NotificationService;
use gastos_backend::state::AppState;
use reqwest::{Client, StatusCode};
use serde_json::{json, Value};
use sqlx::postgres::PgPoolOptions;
use sqlx::PgPool;
use tokio::net::TcpListener;
use tokio_tungstenite::{connect_async, tungstenite::Message};

struct TestServer {
    base_url: String,
    ws_url: String,
    pool: PgPool,
    client: Client,
}

async fn spawn_test_server() -> TestServer {
    let database_url = std::env::var("TEST_DATABASE_URL")
        .or_else(|_| std::env::var("DATABASE_URL"))
        .expect("TEST_DATABASE_URL or DATABASE_URL must be set for integration tests");

    let pool = PgPoolOptions::new()
        .max_connections(5)
        .connect(&database_url)
        .await
        .expect("failed to connect to test postgres");

    initialize_db(&pool)
        .await
        .expect("failed to initialize test db");

    let config = Arc::new(Config {
        port: 0,
        database_url,
        vapid_public_key: Some("test-vapid-public-key".to_string()),
        vapid_private_key: None,
        vapid_subject: "mailto:test@example.com".to_string(),
    });

    let state = AppState {
        pool: pool.clone(),
        config,
        exchange_rates: ExchangeRateService::new(),
        notifications: NotificationService::new(None, None, "mailto:test@example.com".to_string()),
    };

    let app = build_router(state);
    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .expect("failed to bind ephemeral port");
    let addr: SocketAddr = listener.local_addr().unwrap();

    tokio::spawn(async move {
        axum::serve(listener, app).await.unwrap();
    });

    TestServer {
        base_url: format!("http://{addr}"),
        ws_url: format!("ws://{addr}"),
        pool,
        client: Client::new(),
    }
}

async fn create_group(srv: &TestServer, name: &str, currency: &str) -> Value {
    let res = srv
        .client
        .post(format!("{}/api/groups", srv.base_url))
        .json(&json!({ "name": name, "default_currency": currency }))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::CREATED);
    res.json().await.unwrap()
}

async fn add_person(srv: &TestServer, group_uuid: &str, name: &str) -> Value {
    let res = srv
        .client
        .post(format!("{}/api/groups/{group_uuid}/people", srv.base_url))
        .json(&json!({ "name": name }))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::CREATED);
    res.json().await.unwrap()
}

#[tokio::test]
async fn health_endpoint_reports_ok() {
    let srv = spawn_test_server().await;
    let res = srv
        .client
        .get(format!("{}/api/health", srv.base_url))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let body: Value = res.json().await.unwrap();
    assert_eq!(body["status"], "ok");
    assert_eq!(body["database"], "ok");
}

#[tokio::test]
async fn group_crud_summaries_and_error_format() {
    let srv = spawn_test_server().await;
    let group = create_group(&srv, "Viaje Bariloche", "ARS").await;
    let uuid = group["uuid"].as_str().unwrap().to_string();

    let res = srv
        .client
        .post(format!("{}/api/groups/summaries", srv.base_url))
        .json(&json!({ "uuids": [uuid] }))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let summaries: Vec<Value> = res.json().await.unwrap();
    assert_eq!(summaries.len(), 1);
    assert_eq!(summaries[0]["name"], "Viaje Bariloche");

    let res = srv
        .client
        .put(format!("{}/api/groups/{uuid}", srv.base_url))
        .json(&json!({ "name": "Bariloche 2026" }))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let updated: Value = res.json().await.unwrap();
    assert_eq!(updated["name"], "Bariloche 2026");

    let res = srv
        .client
        .delete(format!("{}/api/groups/{uuid}", srv.base_url))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::NO_CONTENT);

    let res = srv
        .client
        .get(format!("{}/api/groups/{uuid}", srv.base_url))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::NOT_FOUND);
    let err: Value = res.json().await.unwrap();
    assert_eq!(err["code"], "GROUP_NOT_FOUND");
    assert!(err["error"].as_str().unwrap().len() > 0);
}

#[tokio::test]
async fn expenses_debts_scoping_and_person_deletion_constraints() {
    let srv = spawn_test_server().await;
    let group1 = create_group(&srv, "Grupo Uno", "ARS").await;
    let uuid1 = group1["uuid"].as_str().unwrap().to_string();
    let group2 = create_group(&srv, "Grupo Dos", "ARS").await;
    let uuid2 = group2["uuid"].as_str().unwrap().to_string();

    let ana = add_person(&srv, &uuid1, "Ana").await;
    let beto = add_person(&srv, &uuid1, "Beto").await;
    let cami = add_person(&srv, &uuid1, "Cami").await;
    let extra = add_person(&srv, &uuid1, "Extra").await;

    let ana_id = ana["id"].as_i64().unwrap();
    let beto_id = beto["id"].as_i64().unwrap();
    let cami_id = cami["id"].as_i64().unwrap();
    let extra_id = extra["id"].as_i64().unwrap();

    // Agregar gasto igualitario entre Ana, Beto y Cami (100 ARS -> 33.34, 33.33, 33.33)
    let res = srv
        .client
        .post(format!("{}/api/groups/{uuid1}/expenses", srv.base_url))
        .json(&json!({
            "description": "Cena",
            "amount": 100.0,
            "currency": "ARS",
            "person_id": ana_id,
            "category": "comida",
            "split_type": "equal",
            "splits": [ana_id, beto_id, cami_id]
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::CREATED);
    let created_expense: Value = res.json().await.unwrap();
    assert_eq!(created_expense["payer_name"], "Ana");
    assert!(created_expense.get("pagador").is_none());

    // No se puede borrar pagador ni participante en split
    let res = srv
        .client
        .delete(format!(
            "{}/api/groups/{uuid1}/people/{ana_id}",
            srv.base_url
        ))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::CONFLICT);
    let err: Value = res.json().await.unwrap();
    assert_eq!(err["code"], "PERSON_HAS_EXPENSES");

    let res = srv
        .client
        .delete(format!(
            "{}/api/groups/{uuid1}/people/{beto_id}",
            srv.base_url
        ))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::CONFLICT);
    let err: Value = res.json().await.unwrap();
    assert_eq!(err["code"], "PERSON_HAS_SPLITS");

    // Sí se puede borrar persona sin gastos ni splits
    let res = srv
        .client
        .delete(format!(
            "{}/api/groups/{uuid1}/people/{extra_id}",
            srv.base_url
        ))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::NO_CONTENT);

    // Obtener grupo y validar deudas
    let detail: Value = srv
        .client
        .get(format!("{}/api/groups/{uuid1}", srv.base_url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(detail["expenses"][0]["payer_name"], "Ana");
    let debts = detail["debts"].as_array().unwrap();
    assert_eq!(debts.len(), 2);
    let debt_id = debts[0]["id"].as_i64().unwrap();
    let debt_amount = debts[0]["amount"].as_f64().unwrap();

    // Rechazar PATCH cruzando UUID de otro grupo
    let res = srv
        .client
        .patch(format!(
            "{}/api/groups/{uuid2}/debts/{debt_id}",
            srv.base_url
        ))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::NOT_FOUND);

    // Toggle sin body
    let res = srv
        .client
        .patch(format!(
            "{}/api/groups/{uuid1}/debts/{debt_id}",
            srv.base_url
        ))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let toggled: Value = res.json().await.unwrap();
    assert_eq!(toggled["is_paid"], true);

    // Agregar y eliminar un gasto que no altera la deuda previa (USD -> per_currency no cambia ARS)
    let res = srv
        .client
        .post(format!("{}/api/groups/{uuid1}/expenses", srv.base_url))
        .json(&json!({
            "description": "Cafe",
            "amount": 10.0,
            "currency": "USD",
            "exchange_rate": 1000.0,
            "person_id": beto_id,
            "split_type": "exact",
            "splits": [{ "person_id": beto_id, "amount": 10.0 }]
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::CREATED);

    let detail_after: Value = srv
        .client
        .get(format!("{}/api/groups/{uuid1}", srv.base_url))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let preserved = detail_after["debts"]
        .as_array()
        .unwrap()
        .iter()
        .find(|d| (d["amount"].as_f64().unwrap() - debt_amount).abs() < 0.001 && d["is_paid"] == true);
    assert!(preserved.is_some(), "is_paid should be preserved after recalculate");

    // Set explícito is_paid: false
    let preserved_id = preserved.unwrap()["id"].as_i64().unwrap();
    let res = srv
        .client
        .patch(format!(
            "{}/api/groups/{uuid1}/debts/{preserved_id}",
            srv.base_url
        ))
        .json(&json!({ "is_paid": false }))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let body: Value = res.json().await.unwrap();
    assert_eq!(body["is_paid"], false);

    // Cleanup
    let _ = srv
        .client
        .delete(format!("{}/api/groups/{uuid1}", srv.base_url))
        .send()
        .await;
    let _ = srv
        .client
        .delete(format!("{}/api/groups/{uuid2}", srv.base_url))
        .send()
        .await;
}

#[tokio::test]
async fn push_subscription_is_idempotent_and_vapid_returns_json() {
    let srv = spawn_test_server().await;
    let group = create_group(&srv, "Push Test", "ARS").await;
    let uuid = group["uuid"].as_str().unwrap().to_string();
    let group_id = group["id"].as_i64().unwrap() as i32;

    let res = srv
        .client
        .get(format!("{}/api/vapid-public-key", srv.base_url))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    let key_body: Value = res.json().await.unwrap();
    assert_eq!(key_body["public_key"], "test-vapid-public-key");

    let subscription = json!({
        "endpoint": "https://push.example.com/sub/unique-123",
        "keys": {
            "p256dh": "test-p256dh",
            "auth": "test-auth"
        }
    });

    for _ in 0..2 {
        let res = srv
            .client
            .post(format!("{}/api/groups/{uuid}/push/subscribe", srv.base_url))
            .json(&json!({ "subscription": subscription }))
            .send()
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::CREATED);
    }

    let count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM push_subscriptions WHERE group_id = $1",
    )
    .bind(group_id)
    .fetch_one(&srv.pool)
    .await
    .unwrap();
    assert_eq!(count, 1);

    let _ = srv
        .client
        .delete(format!("{}/api/groups/{uuid}", srv.base_url))
        .send()
        .await;
}

#[tokio::test]
async fn websocket_receives_group_updated_event() {
    let srv = spawn_test_server().await;
    let group = create_group(&srv, "WS Test", "ARS").await;
    let uuid = group["uuid"].as_str().unwrap().to_string();
    let person = add_person(&srv, &uuid, "Lucia").await;
    let person_id = person["id"].as_i64().unwrap();

    let (mut ws_stream, _) =
        connect_async(format!("{}/api/groups/{uuid}/ws", srv.ws_url))
            .await
            .expect("failed to connect websocket");

    // Dar tiempo al handler WS para registrar la suscripción
    tokio::time::sleep(Duration::from_millis(80)).await;

    let res = srv
        .client
        .post(format!("{}/api/groups/{uuid}/expenses", srv.base_url))
        .json(&json!({
            "description": "Almuerzo",
            "amount": 250.0,
            "currency": "ARS",
            "person_id": person_id
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::CREATED);

    let msg = tokio::time::timeout(Duration::from_secs(3), ws_stream.next())
        .await
        .expect("timed out waiting for websocket event")
        .expect("stream ended")
        .expect("ws error");

    match msg {
        Message::Text(text) => {
            let parsed: Value = serde_json::from_str(&text).unwrap();
            assert_eq!(parsed["type"], "GROUP_UPDATED");
            assert_eq!(parsed["uuid"], uuid);
        }
        other => panic!("unexpected ws message: {other:?}"),
    }

    let _ = srv
        .client
        .delete(format!("{}/api/groups/{uuid}", srv.base_url))
        .send()
        .await;
}

#[tokio::test]
async fn exchange_rate_invalid_currency_returns_400_json() {
    let srv = spawn_test_server().await;
    let res = srv
        .client
        .get(format!(
            "{}/api/exchange-rates?from=INVALID&to=ARS",
            srv.base_url
        ))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::BAD_REQUEST);
    let err: Value = res.json().await.unwrap();
    assert_eq!(err["code"], "INVALID_CURRENCY");

    let res_same = srv
        .client
        .get(format!(
            "{}/api/exchange-rates?from=USD&to=USD",
            srv.base_url
        ))
        .send()
        .await
        .unwrap();
    assert_eq!(res_same.status(), StatusCode::OK);
    let body: Value = res_same.json().await.unwrap();
    assert_eq!(body["rate"], 1.0);
    assert!(body.get("source_label").is_some());
    assert!(body.get("updated_at").is_some());
    assert!(body.get("sourceLabel").is_none());
}
