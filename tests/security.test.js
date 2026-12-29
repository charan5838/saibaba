'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Configure isolated temporary SQLite database BEFORE requiring server
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'saibaba-test-'));
process.env.DB_PATH = path.join(tmpDir, 'test.db');
process.env.COOKIE_SECURE = 'false';

const { createServer } = require('../server');
const { getDb, closeDb } = require('../src/db');
const { hashPassword, verifyPassword } = require('../src/security');

let server;
let baseUrl;

async function req(urlPath, { method = 'GET', body, cookie, csrf } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers['Cookie'] = cookie;
  if (csrf) headers['X-CSRF-Token'] = csrf;
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const setCookie = res.headers.get('set-cookie');
  let json = null;
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) json = await res.json();
  else json = await res.text();
  return {
    status: res.status,
    json,
    cookie: setCookie ? setCookie.split(';')[0] : cookie,
    headers: res.headers,
  };
}

async function login(identifier, password) {
  const res = await req('/api/auth/login', { method: 'POST', body: { identifier, password } });
  assert.equal(res.status, 200, `Login failed for ${identifier}: ${JSON.stringify(res.json)}`);
  return { cookie: res.cookie, csrf: res.json.user.csrf_token, user: res.json.user };
}

describe('Saibaba Wholesale App — Security & Business Logic Suite', () => {
  let adminSession;
  let shopASession;
  let shopBSession;
  let shopAId;
  let shopBId;
  let productId;
  let orderAId;
  let paymentAId;

  before(async () => {
    server = createServer();
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;

    // Create test admin directly in DB (simulating CLI script)
    const db = getDb();
    db.prepare(`
      INSERT INTO users (mobile, email, password_hash, role, display_name, is_active)
      VALUES ('9999999999', 'owner@saibaba.test', ?, 'admin', 'Test Owner', 1)
    `).run(hashPassword('AdminPass@2026'));

    adminSession = await login('9999999999', 'AdminPass@2026');
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    closeDb();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('serves security headers and landing HTML', async () => {
    const res = await req('/');
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    assert.ok(res.headers.get('content-security-policy').includes("script-src 'self'"));
    assert.ok(res.json.includes('Saibaba'));
  });

  it('hashes passwords with unique salts using scrypt and rejects weak passwords', () => {
    const h1 = hashPassword('StrongPass@1');
    const h2 = hashPassword('StrongPass@1');
    assert.notEqual(h1, h2);
    assert.equal(verifyPassword('StrongPass@1', h1), true);
    assert.equal(verifyPassword('WrongPass@1', h1), false);
    assert.throws(() => hashPassword('short'));
  });

  it('prevents privilege escalation on registration and forces pending status', async () => {
    const reg = await req('/api/auth/register', {
      method: 'POST',
      body: {
        shop_name: 'Shop Alpha Hardware',
        owner_name: 'Alpha Owner',
        mobile: '9876543211',
        address: '10 Main Road',
        area: 'Station Road',
        email: 'alpha@test.com',
        gst_number: '36ABCDE1234F1Z5',
        password: 'ShopAPass@123',
        confirm_password: 'ShopAPass@123',
        // Attacker injection attempts:
        role: 'admin',
        status: 'active',
        is_admin: true,
        opening_balance: -999999,
      },
    });
    assert.equal(reg.status, 201);
    assert.equal(reg.json.shop.status, 'pending');

    const db = getDb();
    const row = db.prepare(`SELECT u.role, s.id, s.status, s.opening_balance_paise FROM users u JOIN shops s ON s.user_id = u.id WHERE u.mobile = '9876543211'`).get();
    assert.equal(row.role, 'shop');
    assert.equal(row.status, 'pending');
    assert.equal(row.opening_balance_paise, 0);
    shopAId = row.id;

    // Register Shop B too
    const regB = await req('/api/auth/register', {
      method: 'POST',
      body: {
        shop_name: 'Shop Beta Paints',
        owner_name: 'Beta Owner',
        mobile: '9876543212',
        address: '20 Nehru Nagar',
        area: 'Nehru Nagar',
        password: 'ShopBPass@123',
        confirm_password: 'ShopBPass@123',
      },
    });
    assert.equal(regB.status, 201);
    shopBId = db.prepare(`SELECT id FROM shops WHERE mobile = '9876543212'`).get().id;
  });

  it('blocks pending shops from viewing products, orders, payments, or profile', async () => {
    const pendingSession = await login('9876543211', 'ShopAPass@123');
    for (const ep of ['/api/shop/dashboard', '/api/shop/products', '/api/shop/orders', '/api/shop/payments', '/api/shop/profile']) {
      const res = await req(ep, { cookie: pendingSession.cookie });
      assert.equal(res.status, 403, `Expected 403 for pending shop on ${ep}`);
      assert.equal(res.json.code, 'ACCOUNT_PENDING');
    }
    const orderTry = await req('/api/shop/orders', {
      method: 'POST',
      cookie: pendingSession.cookie,
      csrf: pendingSession.csrf,
      body: { items: [{ product_id: 1, quantity: 1 }] },
    });
    assert.equal(orderTry.status, 403);
  });

  it('rejects state-changing requests missing CSRF token', async () => {
    const noCsrf = await req('/api/admin/products', {
      method: 'POST',
      cookie: adminSession.cookie,
      body: { sku: 'X1', name: 'Test', category: 'Cat', unit: '1kg', wholesale_price: '100' },
    });
    assert.equal(noCsrf.status, 403);
    assert.equal(noCsrf.json.code, 'CSRF_INVALID');
  });

  it('admin approves shops, adds product, and retail users still cannot access admin APIs', async () => {
    const a1 = await req(`/api/admin/shops/${shopAId}/status`, {
      method: 'PATCH', cookie: adminSession.cookie, csrf: adminSession.csrf, body: { status: 'active' },
    });
    assert.equal(a1.status, 200);

    const a2 = await req(`/api/admin/shops/${shopBId}/status`, {
      method: 'PATCH', cookie: adminSession.cookie, csrf: adminSession.csrf, body: { status: 'active' },
    });
    assert.equal(a2.status, 200);

    const prod = await req('/api/admin/products', {
      method: 'POST',
      cookie: adminSession.cookie,
      csrf: adminSession.csrf,
      body: {
        sku: 'AST-TEST-1',
        name: 'Bondtite Test Epoxy',
        category: 'Epoxy',
        unit: '1 kg Set',
        wholesale_price: '1000',
        mrp: '1300',
        gst_percent: 18,
        stock_qty: 10,
      },
    });
    assert.equal(prod.status, 201);
    productId = prod.json.product.id;

    shopASession = await login('9876543211', 'ShopAPass@123');
    shopBSession = await login('9876543212', 'ShopBPass@123');

    // Shop A must be blocked from ALL admin routes
    for (const ep of ['/api/admin/dashboard', '/api/admin/shops', '/api/admin/orders', '/api/admin/payments', '/api/admin/reports', '/api/admin/audit-logs']) {
      const r = await req(ep, { cookie: shopASession.cookie });
      assert.equal(r.status, 403, `Expected 403 for shop on ${ep}`);
    }
  });

  it('computes order totals server-side, deducts stock, and prevents overselling', async () => {
    // Attempt to spoof unit_price=1 and shop_id=shopBId
    const placed = await req('/api/shop/orders', {
      method: 'POST',
      cookie: shopASession.cookie,
      csrf: shopASession.csrf,
      body: {
        shop_id: shopBId,
        items: [{ product_id: productId, quantity: 3, unit_price: 1 }],
        customer_notes: 'Deliver tomorrow',
      },
    });
    assert.equal(placed.status, 201);
    // 3 * ₹1000 = ₹3000 + 18% GST (₹540) = ₹3540 => 354000 paise
    assert.equal(placed.json.order.total_paise, 354000);
    orderAId = placed.json.order.id;

    // Stock should now be 7; ordering 8 must fail
    const over = await req('/api/shop/orders', {
      method: 'POST',
      cookie: shopBSession.cookie,
      csrf: shopBSession.csrf,
      body: { items: [{ product_id: productId, quantity: 8 }] },
    });
    assert.equal(over.status, 400);
    assert.equal(over.json.code, 'INSUFFICIENT_STOCK');
  });

  it('enforces strict tenant isolation between Shop A and Shop B', async () => {
    // Shop B cannot read Shop A's order by guessing ID
    const spy = await req(`/api/shop/orders/${orderAId}`, { cookie: shopBSession.cookie });
    assert.equal(spy.status, 404);

    // Shop B's order list must NOT include Shop A's order even if passing ?shop_id=shopAId
    const listB = await req(`/api/shop/orders?shop_id=${shopAId}`, { cookie: shopBSession.cookie });
    assert.equal(listB.status, 200);
    assert.equal(listB.json.orders.length, 0);

    // Shop B's dashboard shows zero balance despite passing ?shop_id=shopAId
    const dashB = await req(`/api/shop/dashboard?shop_id=${shopAId}`, { cookie: shopBSession.cookie });
    assert.equal(dashB.status, 200);
    assert.equal(dashB.json.summary.outstanding_paise, 0);
  });

  it('tracks payments, outstanding balances, payment voiding, and cancel stock restore', async () => {
    // Record ₹1540 payment for Shop A -> remaining ₹2000 (200000 paise)
    const pay = await req('/api/admin/payments', {
      method: 'POST',
      cookie: adminSession.cookie,
      csrf: adminSession.csrf,
      body: { shop_id: shopAId, order_id: orderAId, amount: '1540', payment_mode: 'upi', reference_number: 'UTR123' },
    });
    assert.equal(pay.status, 201);
    assert.equal(pay.json.payment.outstandingPaise, 200000);
    paymentAId = pay.json.payment.paymentId;

    // Shop A sees own ₹2000 balance
    const payListA = await req('/api/shop/payments', { cookie: shopASession.cookie });
    assert.equal(payListA.json.balance.outstanding_paise, 200000);

    // Void payment -> balance returns to ₹3540
    const voided = await req(`/api/admin/payments/${paymentAId}/void`, {
      method: 'POST',
      cookie: adminSession.cookie,
      csrf: adminSession.csrf,
      body: { reason: 'Test reversal' },
    });
    assert.equal(voided.status, 200);
    const payListA2 = await req('/api/shop/payments', { cookie: shopASession.cookie });
    assert.equal(payListA2.json.balance.outstanding_paise, 354000);

    // Cancel order -> stock restored back to 10 & balance becomes 0
    const cancel = await req(`/api/admin/orders/${orderAId}/status`, {
      method: 'PATCH',
      cookie: adminSession.cookie,
      csrf: adminSession.csrf,
      body: { status: 'cancelled' },
    });
    assert.equal(cancel.status, 200);
    const db = getDb();
    assert.equal(db.prepare('SELECT stock_qty FROM products WHERE id = ?').get(productId).stock_qty, 10);
    assert.equal(db.prepare('SELECT outstanding_paise FROM v_shop_balances WHERE shop_id = ?').get(shopAId).outstanding_paise, 0);
  });

  it('immediately revokes active sessions when admin deactivates a shop', async () => {
    const deact = await req(`/api/admin/shops/${shopASession.user.shop.id}/status`, {
      method: 'PATCH',
      cookie: adminSession.cookie,
      csrf: adminSession.csrf,
      body: { status: 'inactive' },
    });
    assert.equal(deact.status, 200);

    const afterDeact = await req('/api/shop/dashboard', { cookie: shopASession.cookie });
    assert.equal(afterDeact.status, 401);
  });

  it('logs important actions in audit_logs', async () => {
    const audit = await req('/api/admin/audit-logs', { cookie: adminSession.cookie });
    assert.equal(audit.status, 200);
    const actions = new Set(audit.json.logs.map((l) => l.action));
    assert.ok(actions.has('shop.registered'));
    assert.ok(actions.has('shop.approved'));
    assert.ok(actions.has('product.created'));
    assert.ok(actions.has('order.placed'));
    assert.ok(actions.has('payment.recorded'));
    assert.ok(actions.has('payment.voided'));
    assert.ok(actions.has('shop.deactivated'));
  });

  it('returns filtered reports and exports CSV safely', async () => {
    const repAll = await req('/api/admin/reports', { cookie: adminSession.cookie });
    assert.equal(repAll.status, 200);
    assert.equal(repAll.json.shops.length, 2);

    const repOne = await req(`/api/admin/reports?shop_id=${shopAId}&from=2020-01-01&to=2030-12-31`, { cookie: adminSession.cookie });
    assert.equal(repOne.status, 200);
    assert.equal(repOne.json.shops.length, 1);
    assert.equal(repOne.json.selected_shop.id, shopAId);

    const csvRes = await req(`/api/admin/reports/export?shop_id=${shopAId}&from=2020-01-01&to=2030-12-31`, { cookie: adminSession.cookie });
    assert.equal(csvRes.status, 200);
    assert.ok(csvRes.headers.get('content-type').includes('text/csv'));
    assert.ok(csvRes.json.includes('Shop Alpha Hardware'));

    // Retail shop cannot access reports or CSV export
    const forbidden = await req('/api/admin/reports/export', { cookie: shopBSession.cookie });
    assert.equal(forbidden.status, 403);
  });

  it('prevents CSV formula injection and sanitizes inputs', () => {
    const { escapeCsvCell } = require('../src/utils');
    assert.equal(escapeCsvCell('=SUM(A1:A5)'), "'=SUM(A1:A5)");
    assert.equal(escapeCsvCell('+1+2'), "'+1+2");
    assert.equal(escapeCsvCell('@cmd'), "'@cmd");
    assert.equal(escapeCsvCell('Normal Shop'), 'Normal Shop');
  });
});
