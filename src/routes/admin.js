'use strict';

const config = require('../config');
const { getDb, withTransaction, nextReceiptNumber, getSetting, setSetting } = require('../db');
const { requireAdmin, destroyAllUserSessions } = require('../auth');
const {
  hashPassword,
  validateMobile,
  validateEmail,
  validateGst,
  validateText,
  validateMultilineText,
} = require('../security');
const { logAudit } = require('../audit');
const {
  AppError,
  sendJson,
  readJsonBody,
  toIntId,
  parseRupeesToPaise,
  paiseToRupees,
  parsePagination,
  todayIsoDate,
  isValidIsoDate,
  buildCsv,
  getClientIp,
} = require('../utils');

const VALID_SHOP_STATUSES = ['pending', 'active', 'inactive', 'rejected'];
const VALID_ORDER_STATUSES = ['pending', 'confirmed', 'dispatched', 'delivered', 'cancelled'];
const VALID_PAYMENT_MODES = ['cash', 'upi', 'bank_transfer', 'cheque', 'other'];

function validateImageUrl(raw) {
  const val = typeof raw === 'string' ? raw.trim() : '';
  if (!val) return null;
  if (val.length > 300) {
    throw new AppError(400, 'Image URL must be 300 characters or fewer.', 'VALIDATION_ERROR');
  }
  if (val.startsWith('/images/') && !val.includes('..')) {
    return val;
  }
  if (/^https:\/\//i.test(val)) {
    return val;
  }
  throw new AppError(400, 'Image URL must be a local /images/... path or an https:// URL.', 'VALIDATION_ERROR');
}

// ---------------- DASHBOARD ----------------
async function handleDashboard(req, res) {
  await requireAdmin(req);
  const db = getDb();

  const shopCounts = await db.get(`
    SELECT
      COUNT(*)::int AS total,
      SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END)::int AS pending,
      SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END)::int AS active,
      SUM(CASE WHEN status = 'inactive' THEN 1 ELSE 0 END)::int AS inactive,
      SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END)::int AS rejected
    FROM shops
  `);

  const financials = await db.get(`
    SELECT
      COALESCE(SUM(total_billed_paise), 0) AS total_billed_paise,
      COALESCE(SUM(total_paid_paise), 0) AS total_paid_paise,
      COALESCE(SUM(CASE WHEN outstanding_paise > 0 THEN outstanding_paise ELSE 0 END), 0) AS total_outstanding_paise
    FROM v_shop_balances
  `);

  const orderCounts = await db.get(`
    SELECT
      COUNT(*)::int AS total,
      SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END)::int AS pending,
      SUM(CASE WHEN status = 'confirmed' THEN 1 ELSE 0 END)::int AS confirmed,
      SUM(CASE WHEN status = 'dispatched' THEN 1 ELSE 0 END)::int AS dispatched,
      SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END)::int AS delivered,
      SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END)::int AS cancelled
    FROM orders
  `);

  const productCounts = await db.get(`
    SELECT
      COUNT(*)::int AS total,
      SUM(CASE WHEN is_active = TRUE THEN 1 ELSE 0 END)::int AS active,
      SUM(CASE WHEN is_active = TRUE AND stock_qty <= low_stock_threshold THEN 1 ELSE 0 END)::int AS low_stock,
      SUM(CASE WHEN is_active = TRUE AND stock_qty = 0 THEN 1 ELSE 0 END)::int AS out_of_stock
    FROM products
  `);

  const pendingShops = await db.all(`
    SELECT id, shop_code, shop_name, owner_name, mobile, area, gst_number, created_at
    FROM shops
    WHERE status = 'pending'
    ORDER BY created_at ASC
    LIMIT 8
  `);

  const recentOrders = await db.all(`
    SELECT
      o.id, o.order_number, o.status, o.total_paise, o.created_at, o.is_demo,
      s.shop_name, s.shop_code, s.area
    FROM orders o
    JOIN shops s ON s.id = o.shop_id
    ORDER BY o.created_at DESC
    LIMIT 8
  `);

  const topOutstanding = await db.all(`
    SELECT
      b.shop_id, b.shop_code, b.shop_name, s.area, s.mobile, b.outstanding_paise, b.status
    FROM v_shop_balances b
    JOIN shops s ON s.id = b.shop_id
    WHERE b.outstanding_paise > 0
    ORDER BY b.outstanding_paise DESC
    LIMIT 8
  `);

  const lowStockProducts = await db.all(`
    SELECT id, sku, name, unit, stock_qty, low_stock_threshold
    FROM products
    WHERE is_active = TRUE AND stock_qty <= low_stock_threshold
    ORDER BY stock_qty ASC, name ASC
    LIMIT 8
  `);

  const today = todayIsoDate();
  const todayStats = await db.get(
    `SELECT
       COALESCE((SELECT COUNT(*)::int FROM orders WHERE (created_at AT TIME ZONE 'Asia/Kolkata')::date = $1::date AND status != 'cancelled'), 0) AS orders_today,
       COALESCE((SELECT SUM(total_paise) FROM orders WHERE (created_at AT TIME ZONE 'Asia/Kolkata')::date = $1::date AND status != 'cancelled'), 0) AS sales_today_paise,
       COALESCE((SELECT SUM(amount_paise) FROM payments WHERE payment_date = $1::date AND is_voided = FALSE), 0) AS collected_today_paise`,
    [today]
  );

  sendJson(res, 200, {
    shops: {
      total: shopCounts.total || 0,
      pending: shopCounts.pending || 0,
      active: shopCounts.active || 0,
      inactive: shopCounts.inactive || 0,
      rejected: shopCounts.rejected || 0,
    },
    orders: {
      total: orderCounts.total || 0,
      pending: orderCounts.pending || 0,
      confirmed: orderCounts.confirmed || 0,
      dispatched: orderCounts.dispatched || 0,
      delivered: orderCounts.delivered || 0,
      cancelled: orderCounts.cancelled || 0,
    },
    products: {
      total: productCounts.total || 0,
      active: productCounts.active || 0,
      low_stock: productCounts.low_stock || 0,
      out_of_stock: productCounts.out_of_stock || 0,
    },
    financials,
    today: todayStats,
    pending_shops: pendingShops,
    recent_orders: recentOrders,
    top_outstanding: topOutstanding,
    low_stock_products: lowStockProducts,
    demo_mode: (await getSetting('is_demo_seeded', '0', db)) === '1',
  });
}

