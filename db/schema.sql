-- Saibaba — Astral Adhesives Wholesale Agency, Mahabubabad
-- SQLite Relational Database Schema
-- All monetary amounts are stored as INTEGER PAISE (1 INR = 100 paise)
-- to guarantee exact arithmetic without floating-point rounding errors.

PRAGMA foreign_keys = ON;

-- 1. Authentication Users (both admin and retail shop accounts)
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  mobile TEXT NOT NULL UNIQUE,                 -- 10-digit Indian mobile number (normalized)
  email TEXT UNIQUE,                           -- Optional normalized lowercase email
  password_hash TEXT NOT NULL,                 -- scrypt$N$r$p$<saltHex>$<hashHex>
  role TEXT NOT NULL CHECK (role IN ('admin', 'shop')),
  display_name TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  last_login_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);

-- 2. Server-side opaque sessions (stores SHA-256 hash of cookie token only)
CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token_hash TEXT NOT NULL UNIQUE,
  csrf_token TEXT NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ip_address TEXT,
  user_agent TEXT,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

-- 3. Retail Shop Profiles (1:1 with users where role = 'shop')
CREATE TABLE IF NOT EXISTS shops (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  shop_code TEXT NOT NULL UNIQUE,              -- e.g. SHP-0001
  shop_name TEXT NOT NULL,
  owner_name TEXT NOT NULL,
  mobile TEXT NOT NULL UNIQUE,
  email TEXT,
  address TEXT NOT NULL,
  area TEXT NOT NULL,
  city TEXT NOT NULL DEFAULT 'Mahabubabad',
  gst_number TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'inactive', 'rejected')),
  opening_balance_paise INTEGER NOT NULL DEFAULT 0,   -- Existing balance carried forward when onboarding
  credit_limit_paise INTEGER NOT NULL DEFAULT 0,      -- 0 means no explicit limit
  admin_notes TEXT,
  approved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  approved_at TEXT,
  is_demo INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_shops_status ON shops(status);
CREATE INDEX IF NOT EXISTS idx_shops_area ON shops(area);
CREATE INDEX IF NOT EXISTS idx_shops_name ON shops(shop_name COLLATE NOCASE);

-- 4. Product Catalog (Astral Adhesives wholesale products)
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sku TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  brand TEXT NOT NULL DEFAULT 'Astral Adhesives',
  unit TEXT NOT NULL,                          -- e.g. '100 g Tube', '1 kg Pack', 'Carton (24 pcs)'
  description TEXT,
  hsn_code TEXT,
  mrp_paise INTEGER NOT NULL DEFAULT 0 CHECK (mrp_paise >= 0),
  wholesale_price_paise INTEGER NOT NULL CHECK (wholesale_price_paise >= 0),
  gst_percent REAL NOT NULL DEFAULT 18 CHECK (gst_percent >= 0 AND gst_percent <= 28),
  stock_qty INTEGER NOT NULL DEFAULT 0 CHECK (stock_qty >= 0),
  low_stock_threshold INTEGER NOT NULL DEFAULT 10 CHECK (low_stock_threshold >= 0),
  image_url TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  is_demo INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_products_active ON products(is_active);
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category);
CREATE INDEX IF NOT EXISTS idx_products_name ON products(name COLLATE NOCASE);

-- 5. Inventory / Stock Movement Log
CREATE TABLE IF NOT EXISTS stock_movements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  change_qty INTEGER NOT NULL,                 -- Positive = stock in, Negative = stock out
  balance_after INTEGER NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('initial', 'restock', 'adjustment', 'order_out', 'cancel_restore', 'return')),
  reference_type TEXT,                         -- e.g. 'order', 'manual'
  reference_id INTEGER,
  notes TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_stock_movements_product_id ON stock_movements(product_id);
CREATE INDEX IF NOT EXISTS idx_stock_movements_created_at ON stock_movements(created_at);

-- 6. Wholesale Orders
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_number TEXT NOT NULL UNIQUE,           -- e.g. SB-2026-0001
  shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'dispatched', 'delivered', 'cancelled')),
  subtotal_paise INTEGER NOT NULL CHECK (subtotal_paise >= 0),
  gst_paise INTEGER NOT NULL DEFAULT 0 CHECK (gst_paise >= 0),
  discount_paise INTEGER NOT NULL DEFAULT 0 CHECK (discount_paise >= 0),
  total_paise INTEGER NOT NULL CHECK (total_paise >= 0),
  customer_notes TEXT,
  admin_notes TEXT,
  placed_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  confirmed_at TEXT,
  dispatched_at TEXT,
  delivered_at TEXT,
  cancelled_at TEXT,
  is_demo INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_orders_shop_id ON orders(shop_id);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders(created_at);

