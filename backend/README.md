# Backend: API del Divisor de Gastos (Rust)

Servicio de backend para la aplicación **Divisor de Gastos**, implementado en **Rust** con **Axum 0.8**, **Tokio**, **SQLx 0.8** y **rust_decimal**.

## Stack

- **Rust + Axum 0.8:** API REST y WebSockets nativos sobre Tokio.
- **SQLx 0.8 + PostgreSQL 16:** Pool de conexiones asíncrono, transacciones y migraciones idempotentes al iniciar.
- **rust_decimal:** Aritmética decimal exacta para montos, divisiones, tasas de cambio y liquidación de deudas.
- **reqwest:** Cliente HTTP con caché en memoria (TTL 30 min) y fallback `stale` para DolarAPI MEP y tasas internacionales.
- **web-push:** Notificaciones Web Push firmadas con VAPID y limpieza automática de suscripciones expiradas (`404`/`410`).
- **Docker multi-stage:** Compilación 100% dentro de Docker en una imagen final liviana con usuario no-root.

## Estructura

```text
backend/
├── Cargo.toml
├── Dockerfile
├── .dockerignore
├── src/
│   ├── main.rs               # Bootstrap, DB init, servidor HTTP y graceful shutdown
│   ├── lib.rs                # build_router y exports para integration tests
│   ├── config.rs             # Lectura de variables de entorno
│   ├── error.rs              # AppError -> JSON { code, error }
│   ├── db.rs                 # Esquema y migraciones idempotentes
│   ├── state.rs              # AppState compartido
│   ├── domain/
│   │   ├── currency.rs       # Normalización y redondeo exacto
│   │   ├── expense.rs        # Categorías, fechas y validación de splits
│   │   └── debt.rs           # Balances, conversión y simplificación de deudas
│   ├── services/
│   │   ├── exchange_rate.rs  # Integración con DolarAPI / open.er-api / currency-api
│   │   ├── notifications.rs  # WebSockets en memoria y Web Push VAPID
│   │   └── debt_service.rs   # Recálculo transaccional preservando is_paid
│   └── routes/
│       ├── health.rs         # GET /api/health
│       ├── push.rs           # VAPID key y suscripción por grupo
│       ├── exchange_rates.rs # GET /api/exchange-rates
│       ├── groups.rs         # CRUD de grupos y summaries
│       ├── people.rs         # CRUD de personas
│       ├── expenses.rs       # CRUD de gastos
│       ├── debts.rs          # Actualización de estado de deudas
│       └── ws.rs             # WebSocket por grupo
└── tests/
    └── api_integration.rs    # Tests HTTP y WebSocket contra PostgreSQL real
```

## Endpoints

Todos los errores devuelven `{ "code": "ERROR_CODE", "error": "Mensaje descriptivo" }`.

- `GET /api/health` — Verifica estado de la API y conexión a PostgreSQL.
- `GET /api/vapid-public-key` — Devuelve `{ "public_key": "..." }`.
- `POST /api/groups/{group_uuid}/push/subscribe` — Suscribe un endpoint al grupo (idempotente).
- `GET /api/exchange-rates?from=&to=` — Devuelve `{ from, to, rate, source_label, updated_at, stale }`.
- `POST /api/groups` — Crea un grupo.
- `POST /api/groups/summaries` — Devuelve resúmenes para hasta 20 UUIDs.
- `GET /api/groups/{group_uuid}` — Detalle completo (gastos con `payer_name`, deudas, balances y total consolidado).
- `PUT /api/groups/{group_uuid}` — Actualiza nombre, moneda principal y/o modo de liquidación.
- `DELETE /api/groups/{group_uuid}` — Elimina un grupo (notifica por push antes del borrado en cascada).
- `POST /api/groups/{group_uuid}/people` — Añade una persona.
- `PUT /api/groups/{group_uuid}/people/{person_id}` — Actualiza el nombre de una persona.
- `DELETE /api/groups/{group_uuid}/people/{person_id}` — Elimina una persona si no tiene gastos ni splits.
- `POST /api/groups/{group_uuid}/expenses` — Crea un gasto (`equal` o `exact`).
- `PUT /api/groups/{group_uuid}/expenses/{expense_id}` — Actualiza un gasto.
- `DELETE /api/groups/{group_uuid}/expenses/{expense_id}` — Elimina un gasto.
- `PATCH /api/groups/{group_uuid}/debts/{debt_id}` — Alterna `is_paid` (o acepta `{ "is_paid": bool }`).
- `WS /api/groups/{group_uuid}/ws` — Canal en tiempo real (`GROUP_UPDATED`).

## Variables de Entorno

- `PORT` (opcional, por defecto `3000`)
- `DATABASE_URL` (requerida)
- `VAPID_PUBLIC_KEY` (opcional, necesaria para Web Push)
- `VAPID_PRIVATE_KEY` (opcional, necesaria para Web Push)
- `VAPID_SUBJECT` (opcional, por defecto `mailto:maximiliano.l.cruz@gmail.com`)
- `RUST_LOG` (opcional, por defecto `info`)

## Tests (vía Docker)

Desde la raíz del proyecto:

```bash
make test-backend      # Unit tests de lógica de dominio
make test-integration  # Tests E2E HTTP + WebSocket contra PostgreSQL real
```