// ---------------- SHOPS ----------------
async function handleListShops(req, res, _params, urlObj) {
  await requireAdmin(req);
  const db = getDb();
  const { page, limit, offset } = parsePagination(urlObj, 30, 200);
  const search = (urlObj.searchParams.get('q') || '').trim();
  const status = (urlObj.searchParams.get('status') || '').trim();
  const area = (urlObj.searchParams.get('area') || '').trim();
  const sort = (urlObj.searchParams.get('sort') || 'recent').trim();

  const where = ['1=1'];
  const params = [];
  const addParam = (v) => {
    params.push(v);
    return `$${params.length}`;
  };

  if (search) {
    const p = addParam(`%${search}%`);
    where.push(`(s.shop_name ILIKE ${p} OR s.owner_name ILIKE ${p} OR s.mobile ILIKE ${p} OR s.shop_code ILIKE ${p} OR s.area ILIKE ${p} OR COALESCE(s.gst_number, '') ILIKE ${p})`);
  }
  if (status && VALID_SHOP_STATUSES.includes(status)) {
    where.push(`s.status = ${addParam(status)}`);
  }
  if (area && area !== 'all') {
    where.push(`s.area = ${addParam(area)}`);
  }

  let orderBy = 's.created_at DESC';
  if (sort === 'name') orderBy = 'LOWER(s.shop_name) ASC';
  else if (sort === 'outstanding_desc') orderBy = 'b.outstanding_paise DESC, LOWER(s.shop_name) ASC';
  else if (sort === 'pending_first') orderBy = "CASE WHEN s.status = 'pending' THEN 0 ELSE 1 END, s.created_at DESC";

  const totalRow = await db.get(`SELECT COUNT(*)::int AS cnt FROM shops s WHERE ${where.join(' AND ')}`, params);

  const listParams = [...params, limit, offset];
  const shops = await db.all(
    `SELECT
       s.id, s.shop_code, s.shop_name, s.owner_name, s.mobile, s.email,
       s.address, s.area, s.city, s.gst_number, s.status,
       s.opening_balance_paise, s.credit_limit_paise, s.is_demo,
       s.created_at, s.approved_at,
       b.order_count, b.total_billed_paise, b.total_paid_paise, b.outstanding_paise
     FROM shops s
     JOIN v_shop_balances b ON b.shop_id = s.id
     WHERE ${where.join(' AND ')}
     ORDER BY ${orderBy}
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    listParams
  );

  const areas = (await db.all(`SELECT DISTINCT area FROM shops WHERE area != '' ORDER BY area ASC`)).map((r) => r.area);

  sendJson(res, 200, {
    shops,
    areas,
    pagination: { page, limit, total: totalRow.cnt, pages: Math.max(1, Math.ceil(totalRow.cnt / limit)) },
  });
}

async function handleGetShopDetail(req, res, params) {
  await requireAdmin(req);
  const shopId = toIntId(params.id, 'shop');
  const db = getDb();

  const shop = await db.get(
    `SELECT
       s.*, u.last_login_at, u.is_active AS user_active,
       b.order_count, b.total_billed_paise, b.pending_order_paise,
       b.delivered_order_paise, b.total_paid_paise, b.outstanding_paise
     FROM shops s
     JOIN users u ON u.id = s.user_id
     JOIN v_shop_balances b ON b.shop_id = s.id
     WHERE s.id = $1`,
    [shopId]
  );

  if (!shop) throw new AppError(404, 'Shop not found.', 'NOT_FOUND');

  const orders = await db.all(
    `SELECT id, order_number, status, subtotal_paise, gst_paise, discount_paise, total_paise, created_at, is_demo,
       (SELECT COUNT(*)::int FROM order_items oi WHERE oi.order_id = orders.id) AS item_count
     FROM orders
     WHERE shop_id = $1
     ORDER BY created_at DESC
     LIMIT 50`,
    [shopId]
  );

  const payments = await db.all(
    `SELECT p.*, o.order_number
     FROM payments p
     LEFT JOIN orders o ON o.id = p.order_id
     WHERE p.shop_id = $1
     ORDER BY p.payment_date DESC, p.created_at DESC
     LIMIT 50`,
    [shopId]
  );

  sendJson(res, 200, { shop, orders, payments });
}

async function handleUpdateShop(req, res, params) {
  const auth = await requireAdmin(req, { checkCsrf: true });
  const shopId = toIntId(params.id, 'shop');
  const body = await readJsonBody(req, config.MAX_JSON_BYTES);
  const db = getDb();

  const existing = await db.get('SELECT * FROM shops WHERE id = $1', [shopId]);
  if (!existing) throw new AppError(404, 'Shop not found.', 'NOT_FOUND');

  const shopName = validateText(body.shop_name, 'Shop name', { min: 2, max: 120 });
  const ownerName = validateText(body.owner_name, 'Owner / contact person name', { min: 2, max: 100 });
  const mobile = validateMobile(body.mobile, 'Mobile number');
  const email = validateEmail(body.email, { required: false });
  const address = validateMultilineText(body.address, 'Shop address', { required: true, max: 300 });
  const area = validateText(body.area, 'Area / locality', { min: 2, max: 80 });
  const gstNumber = validateGst(body.gst_number);
  const openingBalancePaise = parseRupeesToPaise(body.opening_balance, { allowNegative: true, allowZero: true, label: 'Opening balance' });
  const creditLimitPaise = parseRupeesToPaise(body.credit_limit, { allowNegative: false, allowZero: true, label: 'Credit limit' });
  const adminNotes = validateMultilineText(body.admin_notes, 'Admin notes', { required: false, max: 600 });

  const dupMobile = await db.get('SELECT id FROM users WHERE mobile = $1 AND id != $2', [mobile, existing.user_id]);
  if (dupMobile) throw new AppError(409, 'Another account already uses this mobile number.', 'DUPLICATE_MOBILE');
  if (email) {
    const dupEmail = await db.get('SELECT id FROM users WHERE email = $1 AND id != $2', [email, existing.user_id]);
    if (dupEmail) throw new AppError(409, 'Another account already uses this email address.', 'DUPLICATE_EMAIL');
  }

  await withTransaction(async (tx) => {
    await tx.run(
      `UPDATE shops
       SET shop_name = $1, owner_name = $2, mobile = $3, email = $4, address = $5, area = $6,
           gst_number = $7, opening_balance_paise = $8, credit_limit_paise = $9, admin_notes = $10,
           updated_at = NOW()
       WHERE id = $11`,
      [shopName, ownerName, mobile, email, address, area, gstNumber, openingBalancePaise, creditLimitPaise, adminNotes, shopId]
    );

    await tx.run(
      `UPDATE users
       SET mobile = $1, email = $2, display_name = $3, updated_at = NOW()
       WHERE id = $4`,
      [mobile, email, ownerName, existing.user_id]
    );

    await logAudit({
      actorUserId: auth.userId,
      actorRole: 'admin',
      actorName: auth.displayName,
      action: 'shop.updated',
      entityType: 'shop',
      entityId: shopId,
      summary: `Updated shop profile: ${shopName} (${existing.shop_code})`,
      details: { shop_name: shopName, mobile, area, opening_balance_paise: openingBalancePaise, credit_limit_paise: creditLimitPaise },
      ipAddress: getClientIp(req, config.TRUST_PROXY),
    }, tx);
  });

  sendJson(res, 200, { message: `Shop "${shopName}" updated successfully.` });
}

async function handleUpdateShopStatus(req, res, params) {
  const auth = await requireAdmin(req, { checkCsrf: true });
  const shopId = toIntId(params.id, 'shop');
  const body = await readJsonBody(req, config.MAX_JSON_BYTES);
  const newStatus = String(body.status || '').trim();
  if (!VALID_SHOP_STATUSES.includes(newStatus)) {
    throw new AppError(400, 'Invalid shop status.', 'VALIDATION_ERROR');
  }

  const db = getDb();
  const existing = await db.get('SELECT * FROM shops WHERE id = $1', [shopId]);
  if (!existing) throw new AppError(404, 'Shop not found.', 'NOT_FOUND');

  await withTransaction(async (tx) => {
    const isApproving = newStatus === 'active' && !existing.approved_at;
    await tx.run(
      `UPDATE shops
       SET status = $1,
           approved_by = CASE WHEN $2::boolean THEN $3 ELSE approved_by END,
           approved_at = CASE WHEN $2::boolean THEN NOW() ELSE approved_at END,
           updated_at = NOW()
       WHERE id = $4`,
      [newStatus, isApproving, auth.userId, shopId]
    );

    if (newStatus === 'inactive' || newStatus === 'rejected') {
      await destroyAllUserSessions(existing.user_id, tx);
    }

    const actionMap = {
      active: existing.status === 'pending' ? 'shop.approved' : 'shop.activated',
      inactive: 'shop.deactivated',
      rejected: 'shop.rejected',
      pending: 'shop.set_pending',
    };

    await logAudit({
      actorUserId: auth.userId,
      actorRole: 'admin',
      actorName: auth.displayName,
      action: actionMap[newStatus] || 'shop.status_changed',
      entityType: 'shop',
      entityId: shopId,
      summary: `Changed shop ${existing.shop_name} (${existing.shop_code}) from ${existing.status} to ${newStatus}`,
      details: { previous_status: existing.status, new_status: newStatus },
      ipAddress: getClientIp(req, config.TRUST_PROXY),
    }, tx);
  });

  const label = { active: 'active', inactive: 'inactive', rejected: 'rejected', pending: 'pending approval' }[newStatus];
  sendJson(res, 200, { message: `${existing.shop_name} is now ${label}.` });
}

async function handleResetShopPassword(req, res, params) {
  const auth = await requireAdmin(req, { checkCsrf: true });
  const shopId = toIntId(params.id, 'shop');
  const body = await readJsonBody(req, config.MAX_JSON_BYTES);
  const newHash = hashPassword(body.new_password);

  const db = getDb();
  const shop = await db.get('SELECT id, user_id, shop_name, shop_code FROM shops WHERE id = $1', [shopId]);
  if (!shop) throw new AppError(404, 'Shop not found.', 'NOT_FOUND');

  await withTransaction(async (tx) => {
    await tx.run('UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2', [newHash, shop.user_id]);
    await destroyAllUserSessions(shop.user_id, tx);

    await logAudit({
      actorUserId: auth.userId,
      actorRole: 'admin',
      actorName: auth.displayName,
      action: 'shop.password_reset',
      entityType: 'shop',
      entityId: shopId,
      summary: `Admin reset password for ${shop.shop_name} (${shop.shop_code})`,
      ipAddress: getClientIp(req, config.TRUST_PROXY),
    }, tx);
  });

  sendJson(res, 200, { message: `Password reset for ${shop.shop_name}. Existing sessions were signed out.` });
}

async function handleDeleteShop(req, res, params) {
  const auth = await requireAdmin(req, { checkCsrf: true });
  const shopId = toIntId(params.id, 'shop');
  const db = getDb();

  const shop = await db.get(
    `SELECT s.*, b.order_count, b.total_billed_paise, b.outstanding_paise
     FROM shops s
     JOIN v_shop_balances b ON b.shop_id = s.id
     WHERE s.id = $1`,
    [shopId]
  );
  if (!shop) throw new AppError(404, 'Shop not found.', 'NOT_FOUND');

  await withTransaction(async (tx) => {
    await tx.run('DELETE FROM users WHERE id = $1', [shop.user_id]);

    await logAudit({
      actorUserId: auth.userId,
      actorRole: 'admin',
      actorName: auth.displayName,
      action: 'shop.deleted',
      entityType: 'shop',
      entityId: shopId,
      summary: `Removed shop account: ${shop.shop_name} (${shop.shop_code})`,
      details: {
        shop_code: shop.shop_code,
        shop_name: shop.shop_name,
        mobile: shop.mobile,
        had_orders: shop.order_count,
        outstanding_paise: shop.outstanding_paise,
      },
      ipAddress: getClientIp(req, config.TRUST_PROXY),
    }, tx);
  });

  sendJson(res, 200, { message: `Shop "${shop.shop_name}" has been removed.` });
}

// ---------------- PRODUCTS & STOCK ----------------
async function handleListProducts(req, res, _params, urlObj) {
  await requireAdmin(req);
  const db = getDb();
  const search = (urlObj.searchParams.get('q') || '').trim();
  const category = (urlObj.searchParams.get('category') || '').trim();
  const stockFilter = (urlObj.searchParams.get('stock') || '').trim();

  const where = ['1=1'];
  const params = [];
  const addParam = (v) => {
    params.push(v);
    return `$${params.length}`;
  };

  if (search) {
    const p = addParam(`%${search}%`);
    where.push(`(name ILIKE ${p} OR sku ILIKE ${p} OR category ILIKE ${p} OR brand ILIKE ${p} OR unit ILIKE ${p} OR COALESCE(description, '') ILIKE ${p})`);
  }
  if (category && category !== 'all') {
    where.push(`category = ${addParam(category)}`);
  }
  if (stockFilter === 'low') {
    where.push('stock_qty <= low_stock_threshold');
  } else if (stockFilter === 'out') {
    where.push('stock_qty = 0');
  }

  const products = await db.all(
    `SELECT * FROM products
     WHERE ${where.join(' AND ')}
     ORDER BY is_active DESC, category ASC, name ASC`,
    params
  );

  const categories = (await db.all('SELECT DISTINCT category FROM products ORDER BY category ASC')).map((r) => r.category);

  sendJson(res, 200, { products, categories });
}

async function handleCreateProduct(req, res) {
  const auth = await requireAdmin(req, { checkCsrf: true });
  const body = await readJsonBody(req, config.MAX_JSON_BYTES);

  const sku = validateText(body.sku, 'SKU code', { min: 2, max: 40 }).toUpperCase();
  const name = validateText(body.name, 'Product name', { min: 2, max: 140 });
  const category = validateText(body.category, 'Category', { min: 2, max: 60 });
  const brand = validateText(body.brand || 'Astral Adhesives', 'Brand', { min: 2, max: 60 });
  const unit = validateText(body.unit, 'Pack size / unit', { min: 1, max: 60 });
  const description = validateMultilineText(body.description, 'Description', { required: false, max: 400 });
  const hsnCode = validateText(body.hsn_code, 'HSN code', { required: false, max: 20 });
  const imageUrl = validateImageUrl(body.image_url);
  const mrpPaise = parseRupeesToPaise(body.mrp, { allowNegative: false, allowZero: true, label: 'MRP' });
  const wholesalePricePaise = parseRupeesToPaise(body.wholesale_price, { allowNegative: false, allowZero: false, label: 'Wholesale price' });
  const gstPercent = Number(body.gst_percent === undefined || body.gst_percent === '' ? 18 : body.gst_percent);
  if (!Number.isFinite(gstPercent) || gstPercent < 0 || gstPercent > 28) {
    throw new AppError(400, 'GST % must be between 0 and 28.', 'VALIDATION_ERROR');
  }
  const stockQty = Number.parseInt(body.stock_qty ?? '0', 10);
  if (!Number.isInteger(stockQty) || stockQty < 0 || stockQty > 1_000_000) {
    throw new AppError(400, 'Opening stock must be a whole number (0 or more).', 'VALIDATION_ERROR');
  }
  const lowStockThreshold = Number.parseInt(body.low_stock_threshold ?? '10', 10);
  if (!Number.isInteger(lowStockThreshold) || lowStockThreshold < 0) {
    throw new AppError(400, 'Low stock alert level must be 0 or more.', 'VALIDATION_ERROR');
  }
  const isActive = !(body.is_active === false || body.is_active === 0);

  const db = getDb();
  const existing = await db.get('SELECT id FROM products WHERE sku = $1', [sku]);
  if (existing) throw new AppError(409, `A product with SKU "${sku}" already exists.`, 'DUPLICATE_SKU');

  const product = await withTransaction(async (tx) => {
    const inserted = await tx.get(
      `INSERT INTO products (
        sku, name, category, brand, unit, description, hsn_code, image_url,
        mrp_paise, wholesale_price_paise, gst_percent, stock_qty, low_stock_threshold, is_active, is_demo
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, FALSE)
      RETURNING *`,
      [sku, name, category, brand, unit, description, hsnCode, imageUrl, mrpPaise, wholesalePricePaise, gstPercent, stockQty, lowStockThreshold, isActive]
    );

    if (stockQty > 0) {
      await tx.run(
        `INSERT INTO stock_movements (product_id, change_qty, balance_after, reason, reference_type, notes, created_by)
         VALUES ($1, $2, $3, 'initial', 'manual', 'Opening stock on product creation', $4)`,
        [inserted.id, stockQty, stockQty, auth.userId]
      );
    }

    await logAudit({
      actorUserId: auth.userId,
      actorRole: 'admin',
      actorName: auth.displayName,
      action: 'product.created',
      entityType: 'product',
      entityId: inserted.id,
      summary: `Added product: ${name} (${sku}) at ₹${paiseToRupees(wholesalePricePaise)} / ${unit}`,
      details: { sku, wholesale_price_paise: wholesalePricePaise, stock_qty: stockQty },
      ipAddress: getClientIp(req, config.TRUST_PROXY),
    }, tx);

    return inserted;
  });

  sendJson(res, 201, { message: `Product "${name}" added successfully.`, product });
}

async function handleUpdateProduct(req, res, params) {
  const auth = await requireAdmin(req, { checkCsrf: true });
  const productId = toIntId(params.id, 'product');
  const body = await readJsonBody(req, config.MAX_JSON_BYTES);

  const db = getDb();
  const existing = await db.get('SELECT * FROM products WHERE id = $1', [productId]);
  if (!existing) throw new AppError(404, 'Product not found.', 'NOT_FOUND');

  const sku = validateText(body.sku, 'SKU code', { min: 2, max: 40 }).toUpperCase();
  const name = validateText(body.name, 'Product name', { min: 2, max: 140 });
  const category = validateText(body.category, 'Category', { min: 2, max: 60 });
  const brand = validateText(body.brand || 'Astral Adhesives', 'Brand', { min: 2, max: 60 });
  const unit = validateText(body.unit, 'Pack size / unit', { min: 1, max: 60 });
  const description = validateMultilineText(body.description, 'Description', { required: false, max: 400 });
  const hsnCode = validateText(body.hsn_code, 'HSN code', { required: false, max: 20 });
  const imageUrl = body.image_url !== undefined ? validateImageUrl(body.image_url) : existing.image_url;
  const mrpPaise = parseRupeesToPaise(body.mrp, { allowNegative: false, allowZero: true, label: 'MRP' });
  const wholesalePricePaise = parseRupeesToPaise(body.wholesale_price, { allowNegative: false, allowZero: false, label: 'Wholesale price' });
  const gstPercent = Number(body.gst_percent === undefined || body.gst_percent === '' ? existing.gst_percent : body.gst_percent);
  if (!Number.isFinite(gstPercent) || gstPercent < 0 || gstPercent > 28) {
    throw new AppError(400, 'GST % must be between 0 and 28.', 'VALIDATION_ERROR');
  }
  const lowStockThreshold = Number.parseInt(body.low_stock_threshold ?? String(existing.low_stock_threshold), 10);
  if (!Number.isInteger(lowStockThreshold) || lowStockThreshold < 0) {
    throw new AppError(400, 'Low stock alert level must be 0 or more.', 'VALIDATION_ERROR');
  }
  const isActive = !(body.is_active === false || body.is_active === 0);

  const dup = await db.get('SELECT id FROM products WHERE sku = $1 AND id != $2', [sku, productId]);
  if (dup) throw new AppError(409, `Another product already uses SKU "${sku}".`, 'DUPLICATE_SKU');

  await withTransaction(async (tx) => {
    await tx.run(
      `UPDATE products
       SET sku = $1, name = $2, category = $3, brand = $4, unit = $5, description = $6, hsn_code = $7, image_url = $8,
           mrp_paise = $9, wholesale_price_paise = $10, gst_percent = $11, low_stock_threshold = $12,
           is_active = $13, updated_at = NOW()
       WHERE id = $14`,
      [sku, name, category, brand, unit, description, hsnCode, imageUrl, mrpPaise, wholesalePricePaise, gstPercent, lowStockThreshold, isActive, productId]
    );

    await logAudit({
      actorUserId: auth.userId,
      actorRole: 'admin',
      actorName: auth.displayName,
      action: 'product.updated',
      entityType: 'product',
      entityId: productId,
      summary: `Updated product: ${name} (${sku}) — ₹${paiseToRupees(wholesalePricePaise)}`,
      details: {
        old_price_paise: existing.wholesale_price_paise,
        new_price_paise: wholesalePricePaise,
        is_active: isActive,
      },
      ipAddress: getClientIp(req, config.TRUST_PROXY),
    }, tx);
  });

  sendJson(res, 200, { message: `Product "${name}" updated successfully.` });
}

async function handleAdjustStock(req, res, params) {
  const auth = await requireAdmin(req, { checkCsrf: true });
  const productId = toIntId(params.id, 'product');
  const body = await readJsonBody(req, config.MAX_JSON_BYTES);

  const changeQty = Number.parseInt(body.change_qty, 10);
  if (!Number.isInteger(changeQty) || changeQty === 0 || Math.abs(changeQty) > 500_000) {
    throw new AppError(400, 'Enter a non-zero whole number to add or remove stock.', 'VALIDATION_ERROR');
  }
  const reason = ['restock', 'adjustment', 'return'].includes(body.reason) ? body.reason : (changeQty > 0 ? 'restock' : 'adjustment');
  const notes = validateMultilineText(body.notes, 'Notes', { required: false, max: 300 });

  const result = await withTransaction(async (tx) => {
    const product = await tx.get('SELECT id, name, sku, stock_qty FROM products WHERE id = $1 FOR UPDATE', [productId]);
    if (!product) throw new AppError(404, 'Product not found.', 'NOT_FOUND');

    const newStock = product.stock_qty + changeQty;
    if (newStock < 0) {
      throw new AppError(400, `Cannot reduce stock below 0. Current stock is ${product.stock_qty}.`, 'INVALID_STOCK');
    }

    await tx.run('UPDATE products SET stock_qty = $1, updated_at = NOW() WHERE id = $2', [newStock, productId]);

    await tx.run(
      `INSERT INTO stock_movements (product_id, change_qty, balance_after, reason, reference_type, notes, created_by)
       VALUES ($1, $2, $3, $4, 'manual', $5, $6)`,
      [productId, changeQty, newStock, reason, notes, auth.userId]
    );

    await logAudit({
      actorUserId: auth.userId,
      actorRole: 'admin',
      actorName: auth.displayName,
      action: 'stock.adjusted',
      entityType: 'product',
      entityId: productId,
      summary: `Stock adjusted for ${product.name} (${product.sku}): ${changeQty > 0 ? '+' : ''}${changeQty} → ${newStock}`,
      details: { previous_qty: product.stock_qty, change_qty: changeQty, new_qty: newStock, reason, notes },
      ipAddress: getClientIp(req, config.TRUST_PROXY),
    }, tx);

    return { productName: product.name, newStock };
  });

  sendJson(res, 200, {
    message: `Stock updated for ${result.productName}. New balance: ${result.newStock}.`,
    stock_qty: result.newStock,
  });
}

async function handleStockMovements(req, res, params) {
  await requireAdmin(req);
  const productId = toIntId(params.id, 'product');
  const db = getDb();

  const product = await db.get('SELECT id, sku, name, unit, stock_qty FROM products WHERE id = $1', [productId]);
  if (!product) throw new AppError(404, 'Product not found.', 'NOT_FOUND');

  const movements = await db.all(
    `SELECT m.*, u.display_name AS actor_name
     FROM stock_movements m
     LEFT JOIN users u ON u.id = m.created_by
     WHERE m.product_id = $1
     ORDER BY m.created_at DESC
     LIMIT 60`,
    [productId]
  );

  sendJson(res, 200, { product, movements });
}

// ---------------- ORDERS ----------------
async function handleListOrders(req, res, _params, urlObj) {
  await requireAdmin(req);
  const db = getDb();
  const { page, limit, offset } = parsePagination(urlObj, 30, 200);
  const search = (urlObj.searchParams.get('q') || '').trim();
  const status = (urlObj.searchParams.get('status') || '').trim();
  const shopIdRaw = urlObj.searchParams.get('shop_id');
  const fromDate = (urlObj.searchParams.get('from') || '').trim();
  const toDate = (urlObj.searchParams.get('to') || '').trim();

  const where = ['1=1'];
  const params = [];
  const addParam = (v) => {
    params.push(v);
    return `$${params.length}`;
  };

  if (search) {
    const p = addParam(`%${search}%`);
    where.push(`(o.order_number ILIKE ${p} OR s.shop_name ILIKE ${p} OR s.shop_code ILIKE ${p} OR s.mobile ILIKE ${p})`);
  }
  if (status && VALID_ORDER_STATUSES.includes(status)) {
    where.push(`o.status = ${addParam(status)}`);
  }
  if (shopIdRaw && shopIdRaw !== 'all') {
    where.push(`o.shop_id = ${addParam(toIntId(shopIdRaw, 'shop'))}`);
  }
  if (fromDate && isValidIsoDate(fromDate)) {
    where.push(`(o.created_at AT TIME ZONE 'Asia/Kolkata')::date >= ${addParam(fromDate)}::date`);
  }
  if (toDate && isValidIsoDate(toDate)) {
    where.push(`(o.created_at AT TIME ZONE 'Asia/Kolkata')::date <= ${addParam(toDate)}::date`);
  }

  const totalRow = await db.get(
    `SELECT COUNT(*)::int AS cnt FROM orders o JOIN shops s ON s.id = o.shop_id WHERE ${where.join(' AND ')}`,
    params
  );

  const listParams = [...params, limit, offset];
  const orders = await db.all(
    `SELECT
       o.id, o.order_number, o.shop_id, o.status, o.subtotal_paise, o.gst_paise,
       o.discount_paise, o.total_paise, o.created_at, o.is_demo,
       s.shop_code, s.shop_name, s.owner_name, s.area, s.mobile,
       (SELECT COUNT(*)::int FROM order_items oi WHERE oi.order_id = o.id) AS item_count
     FROM orders o
     JOIN shops s ON s.id = o.shop_id
     WHERE ${where.join(' AND ')}
     ORDER BY o.created_at DESC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    listParams
  );

  sendJson(res, 200, {
    orders,
    pagination: { page, limit, total: totalRow.cnt, pages: Math.max(1, Math.ceil(totalRow.cnt / limit)) },
  });
}

