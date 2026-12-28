const { Pool } = require('pg');

// El pool de conexiones usará automáticamente la variable de entorno DATABASE_URL
// que le pasaremos desde docker-compose.
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

const initializeDb = async () => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Habilitar la extensión para generar UUIDs si no existe
    await client.query('CREATE EXTENSION IF NOT EXISTS "uuid-ossp";');

    // 1. Tabla para los grupos de gastos
    await client.query(`
      CREATE TABLE IF NOT EXISTS groups (
        id SERIAL PRIMARY KEY,
        uuid VARCHAR(36) NOT NULL UNIQUE,
        name VARCHAR(255) NOT NULL,
        default_currency VARCHAR(5) NOT NULL DEFAULT 'ARS',
        settlement_mode VARCHAR(16) NOT NULL DEFAULT 'per_currency',
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // 2. Tabla para las personas, vinculadas a un grupo
    await client.query(`
      CREATE TABLE IF NOT EXISTS persons (
        id SERIAL PRIMARY KEY,
        group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE,
        name VARCHAR(255) NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // 3. Tabla para los gastos, vinculados a una persona y un grupo
    await client.query(`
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
    `);

    // 4. Tabla para las suscripciones a notificaciones push
    await client.query(`
      CREATE TABLE IF NOT EXISTS push_subscriptions (
        id SERIAL PRIMARY KEY,
        subscription_info JSONB NOT NULL,
        group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // 5. Tabla para las deudas calculadas
    await client.query(`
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
    `);

    // 6. Tabla para la división personalizada de gastos
    await client.query(`
      CREATE TABLE IF NOT EXISTS expense_splits (
        id SERIAL PRIMARY KEY,
        expense_id INTEGER NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
        person_id INTEGER NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
        amount NUMERIC(10, 2) NOT NULL,
        UNIQUE (expense_id, person_id)
      );
    `);

    // --- Migraciones idempotentes para bases existentes ---
    await client.query(`
      ALTER TABLE groups
        ADD COLUMN IF NOT EXISTS default_currency VARCHAR(5) NOT NULL DEFAULT 'ARS';
    `);
    await client.query(`
      ALTER TABLE groups
        ADD COLUMN IF NOT EXISTS settlement_mode VARCHAR(16) NOT NULL DEFAULT 'per_currency';
    `);
    await client.query(`ALTER TABLE groups DROP CONSTRAINT IF EXISTS groups_settlement_mode_check;`);
    await client.query(`
      ALTER TABLE groups
        ADD CONSTRAINT groups_settlement_mode_check CHECK (settlement_mode IN ('per_currency', 'consolidated'));
    `);

    await client.query(`ALTER TABLE expenses DROP CONSTRAINT IF EXISTS expenses_currency_check;`);
    await client.query(`ALTER TABLE expenses ALTER COLUMN currency TYPE VARCHAR(5);`);
    await client.query(`ALTER TABLE expenses ALTER COLUMN currency SET DEFAULT 'ARS';`);
    await client.query(`UPDATE expenses SET currency = 'ARS' WHERE currency = '$';`);
    await client.query(`UPDATE expenses SET currency = 'BRL' WHERE currency = 'R';`);
    await client.query(`
      ALTER TABLE expenses
        ADD CONSTRAINT expenses_currency_check CHECK (currency IN ('ARS', 'BRL', 'USD', 'EUR'));
    `);
    await client.query(`
      ALTER TABLE expenses
        ADD COLUMN IF NOT EXISTS category VARCHAR(32) NOT NULL DEFAULT 'otros';
    `);
    await client.query(`
      ALTER TABLE expenses
        ADD COLUMN IF NOT EXISTS split_type VARCHAR(16) NOT NULL DEFAULT 'equal';
    `);
    await client.query(`
      ALTER TABLE expenses
        ADD COLUMN IF NOT EXISTS exchange_rate NUMERIC(14, 6);
    `);
    await client.query(`
      ALTER TABLE expenses
        ADD COLUMN IF NOT EXISTS rate_source VARCHAR(24);
    `);

    await client.query(`ALTER TABLE debts ALTER COLUMN currency TYPE VARCHAR(5);`);
    await client.query(`ALTER TABLE debts ALTER COLUMN currency SET DEFAULT 'ARS';`);
    await client.query(`UPDATE debts SET currency = 'ARS' WHERE currency = '$';`);
    await client.query(`UPDATE debts SET currency = 'BRL' WHERE currency = 'R';`);

    await client.query('COMMIT');
    console.log('Database tables checked/created successfully.');
  } catch (e) {
    await client.query('ROLLBACK');
    console.error('Error initializing database', e);
    throw e;
  } finally {
    client.release();
  }
};

module.exports = {
  query: (text, params) => pool.query(text, params),
  initializeDb,
  pool,
};
