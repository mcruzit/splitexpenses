use sqlx::PgPool;

pub async fn initialize_db(pool: &PgPool) -> Result<(), sqlx::Error> {
    let mut tx = pool.begin().await?;

    // Evita condiciones de carrera cuando múltiples instancias/tests inicializan la DB a la vez
    sqlx::query("SELECT pg_advisory_xact_lock(987654321)")
        .execute(&mut *tx)
        .await?;

    sqlx::query(r#"CREATE EXTENSION IF NOT EXISTS "uuid-ossp";"#)
        .execute(&mut *tx)
        .await?;

    // 1. Tabla para los grupos de gastos
    sqlx::query(
        r#"
        CREATE TABLE IF NOT EXISTS groups (
            id SERIAL PRIMARY KEY,
            uuid VARCHAR(36) NOT NULL UNIQUE,
            name VARCHAR(255) NOT NULL,
            default_currency VARCHAR(5) NOT NULL DEFAULT 'ARS',
            settlement_mode VARCHAR(16) NOT NULL DEFAULT 'per_currency',
            created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        );
        "#,
    )
    .execute(&mut *tx)
    .await?;

    // 2. Tabla para las personas, vinculadas a un grupo
    sqlx::query(
        r#"
        CREATE TABLE IF NOT EXISTS persons (
            id SERIAL PRIMARY KEY,
            group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE,
            name VARCHAR(255) NOT NULL,
            created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        );
        "#,
    )
    .execute(&mut *tx)
    .await?;

    // 3. Tabla para los gastos, vinculados a una persona y un grupo
    sqlx::query(
        r#"
        CREATE TABLE IF NOT EXISTS expenses (
            id SERIAL PRIMARY KEY,
            group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE,
            person_id INTEGER REFERENCES persons(id) ON DELETE SET NULL,
            description VARCHAR(255) NOT NULL,
            amount NUMERIC(10, 2) NOT NULL,
            currency VARCHAR(5) NOT NULL DEFAULT 'ARS' CHECK (currency IN ('ARS', 'BRL', 'USD', 'EUR')),
            category VARCHAR(32) NOT NULL DEFAULT 'otros',
            split_type VARCHAR(16) NOT NULL DEFAULT 'equal',
            exchange_rate NUMERIC(14, 6),
            rate_source VARCHAR(24),
            date DATE NOT NULL,
            created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        );
        "#,
    )
    .execute(&mut *tx)
    .await?;

    // 4. Tabla para las suscripciones a notificaciones push
    sqlx::query(
        r#"
        CREATE TABLE IF NOT EXISTS push_subscriptions (
            id SERIAL PRIMARY KEY,
            subscription_info JSONB NOT NULL,
            group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE,
            created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        );
        "#,
    )
    .execute(&mut *tx)
    .await?;

    // 5. Tabla para las deudas calculadas
    sqlx::query(
        r#"
        CREATE TABLE IF NOT EXISTS debts (
            id SERIAL PRIMARY KEY,
            group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
            from_person_id INTEGER NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
            to_person_id INTEGER NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
            amount NUMERIC(10, 2) NOT NULL,
            currency VARCHAR(5) NOT NULL DEFAULT 'ARS',
            is_paid BOOLEAN NOT NULL DEFAULT FALSE,
            created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        );
        "#,
    )
    .execute(&mut *tx)
    .await?;

    // 6. Tabla para la división personalizada de gastos
    sqlx::query(
        r#"
        CREATE TABLE IF NOT EXISTS expense_splits (
            id SERIAL PRIMARY KEY,
            expense_id INTEGER NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
            person_id INTEGER NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
            amount NUMERIC(10, 2) NOT NULL,
            UNIQUE (expense_id, person_id)
        );
        "#,
    )
    .execute(&mut *tx)
    .await?;

    // --- Migraciones idempotentes para bases existentes ---
    let migrations = [
        r#"ALTER TABLE groups ADD COLUMN IF NOT EXISTS default_currency VARCHAR(5) NOT NULL DEFAULT 'ARS';"#,
        r#"ALTER TABLE groups ADD COLUMN IF NOT EXISTS settlement_mode VARCHAR(16) NOT NULL DEFAULT 'per_currency';"#,
        r#"ALTER TABLE groups DROP CONSTRAINT IF EXISTS groups_settlement_mode_check;"#,
        r#"ALTER TABLE groups ADD CONSTRAINT groups_settlement_mode_check CHECK (settlement_mode IN ('per_currency', 'consolidated'));"#,
        r#"ALTER TABLE expenses DROP CONSTRAINT IF EXISTS expenses_currency_check;"#,
        r#"ALTER TABLE expenses ALTER COLUMN currency TYPE VARCHAR(5);"#,
        r#"ALTER TABLE expenses ALTER COLUMN currency SET DEFAULT 'ARS';"#,
        r#"UPDATE expenses SET currency = 'ARS' WHERE currency = '$';"#,
        r#"UPDATE expenses SET currency = 'BRL' WHERE currency = 'R';"#,
        r#"ALTER TABLE expenses ADD CONSTRAINT expenses_currency_check CHECK (currency IN ('ARS', 'BRL', 'USD', 'EUR'));"#,
        r#"ALTER TABLE expenses ADD COLUMN IF NOT EXISTS category VARCHAR(32) NOT NULL DEFAULT 'otros';"#,
        r#"ALTER TABLE expenses ADD COLUMN IF NOT EXISTS split_type VARCHAR(16) NOT NULL DEFAULT 'equal';"#,
        r#"ALTER TABLE expenses ADD COLUMN IF NOT EXISTS exchange_rate NUMERIC(14, 6);"#,
        r#"ALTER TABLE expenses ADD COLUMN IF NOT EXISTS rate_source VARCHAR(24);"#,
        r#"ALTER TABLE debts ALTER COLUMN currency TYPE VARCHAR(5);"#,
        r#"ALTER TABLE debts ALTER COLUMN currency SET DEFAULT 'ARS';"#,
        r#"UPDATE debts SET currency = 'ARS' WHERE currency = '$';"#,
        r#"UPDATE debts SET currency = 'BRL' WHERE currency = 'R';"#,
        // Deduplicación e índice único para push_subscriptions
        r#"
        DELETE FROM push_subscriptions a
        USING push_subscriptions b
        WHERE a.id < b.id
          AND a.group_id = b.group_id
          AND a.subscription_info->>'endpoint' = b.subscription_info->>'endpoint';
        "#,
        r#"
        CREATE UNIQUE INDEX IF NOT EXISTS idx_push_subscriptions_group_endpoint
          ON push_subscriptions (group_id, (subscription_info->>'endpoint'));
        "#,
    ];

    for stmt in migrations {
        sqlx::query(stmt).execute(&mut *tx).await?;
    }

    tx.commit().await?;
    tracing::info!("Database tables checked/created successfully.");
    Ok(())
}
