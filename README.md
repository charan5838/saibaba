# Saibaba — Astral Adhesives Wholesale Agency (Mahabubabad)

A secure, mobile-friendly wholesale shop management application built for **Saibaba**, an Astral Adhesives wholesale agency in **Mahabubabad**, designed to manage **300–400+ retail shops** with strict per-shop privacy, server-side role-based access control (RBAC), inventory tracking, order workflows, payment ledgers, and filterable reports.

> **Zero External Dependencies:** Runs directly on Node.js (`>= 22.5`, tested on `24.20.0`) using built-in `node:http`, `node:crypto`, and `node:sqlite`. No `npm install` or external CDN is required.

---

## Quick Start

### 1. Requirements
- **Node.js v22.5 or newer** (Node.js v24 recommended). Check with `node -v`.

### 2. Create the First Admin Account (Securely)
Admin accounts **cannot** be registered through the website. Create the first owner/admin account directly from the terminal on the computer hosting the app:

```powershell
cd "c:\Users\HP\Downloads\saibaba automobiles"
node scripts/create-admin.js
```
(Or `npm run setup:admin` if PowerShell script execution is enabled; otherwise `npm.cmd run setup:admin`.)

You will be prompted for:
- Admin / Owner Full Name
- 10-digit Mobile Number (used as login ID)
- Optional Email
- Strong Password (minimum 8 characters, input masked)

### 3. (Optional) Demo Data
For evaluation, a clearly labeled **DEMO dataset** has already been seeded in `data/saibaba.db` (6 Mahabubabad demo shops, 10 Astral Adhesives demo products, 4 sample orders, and 2 sample payments). While demo data is present, the app displays a yellow **`DEMO DATA ACTIVE`** banner and `DEMO` badges.

- **Demo Active Retail Shop:** Mobile `9000011001` / Password `DemoUser@123`
- **Demo Pending Retail Shop:** Mobile `9000011004` / Password `DemoUser@123` *(blocked from catalog & orders)*

To **start fresh without demo data** before going live:
1. Stop the server.
2. Delete `data/saibaba.db` (and any `-wal`/`-shm` files).
3. Run `node scripts/create-admin.js` to create your real admin account.
4. Start the server (`node server.js`).

### 4. Start the Server
```powershell
node server.js
```
Then open: **`http://127.0.0.1:3000`**

To copy `.env.example` to `.env` for custom port/HTTPS settings:
```powershell
Copy-Item .env.example .env
```

### 5. Run Automated Security Tests
```powershell
node --test tests/security.test.js
```

---

## Database Structure (`db/schema.sql`)

All monetary amounts are stored as **integer paise** (`1 INR = 100 paise`) to prevent floating-point rounding bugs. Foreign keys and `CHECK` constraints are enforced by SQLite in WAL mode.

| Table / View | Purpose |
|---|---|
| `users` | Login credentials (`mobile`, optional `email`, salted `scrypt` `password_hash`, `role IN ('admin','shop')`, `is_active`, `last_login_at`). |
| `sessions` | Server-side opaque sessions storing **only the SHA-256 hash** of the session cookie token, plus per-session `csrf_token`, expiry, IP, and user agent. |
| `shops` | Retail shop profiles linked 1:1 to `users` (`shop_code`, `shop_name`, `owner_name`, `mobile`, `email`, `address`, `area`, `city`, `gst_number`, `status IN ('pending','active','inactive','rejected')`, `opening_balance_paise`, `credit_limit_paise`, `admin_notes`, `approved_by`, `approved_at`). |
| `products` | Astral Adhesives catalog (`sku`, `name`, `category`, `brand`, `unit`, `hsn_code`, `mrp_paise`, `wholesale_price_paise`, `gst_percent`, `stock_qty`, `low_stock_threshold`, `is_active`). |
| `stock_movements` | Complete stock ledger (`change_qty`, `balance_after`, `reason`, `reference_type`, `reference_id`, `notes`, `created_by`). |
| `orders` | Wholesale orders (`order_number`, `shop_id`, `status IN ('pending','confirmed','dispatched','delivered','cancelled')`, `subtotal_paise`, `gst_paise`, `discount_paise`, `total_paise`, timestamps for each stage). |
| `order_items` | Immutable line-item snapshots (product name, SKU, unit, HSN, GST %, unit price at order time) so historical invoices stay accurate even when prices change. |
| `payments` | Immutable payment receipts (`receipt_number`, `shop_id`, optional `order_id`, `amount_paise`, `payment_mode`, `reference_number`, `payment_date`, soft-void columns `is_voided`, `void_reason`, `voided_by`, `voided_at`). |
| `audit_logs` | Permanent trail of important admin and account actions (`actor_user_id`, `actor_role`, `actor_name`, `action`, `entity_type`, `entity_id`, `summary`, `details_json`, `ip_address`). |
| `app_settings` | Agency metadata (`agency_phone`, `agency_gst`, `is_demo_seeded`) and sequential code counters (`SHP-0001`, `SB-2026-0001`, `RCP-2026-0001`). |
| `v_shop_balances` *(View)* | Live per-shop calculation: `outstanding_paise = opening_balance_paise + non_cancelled_orders - non_voided_payments`. |