async function handleGetOrderDetail(req, res, params) {
  await requireAdmin(req);
  const orderId = toIntId(params.id, 'order');
  const db = getDb();

  const order = await db.get(
    `SELECT
       o.*,
       s.shop_code, s.shop_name, s.owner_name, s.mobile, s.email, s.address, s.area, s.city, s.gst_number
     FROM orders o
     JOIN shops s ON s.id = o.shop_id
     WHERE o.id = $1`,
    [orderId]
  );
  if (!order) throw new AppError(404, 'Order not found.', 'NOT_FOUND');

  const items = await db.all('SELECT * FROM order_items WHERE order_id = $1 ORDER BY id ASC', [orderId]);
  const payments = await db.all('SELECT * FROM payments WHERE order_id = $1 ORDER BY payment_date DESC', [orderId]);

  const agency = {
    agency_name: await getSetting('agency_name', config.AGENCY_NAME, db),
    agency_subtitle: await getSetting('agency_subtitle', config.AGENCY_SUBTITLE, db),
    agency_location: await getSetting('agency_location', config.AGENCY_LOCATION, db),
    agency_phone: await getSetting('agency_phone', '', db),
    agency_gst: await getSetting('agency_gst', '', db),
  };

  sendJson(res, 200, { order, items, payments, agency });
}

