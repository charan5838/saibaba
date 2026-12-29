'use strict';

/**
 * Migrate all data from local SQLite (`data/saibaba.db`) to Neon PostgreSQL.
 *
 * Prerequisites:
 *   1. Install the PostgreSQL driver:   npm.cmd install pg
 *   2. Add your Neon connection string to `.env`:
 *        DATABASE_URL=postgresql://USER:PASSWORD@HOST/DBNAME?sslmode=require
 *   3. Run:
 *        node scripts/migrate-to-neon.js
 *
 * Safety:
 *   - Read-only against your local SQLite database (never deletes local data).
 *   - Runs inside a single PostgreSQL transaction so partial failures roll back cleanly.
 *   - Uses ON CONFLICT DO NOTHING so re-running it is safe, then resets all ID sequences
 *     and prints a side-by-side row-count comparison.
 */

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const config = require('../src/config');

const SCHEMA_PG_PATH = path.join(config.ROOT_DIR, 'db', 'schema.postgres.sql');

const toBool = (v) => Boolean(Number(v));

const TABLE_SPECS = [
  {
    name: 'users',
    columns: ['id', 'mobile', 'email', 'password_hash', 'role', 'display_name', 'is_active', 'last_login_at', 'created_at', 'updated_at'],
    boolCols: ['is_active'],
    conflictCol: 'id',
    hasSequence: true,
  },
  {
    name: 'sessions',
    columns: ['id', 'token_hash', 'csrf_token', 'user_id', 'ip_address', 'user_agent', 'expires_at', 'created_at'],
    boolCols: [],
    conflictCol: 'id',
    hasSequence: true,
  },
  {
    name: 'shops',
    columns: [
      'id', 'user_id', 'shop_code', 'shop_name', 'owner_name', 'mobile', 'email',
      'address', 'area', 'city', 'gst_number', 'status',
      'opening_balance_paise', 'credit_limit_paise', 'admin_notes',
      'approved_by', 'approved_at', 'is_demo', 'created_at', 'updated_at',
    ],
    boolCols: ['is_demo'],
    conflictCol: 'id',
    hasSequence: true,
  },
  {
    name: 'products',
    columns: [
      'id', 'sku', 'name', 'category', 'brand', 'unit', 'description', 'hsn_code',
      'mrp_paise', 'wholesale_price_paise', 'gst_percent', 'stock_qty',
      'low_stock_threshold', 'image_url', 'is_active', 'is_demo', 'created_at', 'updated_at',
    ],
    boolCols: ['is_active', 'is_demo'],
    conflictCol: 'id',
    hasSequence: true,
  },
  {
    name: 'stock_movements',
    columns: ['id', 'product_id', 'change_qty', 'balance_after', 'reason', 'reference_type', 'reference_id', 'notes', 'created_by', 'created_at'],
    boolCols: [],
    conflictCol: 'id',
    hasSequence: true,
  },
  {
    name: 'orders',
    columns: [
      'id', 'order_number', 'shop_id', 'status', 'subtotal_paise', 'gst_paise',
      'discount_paise', 'total_paise', 'customer_notes', 'admin_notes',
      'placed_by_user_id', 'confirmed_at', 'dispatched_at', 'delivered_at',
      'cancelled_at', 'is_demo', 'created_at', 'updated_at',
    ],
    boolCols: ['is_demo'],
    conflictCol: 'id',
    hasSequence: true,
  },
  {
    name: 'order_items',
    columns: [
      'id', 'order_id', 'product_id', 'sku_snapshot', 'product_name_snapshot',
      'unit_snapshot', 'hsn_snapshot', 'quantity', 'unit_price_paise',
      'gst_percent_snapshot', 'line_subtotal_paise', 'line_gst_paise', 'line_total_paise',
    ],
    boolCols: [],
    conflictCol: 'id',
    hasSequence: true,
  },
  {
    name: 'payments',
    columns: [
      'id', 'receipt_number', 'shop_id', 'order_id', 'amount_paise', 'payment_mode',
      'reference_number', 'payment_date', 'notes', 'is_voided', 'void_reason',
      'voided_by', 'voided_at', 'recorded_by', 'is_demo', 'created_at',
    ],
    boolCols: ['is_voided', 'is_demo'],
    conflictCol: 'id',
    hasSequence: true,
  },
  {
    name: 'audit_logs',
    columns: ['id', 'actor_user_id', 'actor_role', 'actor_name', 'action', 'entity_type', 'entity_id', 'summary', 'details_json', 'ip_address', 'created_at'],
    boolCols: [],
    conflictCol: 'id',
    hasSequence: true,
  },
  {
    name: 'app_settings',
    columns: ['key', 'value', 'updated_at'],
    boolCols: [],
    conflictCol: 'key',
    hasSequence: false,
  },
];

