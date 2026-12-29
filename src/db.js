'use strict';

const fs = require('node:fs');
const { Pool, types } = require('pg');
const config = require('./config');

// Parse PostgreSQL BIGINT (OID 20) and NUMERIC (OID 1700) as JS numbers
// All monetary values are integer paise (safe up to ~₹90 trillion).
types.setTypeParser(20, (val) => (val === null ? null : Number(val)));
types.setTypeParser(1700, (val) => (val === null ? null : Number(val)));

// Format PostgreSQL DATE (OID 1082) as raw YYYY-MM-DD string (avoid timezone shift)
types.setTypeParser(1082, (val) => val);

let poolInstance = null;

function createPool(connectionString = config.DATABASE_URL) {
  if (!connectionString) {
    throw new Error(
      'DATABASE_URL is not set. Add your Neon PostgreSQL connection string to .env:\n' +
      '  DATABASE_URL=postgresql://USER:PASSWORD@HOST/neondb?sslmode=require'
    );
  }
  const isLocal = connectionString.includes('localhost') || connectionString.includes('127.0.0.1');
  return new Pool({
    connectionString,
    ssl: isLocal ? false : { rejectUnauthorized: true },
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 15_000,
  });
}

function getPool() {
  if (!poolInstance) {
    poolInstance = createPool(config.DATABASE_URL);
  }
  return poolInstance;
}

function wrapDb(executor) {
  return {
    raw: executor,
    query: (text, params = []) => executor.query(text, params),
    get: async (text, params = []) => {
      const res = await executor.query(text, params);
      return res.rows[0] || null;
    },
    all: async (text, params = []) => {
      const res = await executor.query(text, params);
      return res.rows;
    },
    run: async (text, params = []) => {
      const res = await executor.query(text, params);
      return { rowCount: res.rowCount || 0, rows: res.rows };
    },
  };
}

function getDb() {
  return wrapDb(getPool());
}

async function initDatabase(connectionString = config.DATABASE_URL) {
  if (!poolInstance) {
    poolInstance = createPool(connectionString);
  }
  const schemaSql = fs.readFileSync(config.PG_SCHEMA_PATH, 'utf8');
  await poolInstance.query(schemaSql);

  // Default app settings
  const defaults = [
    ['agency_name', config.AGENCY_NAME],
    ['agency_subtitle', config.AGENCY_SUBTITLE],
    ['agency_location', config.AGENCY_LOCATION],
    ['agency_phone', ''],
    ['agency_gst', ''],
    ['is_demo_seeded', '0'],
  ];
  for (const [k, v] of defaults) {
    await poolInstance.query(
      `INSERT INTO app_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING`,
      [k, v]
    );
  }
  return getDb();
}

async function withTransaction(fn) {
  const client = await getPool().connect();
  const tx = wrapDb(client);
  try {
    await client.query('BEGIN');
    const result = await fn(tx);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Ignore rollback errors
    }
    throw err;
  } finally {
    client.release();
  }
}

async function nextSequenceCode(db, counterKey, prefix, padLength = 4) {
  const row = await db.get(
    `INSERT INTO app_settings (key, value, updated_at)
     VALUES ($1, '1', NOW())
     ON CONFLICT (key) DO UPDATE SET
       value = (COALESCE(NULLIF(app_settings.value, '')::integer, 0) + 1)::text,
       updated_at = NOW()
     RETURNING value`,
    [counterKey]
  );
  const next = Number.parseInt(row.value, 10) || 1;
  return `${prefix}${String(next).padStart(padLength, '0')}`;
}

function nextOrderNumber(db) {
  const year = new Date().getFullYear();
  return nextSequenceCode(db, `seq_order_${year}`, `SB-${year}-`, 4);
}

function nextReceiptNumber(db) {
  const year = new Date().getFullYear();
  return nextSequenceCode(db, `seq_receipt_${year}`, `RCP-${year}-`, 4);
}

function nextShopCode(db) {
  return nextSequenceCode(db, 'seq_shop_code', 'SHP-', 4);
}

async function getSetting(key, fallback = '', db = getDb()) {
  const row = await db.get('SELECT value FROM app_settings WHERE key = $1', [key]);
  return row ? row.value : fallback;
}

async function setSetting(key, value, db = getDb()) {
  await db.run(
    `INSERT INTO app_settings (key, value, updated_at)
     VALUES ($1, $2, NOW())
     ON CONFLICT (key) DO UPDATE SET
       value = EXCLUDED.value,
       updated_at = NOW()`,
    [key, String(value)]
  );
}

async function closeDb() {
  if (poolInstance) {
    await poolInstance.end();
    poolInstance = null;
  }
}

module.exports = {
  getPool,
  getDb,
  initDatabase,
  withTransaction,
  nextOrderNumber,
  nextReceiptNumber,
  nextShopCode,
  getSetting,
  setSetting,
  closeDb,
};