async function handleUpdateOrderStatus(req, res, params) {
  const auth = await requireAdmin(req, { checkCsrf: true });
  const orderId = toIntId(params.id, 'order');
  const body = await readJsonBody(req, config.MAX_JSON_BYTES);

  const newStatus = String(body.status || '').trim();
  if (!VALID_ORDER_STATUSES.includes(newStatus)) {
    throw new AppError(400, 'Invalid order status.', 'VALIDATION_ERROR');
  }
  const adminNotes = body.admin_notes !== undefined
    ? validateMultilineText(body.admin_notes, 'Admin notes', { required: false, max: 500 })
    : undefined;

  const result = await withTransaction(async (tx) => {
    const order = await tx.get(
      `SELECT o.*, s.shop_name, s.shop_code
       FROM orders o JOIN shops s ON s.id = o.shop_id
       WHERE o.id = $1
       FOR UPDATE`,
      [orderId]
    );
    if (!order) throw new AppError(404, 'Order not found.', 'NOT_FOUND');

    const prevStatus = order.status;
    let discountPaise = order.discount_paise;
    let totalPaise = order.total_paise;

    if (body.discount !== undefined && body.discount !== null && body.discount !== '') {
      discountPaise = parseRupeesToPaise(body.discount, { allowNegative: false, allowZero: true, label: 'Discount' });
      const gross = order.subtotal_paise + order.gst_paise;
      if (discountPaise > gross) {
        throw new AppError(400, 'Discount cannot exceed the order total.', 'VALIDATION_ERROR');
      }
      totalPaise = gross - discountPaise;
    }

    if (prevStatus !== 'cancelled' && newStatus === 'cancelled') {
      const items = await tx.all('SELECT product_id, quantity, product_name_snapshot FROM order_items WHERE order_id = $1', [orderId]);
      for (const item of items) {
        if (!item.product_id) continue;
        const prod = await tx.get(
          'UPDATE products SET stock_qty = stock_qty + $1 WHERE id = $2 RETURNING stock_qty',
          [item.quantity, item.product_id]
        );
        if (prod) {
          await tx.run(
            `INSERT INTO stock_movements (product_id, change_qty, balance_after, reason, reference_type, reference_id, notes, created_by)
             VALUES ($1, $2, $3, 'cancel_restore', 'order', $4, $5, $6)`,
            [item.product_id, item.quantity, prod.stock_qty, orderId, `Restored from cancelled order ${order.order_number}`, auth.userId]
          );
        }
      }
    } else if (prevStatus === 'cancelled' && newStatus !== 'cancelled') {
      const items = await tx.all('SELECT product_id, quantity, product_name_snapshot FROM order_items WHERE order_id = $1', [orderId]);
      for (const item of items) {
        if (!item.product_id) continue;
        const prod = await tx.get('SELECT stock_qty, name FROM products WHERE id = $1 FOR UPDATE', [item.product_id]);
        if (!prod || prod.stock_qty < item.quantity) {
          throw new AppError(400, `Insufficient stock to re-open order for ${item.product_name_snapshot}.`, 'INSUFFICIENT_STOCK');
        }
        await tx.run('UPDATE products SET stock_qty = stock_qty - $1 WHERE id = $2', [item.quantity, item.product_id]);
        await tx.run(
          `INSERT INTO stock_movements (product_id, change_qty, balance_after, reason, reference_type, reference_id, notes, created_by)
           VALUES ($1, $2, $3, 'order_out', 'order', $4, $5, $6)`,
          [item.product_id, -item.quantity, prod.stock_qty - item.quantity, orderId, `Re-deducted for re-opened order ${order.order_number}`, auth.userId]
        );
      }
    }

    const nowTs = new Date().toISOString();
    await tx.run(
      `UPDATE orders
       SET status = $1,
           discount_paise = $2,
           total_paise = $3,
           admin_notes = COALESCE($4, admin_notes),
           confirmed_at = CASE WHEN $1 = 'confirmed' AND confirmed_at IS NULL THEN $5::timestamptz ELSE confirmed_at END,
           dispatched_at = CASE WHEN $1 = 'dispatched' AND dispatched_at IS NULL THEN $5::timestamptz ELSE dispatched_at END,
           delivered_at = CASE WHEN $1 = 'delivered' AND delivered_at IS NULL THEN $5::timestamptz ELSE delivered_at END,
           cancelled_at = CASE WHEN $1 = 'cancelled' THEN $5::timestamptz ELSE NULL END,
           updated_at = $5::timestamptz
       WHERE id = $6`,
      [newStatus, discountPaise, totalPaise, adminNotes === undefined ? null : adminNotes, nowTs, orderId]
    );

    await logAudit({
      actorUserId: auth.userId,
      actorRole: 'admin',
      actorName: auth.displayName,
      action: 'order.status_updated',
      entityType: 'order',
      entityId: orderId,
      summary: `Order ${order.order_number} (${order.shop_name}): ${prevStatus} → ${newStatus}`,
      details: { previous_status: prevStatus, new_status: newStatus, discount_paise: discountPaise, total_paise: totalPaise },
      ipAddress: getClientIp(req, config.TRUST_PROXY),
    }, tx);

    return { orderNumber: order.order_number, newStatus };
  });

  sendJson(res, 200, { message: `Order ${result.orderNumber} marked as ${result.newStatus}.` });
}