function getSqliteColumns(sqliteDb, tableName) {
  return new Set(sqliteDb.prepare(`PRAGMA table_info(${tableName})`).all().map((c) => c.name));
}

async function main() {
  const connectionString = (process.env.DATABASE_URL || '').trim();
  if (!connectionString) {
    console.error('\nERROR: DATABASE_URL is not set.');
    console.error('Add your Neon PostgreSQL connection string to `.env`:');
    console.error('  DATABASE_URL=postgresql://USER:PASSWORD@HOST/DBNAME?sslmode=require\n');
    process.exit(1);
  }

  let Client;
  try {
    ({ Client } = require('pg'));
  } catch {
    console.error('\nERROR: The `pg` package is not installed.');
    console.error('Run:  npm.cmd install pg\n');
    process.exit(1);
  }

  const sqliteDb = new DatabaseSync(config.DB_PATH, { readOnly: true });
  const schemaSql = fs.readFileSync(SCHEMA_PG_PATH, 'utf8');

  const client = new Client({
    connectionString,
    ssl: connectionString.includes('localhost') || connectionString.includes('127.0.0.1')
      ? false
      : { rejectUnauthorized: true },
  });

  await client.connect();
  console.log('\nConnected to Neon PostgreSQL.');

  const report = [];

  try {
    await client.query('BEGIN');
    await client.query(schemaSql);
    console.log('Schema applied (tables, indexes, and v_shop_balances view ready).\n');

    for (const spec of TABLE_SPECS) {
      const available = getSqliteColumns(sqliteDb, spec.name);
      const cols = spec.columns.filter((c) => available.has(c));
      const rows = sqliteDb.prepare(`SELECT ${cols.join(', ')} FROM ${spec.name}`).all();
      const boolSet = new Set(spec.boolCols);

      let inserted = 0;
      if (rows.length > 0) {
        const colList = cols.join(', ');
        const placeholders = cols.map((_, idx) => `$${idx + 1}`).join(', ');
        const sql = `INSERT INTO ${spec.name} (${colList}) VALUES (${placeholders}) ON CONFLICT (${spec.conflictCol}) DO NOTHING`;

        for (const row of rows) {
          const values = cols.map((c) => {
            const val = row[c];
            if (val === undefined || val === null) return null;
            return boolSet.has(c) ? toBool(val) : val;
          });
          const res = await client.query(sql, values);
          inserted += res.rowCount || 0;
        }
      }

      if (spec.hasSequence) {
        await client.query(
          `SELECT setval(pg_get_serial_sequence($1, 'id'), COALESCE((SELECT MAX(id) FROM ${spec.name}), 1), (SELECT COUNT(*) > 0 FROM ${spec.name}))`,
          [spec.name]
        );
      }

      const pgCountRes = await client.query(`SELECT COUNT(*)::int AS cnt FROM ${spec.name}`);
      const pgCount = pgCountRes.rows[0].cnt;
      report.push({
        table: spec.name,
        sqlite: rows.length,
        inserted,
        postgres: pgCount,
        ok: pgCount >= rows.length,
      });
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('\nMigration failed and was rolled back:', err.message);
    await client.end();
    sqliteDb.close();
    process.exit(1);
  }

  console.log('=== Migration Verification ===');
  console.table(report);

  const balCheck = await client.query(`SELECT COUNT(*)::int AS cnt FROM v_shop_balances`);
  console.log(`v_shop_balances view ready (${balCheck.rows[0].cnt} shop balance row(s)).`);
  console.log('\nDONE! All data from data/saibaba.db has been copied to Neon PostgreSQL.\n');

  await client.end();
  sqliteDb.close();
}

main().catch((err) => {
  console.error('\nUnexpected error:', err);
  process.exit(1);
});