-- 7. Order Line Items (snapshots product details & price at order time)
CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  sku_snapshot TEXT NOT NULL,
  product_name_snapshot TEXT NOT NULL,
  unit_snapshot TEXT NOT NULL,
  hsn_snapshot TEXT,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price_paise INTEGER NOT NULL CHECK (unit_price_paise >= 0),
  gst_percent_snapshot REAL NOT NULL DEFAULT 0,
  line_subtotal_paise INTEGER NOT NULL CHECK (line_subtotal_paise >= 0),
  line_gst_paise INTEGER NOT NULL DEFAULT 0 CHECK (line_gst_paise >= 0),
  line_total_paise INTEGER NOT NULL CHECK (line_total_paise >= 0)
);

CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON order_items(order_id);

-- 8. Payments Ledger (immutable: mistakes are voided with reason, not silently deleted)
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  receipt_number TEXT NOT NULL UNIQUE,         -- e.g. RCP-2026-0001
  shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  order_id INTEGER REFERENCES orders(id) ON DELETE SET NULL,
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  payment_mode TEXT NOT NULL CHECK (payment_mode IN ('cash', 'upi', 'bank_transfer', 'cheque', 'other')),
  reference_number TEXT,
  payment_date TEXT NOT NULL,                  -- YYYY-MM-DD
  notes TEXT,
  is_voided INTEGER NOT NULL DEFAULT 0 CHECK (is_voided IN (0, 1)),
  void_reason TEXT,
  voided_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  voided_at TEXT,
  recorded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  is_demo INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_payments_shop_id ON payments(shop_id);
CREATE INDEX IF NOT EXISTS idx_payments_date ON payments(payment_date);

-- 9. Audit Logs (tracks important admin & security actions)
CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  actor_role TEXT,
  actor_name TEXT,
  action TEXT NOT NULL,                        -- e.g. shop.approved, product.updated, payment.recorded
  entity_type TEXT,                            -- e.g. shop, product, order, payment, auth
  entity_id INTEGER,
  summary TEXT NOT NULL,
  details_json TEXT,
  ip_address TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs(action);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs(entity_type, entity_id);

-- 10. Simple App Settings (e.g. agency contact info, demo flag, sequences)
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 11. Reporting View: Accurate per-shop balance summary
-- Outstanding = Opening Balance + Total Non-Cancelled Orders - Total Non-Voided Payments
CREATE VIEW IF NOT EXISTS v_shop_balances AS
SELECT
  s.id AS shop_id,
  s.shop_code,
  s.shop_name,
  s.status,
  s.opening_balance_paise,
  COALESCE(o.order_count, 0) AS order_count,
  COALESCE(o.total_billed_paise, 0) AS total_billed_paise,
  COALESCE(o.pending_order_paise, 0) AS pending_order_paise,
  COALESCE(o.delivered_order_paise, 0) AS delivered_order_paise,
  COALESCE(p.total_paid_paise, 0) AS total_paid_paise,
  (s.opening_balance_paise + COALESCE(o.total_billed_paise, 0) - COALESCE(p.total_paid_paise, 0)) AS outstanding_paise
FROM shops s
LEFT JOIN (
  SELECT
    shop_id,
    COUNT(CASE WHEN status != 'cancelled' THEN 1 END) AS order_count,
    SUM(CASE WHEN status != 'cancelled' THEN total_paise ELSE 0 END) AS total_billed_paise,
    SUM(CASE WHEN status = 'pending' THEN total_paise ELSE 0 END) AS pending_order_paise,
    SUM(CASE WHEN status = 'delivered' THEN total_paise ELSE 0 END) AS delivered_order_paise
  FROM orders
  GROUP BY shop_id
) o ON o.shop_id = s.id
LEFT JOIN (
  SELECT
    shop_id,
    SUM(CASE WHEN is_voided = 0 THEN amount_paise ELSE 0 END) AS total_paid_paise
  FROM payments
  GROUP BY shop_id
) p ON p.shop_id = s.id;
