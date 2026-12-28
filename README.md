# Expense Splitter

"Expense Splitter" is a progressive web application (PWA) designed to simplify the management of shared expenses in groups. Whether for a trip with friends, household expenses, or any situation where you need to split bills, this application offers a fast, offline-first, and easy-to-use solution.

The application allows users to create groups, add participants, log expenses, and automatically calculate who owes whom, minimizing the number of transactions required.

## Features

-   **Group Creation:** Create expense groups with a unique name and easily share them with a code.
-   **Participant Management:** Add or remove people from a group at any time.
-   **Expense Logging:** Record who paid what, with a description and amount.
-   **Debt Calculation:** An optimized algorithm that calculates the simplest way to settle debts, reducing the number of payments between participants.
-   **Offline Functionality:** Thanks to the implementation of Service Workers, the application works without an internet connection. Changes are automatically synchronized when the connection is restored.
-   **Push Notifications:** Stay up-to-date with changes in your groups with real-time push notifications.
-   **Modern and Responsive Interface:** A clean and modern user interface built with Ionic components, adaptable to mobile and desktop devices.
-   **Installable (PWA):** It can be installed on the desktop or on the home screen of a mobile device for quick access.

## Technologies Used

### Backend

-   **Rust + Axum 0.8:** High-performance async REST API and WebSocket server over Tokio.
-   **SQLx 0.8 + PostgreSQL 16:** Async database pool, transactions, and idempotent startup migrations.
-   **rust_decimal:** Exact decimal arithmetic for amounts, splits, exchange rates, and debt simplification.
-   **reqwest:** HTTP client with in-memory TTL caching for exchange rates.
-   **web-push:** VAPID-signed Web Push notifications with automatic cleanup of expired subscriptions.

### Frontend

-   **Vanilla JavaScript (ESM):** Application logic written in modern, modular JavaScript.
-   **LitElement:** Base for creating lightweight and fast web components.
-   **Ionic Framework (Web Components):** For building the user interface.
-   **Navigo:** JavaScript router for in-app navigation.
-   **Service Workers:** For offline functionality and cache management.
-   **Caddy:** Web server for serving the frontend static files.

## Project Structure

```
.
├── backend/
├── frontend/
├── .env
├── docker-compose.yaml
└── README.md
```

## Getting Started

The easiest way to run the project is using Docker and Docker Compose.

### Prerequisites

-   Docker
-   Docker Compose

### Steps

1.  **Clone the Repository:**
    ```bash
    git clone <REPOSITORY_URL>
    cd expense-splitter
    ```

2.  **Set Up Environment Variables:**
    Create a `.env` file in the project root, based on the `.env.example` file or using the following content:

    ```
    DATABASE_USER=user
    DATABASE_PASS=password
    DATABASE_PORT=5432
    DATABASE_NAME=splitexpenses

    VAPID_PUBLIC_KEY=...
    VAPID_PRIVATE_KEY=...
    VAPID_SUBJECT=mailto:you@example.com
    RUST_LOG=info
    ```
    > **Note:** VAPID keys are required for push notifications. You can generate them using `npx web-push generate-vapid-keys`.

3.  **Start the Services:**
    Run the following command to build the images and start all the containers:

    ```bash
    make up-build
    ```

4.  **Access the Application:**
    Once the containers are running, open your web browser and go to:
    **`http://localhost:8000`**

## Dependencies

### Backend (`backend/Cargo.toml`)

-   `axum` (0.8, with `ws`)
-   `tokio` (1)
-   `tower-http` (0.6)
-   `sqlx` (0.8, PostgreSQL + `rust_decimal` + `chrono` + `json` + `uuid`)
-   `rust_decimal` (1)
-   `reqwest` (0.12, `rustls-tls`)
-   `web-push` (0.11, `hyper-client`)
-   `serde` / `serde_json` / `tracing` / `thiserror` / `uuid` / `chrono`

## Tests

```bash
make test-backend      # Rust unit tests inside Docker
make test-integration  # HTTP + WebSocket integration tests against PostgreSQL
```