// ---------------- PAYMENTS ----------------
async function handleListPayments(req, res, _params, urlObj) {
  await requireAdmin(req);
  const db = getDb();
  const { page, limit, offset } = parsePagination(urlObj, 30, 200);
  const shopIdRaw = urlObj.searchParams.get('shop_id');
  const mode = (urlObj.searchParams.get('mode') || '').trim();
  const fromDate = (urlObj.searchParams.get('from') || '').trim();
  const toDate = (urlObj.searchParams.get('to') || '').trim();
  const search = (urlObj.searchParams.get('q') || '').trim();

  const where = ['1=1'];
  const params = [];
  const addParam = (v) => {
    params.push(v);
    return `$${params.length}`;
  };

  if (shopIdRaw && shopIdRaw !== 'all') {
    where.push(`p.shop_id = ${addParam(toIntId(shopIdRaw, 'shop'))}`);
  }
  if (mode && VALID_PAYMENT_MODES.includes(mode)) {
    where.push(`p.payment_mode = ${addParam(mode)}`);
  }
  if (fromDate && isValidIsoDate(fromDate)) {
    where.push(`p.payment_date >= ${addParam(fromDate)}::date`);
  }
  if (toDate && isValidIsoDate(toDate)) {
    where.push(`p.payment_date <= ${addParam(toDate)}::date`);
  }
  if (search) {
    const p = addParam(`%${search}%`);
    where.push(`(p.receipt_number ILIKE ${p} OR s.shop_name ILIKE ${p} OR s.shop_code ILIKE ${p} OR COALESCE(p.reference_number, '') ILIKE ${p})`);
  }

  const totalRow = await db.get(
    `SELECT COUNT(*)::int AS cnt FROM payments p JOIN shops s ON s.id = p.shop_id WHERE ${where.join(' AND ')}`,
    params
  );

  const sumRow = await db.get(
    `SELECT COALESCE(SUM(CASE WHEN p.is_voided = FALSE THEN p.amount_paise ELSE 0 END), 0) AS total_amount_paise
     FROM payments p JOIN shops s ON s.id = p.shop_id WHERE ${where.join(' AND ')}`,
    params
  );

  const listParams = [...params, limit, offset];
  const payments = await db.all(
    `SELECT
       p.*, s.shop_code, s.shop_name, s.area, o.order_number,
       u.display_name AS recorded_by_name
     FROM payments p
     JOIN shops s ON s.id = p.shop_id
     LEFT JOIN orders o ON o.id = p.order_id
     LEFT JOIN users u ON u.id = p.recorded_by
     WHERE ${where.join(' AND ')}
     ORDER BY p.payment_date DESC, p.created_at DESC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    listParams
  );

  sendJson(res, 200, {
    payments,
    total_amount_paise: sumRow.total_amount_paise,
    pagination: { page, limit, total: totalRow.cnt, pages: Math.max(1, Math.ceil(totalRow.cnt / limit)) },
  });
}

async function handleCreatePayment(req, res) {
  const auth = await requireAdmin(req, { checkCsrf: true });
  const body = await readJsonBody(req, config.MAX_JSON_BYTES);

  const shopId = toIntId(body.shop_id, 'shop');
  const orderId = body.order_id ? toIntId(body.order_id, 'order') : null;
  const amountPaise = parseRupeesToPaise(body.amount, { allowNegative: false, allowZero: false, label: 'Payment amount' });
  const paymentMode = VALID_PAYMENT_MODES.includes(body.payment_mode) ? body.payment_mode : null;
  if (!paymentMode) {
    throw new AppError(400, 'Please select a valid payment mode.', 'VALIDATION_ERROR');
  }
  const paymentDate = body.payment_date ? String(body.payment_date).trim() : todayIsoDate();
  if (!isValidIsoDate(paymentDate)) {
    throw new AppError(400, 'Please select a valid payment date.', 'VALIDATION_ERROR');
  }
  const referenceNumber = validateText(body.reference_number, 'Reference number', { required: false, max: 80 });
  const notes = validateMultilineText(body.notes, 'Notes', { required: false, max: 300 });

  const created = await withTransaction(async (tx) => {
    const shop = await tx.get('SELECT id, shop_name, shop_code FROM shops WHERE id = $1', [shopId]);
    if (!shop) throw new AppError(404, 'Selected shop not found.', 'NOT_FOUND');

    if (orderId) {
      const ord = await tx.get('SELECT id FROM orders WHERE id = $1 AND shop_id = $2', [orderId, shopId]);
      if (!ord) throw new AppError(400, 'Selected order does not belong to this shop.', 'VALIDATION_ERROR');
    }

    const receiptNumber = await nextReceiptNumber(tx);
    const inserted = await tx.get(
      `INSERT INTO payments (
        receipt_number, shop_id, order_id, amount_paise, payment_mode, reference_number, payment_date, notes, recorded_by, is_demo
      ) VALUES ($1, $2, $3, $4, $5, $6, $7::date, $8, $9, FALSE)
      RETURNING id`,
      [receiptNumber, shopId, orderId, amountPaise, paymentMode, referenceNumber, paymentDate, notes, auth.userId]
    );

    const bal = await tx.get('SELECT outstanding_paise FROM v_shop_balances WHERE shop_id = $1', [shopId]);

    await logAudit({
      actorUserId: auth.userId,
      actorRole: 'admin',
      actorName: auth.displayName,
      action: 'payment.recorded',
      entityType: 'payment',
      entityId: inserted.id,
      summary: `Payment ${receiptNumber}: ₹${paiseToRupees(amountPaise)} received from ${shop.shop_name} via ${paymentMode}`,
      details: { receipt_number: receiptNumber, shop_code: shop.shop_code, amount_paise: amountPaise, payment_mode: paymentMode, payment_date: paymentDate },
      ipAddress: getClientIp(req, config.TRUST_PROXY),
    }, tx);

    return { paymentId: inserted.id, receiptNumber, outstandingPaise: bal?.outstanding_paise ?? 0, shopName: shop.shop_name };
  });

  sendJson(res, 201, {
    message: `Payment ${created.receiptNumber} recorded for ${created.shopName}.`,
    payment: created,
  });
}

async function handleVoidPayment(req, res, params) {
  const auth = await requireAdmin(req, { checkCsrf: true });
  const paymentId = toIntId(params.id, 'payment');
  const body = await readJsonBody(req, config.MAX_JSON_BYTES);
  const reason = validateText(body.reason, 'Reason for voiding payment', { min: 3, max: 250 });

  await withTransaction(async (tx) => {
    const payment = await tx.get(
      `SELECT p.*, s.shop_name FROM payments p JOIN shops s ON s.id = p.shop_id WHERE p.id = $1 FOR UPDATE`,
      [paymentId]
    );
    if (!payment) throw new AppError(404, 'Payment record not found.', 'NOT_FOUND');
    if (payment.is_voided) throw new AppError(400, 'This payment is already voided.', 'ALREADY_VOIDED');

    await tx.run(
      `UPDATE payments
       SET is_voided = TRUE, void_reason = $1, voided_by = $2, voided_at = NOW()
       WHERE id = $3`,
      [reason, auth.userId, paymentId]
    );

    await logAudit({
      actorUserId: auth.userId,
      actorRole: 'admin',
      actorName: auth.displayName,
      action: 'payment.voided',
      entityType: 'payment',
      entityId: paymentId,
      summary: `Voided payment ${payment.receipt_number} (${payment.shop_name}, ₹${paiseToRupees(payment.amount_paise)}): ${reason}`,
      details: { reason, amount_paise: payment.amount_paise },
      ipAddress: getClientIp(req, config.TRUST_PROXY),
    }, tx);
  });

  sendJson(res, 200, { message: 'Payment marked as voided and excluded from balance.' });
}

// ---------------- REPORTS ----------------
async function queryReportData(db, urlObj) {
  const shopIdRaw = urlObj.searchParams.get('shop_id');
  const fromDate = (urlObj.searchParams.get('from') || '').trim();
  const toDate = (urlObj.searchParams.get('to') || '').trim();

  const orderWhere = ["o.status != 'cancelled'"];
  const orderParams = [];
  const addOrd = (v) => {
    orderParams.push(v);
    return `$${orderParams.length}`;
  };

  const payWhere = ['p.is_voided = FALSE'];
  const payParams = [];
  const addPay = (v) => {
    payParams.push(v);
    return `$${payParams.length}`;
  };

  let selectedShop = null;

  if (shopIdRaw && shopIdRaw !== 'all') {
    const shopId = toIntId(shopIdRaw, 'shop');
    orderWhere.push(`o.shop_id = ${addOrd(shopId)}`);
    payWhere.push(`p.shop_id = ${addPay(shopId)}`);
    selectedShop = await db.get(
      `SELECT s.id, s.shop_code, s.shop_name, s.owner_name, s.area, s.mobile, b.opening_balance_paise, b.outstanding_paise
       FROM shops s JOIN v_shop_balances b ON b.shop_id = s.id
       WHERE s.id = $1`,
      [shopId]
    );
    if (!selectedShop) throw new AppError(404, 'Selected shop not found.', 'NOT_FOUND');
  }
  if (fromDate && isValidIsoDate(fromDate)) {
    orderWhere.push(`(o.created_at AT TIME ZONE 'Asia/Kolkata')::date >= ${addOrd(fromDate)}::date`);
    payWhere.push(`p.payment_date >= ${addPay(fromDate)}::date`);
  }
  if (toDate && isValidIsoDate(toDate)) {
    orderWhere.push(`(o.created_at AT TIME ZONE 'Asia/Kolkata')::date <= ${addOrd(toDate)}::date`);
    payWhere.push(`p.payment_date <= ${addPay(toDate)}::date`);
  }

  const ordSum = await db.get(
    `SELECT COUNT(*)::int AS cnt, COALESCE(SUM(o.total_paise), 0) AS total_paise
     FROM orders o WHERE ${orderWhere.join(' AND ')}`,
    orderParams
  );
  const paySum = await db.get(
    `SELECT COALESCE(SUM(p.amount_paise), 0) AS total_paise
     FROM payments p WHERE ${payWhere.join(' AND ')}`,
    payParams
  );

  const totals = {
    orders_count: ordSum.cnt || 0,
    total_sales_paise: ordSum.total_paise || 0,
    total_collected_paise: paySum.total_paise || 0,
    period_net_paise: (ordSum.total_paise || 0) - (paySum.total_paise || 0),
    current_outstanding_paise: 0,
  };

  if (selectedShop) {
    totals.current_outstanding_paise = selectedShop.outstanding_paise;
  } else {
    const outRow = await db.get(
      `SELECT COALESCE(SUM(CASE WHEN outstanding_paise > 0 THEN outstanding_paise ELSE 0 END), 0) AS total
       FROM v_shop_balances`
    );
    totals.current_outstanding_paise = outRow.total || 0;
  }

  // Combined query using unified parameter indexing
  const shopParams = [];
  const addS = (v) => {
    shopParams.push(v);
    return `$${shopParams.length}`;
  };
  const sOrdWhere = ["o.status != 'cancelled'"];
  const sPayWhere = ['p.is_voided = FALSE'];
  if (selectedShop) {
    const sp = addS(selectedShop.id);
    sOrdWhere.push(`o.shop_id = ${sp}`);
    sPayWhere.push(`p.shop_id = ${sp}`);
  }
  if (fromDate && isValidIsoDate(fromDate)) {
    const fp = addS(fromDate);
    sOrdWhere.push(`(o.created_at AT TIME ZONE 'Asia/Kolkata')::date >= ${fp}::date`);
    sPayWhere.push(`p.payment_date >= ${fp}::date`);
  }
  if (toDate && isValidIsoDate(toDate)) {
    const tp = addS(toDate);
    sOrdWhere.push(`(o.created_at AT TIME ZONE 'Asia/Kolkata')::date <= ${tp}::date`);
    sPayWhere.push(`p.payment_date <= ${tp}::date`);
  }
  const shopSubWhere = selectedShop ? `WHERE s.id = $1` : '';

  const shopRows = await db.all(
    `SELECT
       s.id AS shop_id,
       s.shop_code,
       s.shop_name,
       s.area,
       s.status,
       b.opening_balance_paise,
       COALESCE(ord.order_count, 0)::int AS period_orders,
       COALESCE(ord.sales_paise, 0) AS period_sales_paise,
       COALESCE(pay.paid_paise, 0) AS period_paid_paise,
       b.outstanding_paise
     FROM shops s
     JOIN v_shop_balances b ON b.shop_id = s.id
     LEFT JOIN (
       SELECT o.shop_id, COUNT(*)::int AS order_count, SUM(o.total_paise) AS sales_paise
       FROM orders o
       WHERE ${sOrdWhere.join(' AND ')}
       GROUP BY o.shop_id
     ) ord ON ord.shop_id = s.id
     LEFT JOIN (
       SELECT p.shop_id, SUM(p.amount_paise) AS paid_paise
       FROM payments p
       WHERE ${sPayWhere.join(' AND ')}
       GROUP BY p.shop_id
     ) pay ON pay.shop_id = s.id
     ${shopSubWhere}
     ORDER BY b.outstanding_paise DESC, LOWER(s.shop_name) ASC`,
    shopParams
  );

  const paymentModes = await db.all(
    `SELECT p.payment_mode, COUNT(*)::int AS count, SUM(p.amount_paise) AS amount_paise
     FROM payments p
     WHERE ${payWhere.join(' AND ')}
     GROUP BY p.payment_mode
     ORDER BY amount_paise DESC`,
    payParams
  );

  const topProducts = await db.all(
    `SELECT
       oi.sku_snapshot AS sku,
       oi.product_name_snapshot AS name,
       oi.unit_snapshot AS unit,
       SUM(oi.quantity)::int AS qty_sold,
       SUM(oi.line_total_paise) AS total_paise
     FROM order_items oi
     JOIN orders o ON o.id = oi.order_id
     WHERE ${orderWhere.join(' AND ')}
     GROUP BY oi.sku_snapshot, oi.product_name_snapshot, oi.unit_snapshot
     ORDER BY total_paise DESC
     LIMIT 15`,
    orderParams
  );

  return {
    filters: { shop_id: selectedShop ? selectedShop.id : 'all', from: fromDate || null, to: toDate || null },
    selected_shop: selectedShop,
    totals,
    shops: shopRows,
    payment_modes: paymentModes,
    top_products: topProducts,
  };
}

async function handleReports(req, res, _params, urlObj) {
  await requireAdmin(req);
  const db = getDb();
  const data = await queryReportData(db, urlObj);
  sendJson(res, 200, data);
}

async function handleReportsCsv(req, res, _params, urlObj) {
  await requireAdmin(req);
  const db = getDb();
  const data = await queryReportData(db, urlObj);
  const headers = [
    'Shop Code', 'Shop Name', 'Area', 'Status',
    'Opening Balance (INR)', 'Period Orders', 'Period Sales (INR)', 'Period Payments (INR)', 'Current Outstanding (INR)',
  ];
  const rows = data.shops.map((s) => [
    s.shop_code,
    s.shop_name,
    s.area,
    s.status,
    paiseToRupees(s.opening_balance_paise).toFixed(2),
    s.period_orders,
    paiseToRupees(s.period_sales_paise).toFixed(2),
    paiseToRupees(s.period_paid_paise).toFixed(2),
    paiseToRupees(s.outstanding_paise).toFixed(2),
  ]);
  const csv = buildCsv(headers, rows);
  const filename = `saibaba-report-${todayIsoDate()}.csv`;
  res.writeHead(200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${filename}"`,
    'Cache-Control': 'no-store',
  });
  res.end(csv);
}