---

## Privacy & Security Safeguards

- **Server-Side RBAC:** Every `/api/admin/*` route enforces `requireAdmin()`. Every `/api/shop/*` route enforces `requireActiveShop()`.
- **Strict Tenant Isolation:** On retail endpoints, `shop_id` is **always taken from the verified server session**, never from query strings, URL parameters, or request bodies. Accessing another shop's order ID returns `404`.
- **No Self-Registered Admins:** Public `POST /api/auth/register` strictly ignores any `role`, `status`, `is_admin`, or balance fields and hardcodes `role = 'shop'` and `status = 'pending'`.
- **Pending Account Lockout:** Pending, inactive, and rejected accounts receive `403` on catalog, ordering, profile, dashboard, and payment endpoints.
- **Password & Session Security:** Unique-salt `scrypt` hashing with `timingSafeEqual` verification, `HttpOnly` + `SameSite=Lax` cookies, SHA-256 hashed session tokens in DB, instant session revocation when a shop is deactivated/rejected or password is reset.
- **CSRF, Rate Limiting, XSS, SQLi & CSV Protection:** Session-bound `X-CSRF-Token` + `Origin` checks on all state-changing calls, login/registration rate limits, strict Content-Security-Policy (`script-src 'self'`), HTML escaping everywhere in UI, 100% parameterized SQL queries, and CSV formula-injection neutralization.
- **Atomic Transactions:** Placing an order, computing prices/GST from DB, deducting stock, cancelling orders to restore stock, and recording payments all run inside SQLite `BEGIN IMMEDIATE ... COMMIT` transactions.

---

## Production Hosting & External Services

This app runs locally with **zero external services**. To make it accessible to 300–400 Mahabubabad retail shops over the internet on their mobile phones:

1. **Hosting:** Deploy on a small VPS (e.g. DigitalOcean, AWS Lightsail, Hostinger VPS, Hetzner) or Node hosting platform with persistent disk storage (so `data/saibaba.db` persists across restarts).
2. **Domain & HTTPS:** Point a domain (e.g. `orders.saibabaagency.in`) through **Caddy** or **Nginx + Let's Encrypt** (or Cloudflare Tunnel) so all traffic uses HTTPS.
3. **Production `.env`:**
   ```ini
   PORT=3000
   HOST=127.0.0.1
   COOKIE_SECURE=true
   TRUST_PROXY=true
   ALLOWED_ORIGIN=https://orders.saibabaagency.in
   ```
4. **Daily Database Backups:** Schedule a daily backup copy of `data/saibaba.db` (using `sqlite3 data/saibaba.db ".backup backup.db"` or copying while stopped / via Node's backup) to Google Drive, S3, or another machine.
5. **Optional Future Enhancements:**
   - **SMS / WhatsApp OTP & Order Alerts:** Integrate MSG91, Twilio, or WhatsApp Business API when ready.
   - **Cloud Database:** If scaling beyond a single server, port `db/schema.sql` to **PostgreSQL / Supabase** with Row-Level Security (RLS) policies mirroring the existing server-side `shop_id` checks.

---

## Project Structure

```
server.js                 # HTTP server, router, static files, security headers
db/schema.sql             # Complete SQLite schema & v_shop_balances view
src/
  config.js               # Environment & app config
  db.js                   # SQLite connection, WAL mode, transaction & sequence helpers
  security.js             # scrypt hashing, validators, rate limiter
  auth.js                 # Session cookies, CSRF, requireAdmin / requireActiveShop
  audit.js                # Audit log writer
  utils.js                # JSON/body helpers, integer paise math, CSV builder
  routes/
    auth.js               # Register, login, logout, me, change-password
    shop.js               # Strict tenant-scoped retail shop API
    admin.js              # Full admin CRUD, stock, orders, payments, reports, audit
scripts/
  create-admin.js         # Secure interactive CLI for creating the first admin
  seed-demo.js            # Clearly labeled DEMO data seeder
public/
  index.html, styles.css, favicon.svg, icons.js, app.js
  views/landing.js, auth.js, admin.js, shop.js
tests/
  security.test.js        # Automated RBAC, isolation, balance & security tests
```