// ---------------- SHOP PICKER ----------------
async function handleShopOptions(req, res) {
  await requireAdmin(req);
  const db = getDb();
  const shops = await db.all(
    `SELECT s.id, s.shop_code, s.shop_name, s.area, s.status, b.outstanding_paise
     FROM shops s JOIN v_shop_balances b ON b.shop_id = s.id
     ORDER BY LOWER(s.shop_name) ASC`
  );
  sendJson(res, 200, { shops });
}

// ---------------- AUDIT LOGS ----------------
async function handleAuditLogs(req, res, _params, urlObj) {
  await requireAdmin(req);
  const db = getDb();
  const { page, limit, offset } = parsePagination(urlObj, 40, 200);
  const search = (urlObj.searchParams.get('q') || '').trim();

  const where = ['1=1'];
  const params = [];
  if (search) {
    params.push(`%${search}%`);
    const p = `$${params.length}`;
    where.push(`(summary ILIKE ${p} OR action ILIKE ${p} OR COALESCE(actor_name, '') ILIKE ${p})`);
  }

  const totalRow = await db.get(`SELECT COUNT(*)::int AS cnt FROM audit_logs WHERE ${where.join(' AND ')}`, params);
  const listParams = [...params, limit, offset];
  const logs = await db.all(
    `SELECT id, actor_role, actor_name, action, entity_type, entity_id, summary, ip_address, created_at
     FROM audit_logs
     WHERE ${where.join(' AND ')}
     ORDER BY created_at DESC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    listParams
  );

  sendJson(res, 200, {
    logs,
    pagination: { page, limit, total: totalRow.cnt, pages: Math.max(1, Math.ceil(totalRow.cnt / limit)) },
  });
}

// ---------------- AGENCY SETTINGS ----------------
async function handleGetSettings(req, res) {
  await requireAdmin(req);
  const db = getDb();
  sendJson(res, 200, {
    settings: {
      agency_name: await getSetting('agency_name', config.AGENCY_NAME, db),
      agency_subtitle: await getSetting('agency_subtitle', config.AGENCY_SUBTITLE, db),
      agency_location: await getSetting('agency_location', config.AGENCY_LOCATION, db),
      agency_phone: await getSetting('agency_phone', '', db),
      agency_gst: await getSetting('agency_gst', '', db),
    },
  });
}

async function handleUpdateSettings(req, res) {
  const auth = await requireAdmin(req, { checkCsrf: true });
  const body = await readJsonBody(req, config.MAX_JSON_BYTES);
  const phone = body.agency_phone ? validateMobile(body.agency_phone, 'Agency phone') : '';
  const gst = validateGst(body.agency_gst) || '';

  const db = getDb();
  await setSetting('agency_phone', phone, db);
  await setSetting('agency_gst', gst, db);

  await logAudit({
    actorUserId: auth.userId,
    actorRole: 'admin',
    actorName: auth.displayName,
    action: 'settings.updated',
    entityType: 'settings',
    summary: 'Updated agency contact phone / GST settings',
    ipAddress: getClientIp(req, config.TRUST_PROXY),
  }, db);

  sendJson(res, 200, { message: 'Agency settings saved.' });
}

function registerAdminRoutes(router) {
  router.add('GET', '/api/admin/dashboard', handleDashboard);
  router.add('GET', '/api/admin/shops/options', handleShopOptions);
  router.add('GET', '/api/admin/shops', handleListShops);
  router.add('GET', '/api/admin/shops/:id', handleGetShopDetail);
  router.add('PUT', '/api/admin/shops/:id', handleUpdateShop);
  router.add('PATCH', '/api/admin/shops/:id/status', handleUpdateShopStatus);
  router.add('POST', '/api/admin/shops/:id/reset-password', handleResetShopPassword);
  router.add('DELETE', '/api/admin/shops/:id', handleDeleteShop);

  router.add('GET', '/api/admin/products', handleListProducts);
  router.add('POST', '/api/admin/products', handleCreateProduct);
  router.add('PUT', '/api/admin/products/:id', handleUpdateProduct);
  router.add('POST', '/api/admin/products/:id/stock', handleAdjustStock);
  router.add('GET', '/api/admin/products/:id/movements', handleStockMovements);

  router.add('GET', '/api/admin/orders', handleListOrders);
  router.add('GET', '/api/admin/orders/:id', handleGetOrderDetail);
  router.add('PATCH', '/api/admin/orders/:id/status', handleUpdateOrderStatus);

  router.add('GET', '/api/admin/payments', handleListPayments);
  router.add('POST', '/api/admin/payments', handleCreatePayment);
  router.add('POST', '/api/admin/payments/:id/void', handleVoidPayment);

  router.add('GET', '/api/admin/reports', handleReports);
  router.add('GET', '/api/admin/reports/export', handleReportsCsv);
  router.add('GET', '/api/admin/audit-logs', handleAuditLogs);
  router.add('GET', '/api/admin/settings', handleGetSettings);
  router.add('PUT', '/api/admin/settings', handleUpdateSettings);
}

module.exports = { registerAdminRoutes };
