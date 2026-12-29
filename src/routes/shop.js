'use strict';

const config = require('../config');
const { getDb, withTransaction, nextOrderNumber, getSetting } = require('../db');
const { requireActiveShop } = require('../auth');
const { validateText, validateMultilineText, validateEmail, validateGst } = require('../security');
const { logAudit } = require('../audit');
const {
  AppError,
  sendJson,
  readJsonBody,
  toIntId,
  parsePagination,
  getClientIp,
} = require('../utils');

// NOTE: On EVERY retail shop endpoint, shopId is ALWAYS derived from the verified
// server session (auth.shopId). Any shop_id passed in query/body/params is ignored.

async function getAgencyInfo(db) {
  return {
    agency_name: await getSetting('agency_name', config.AGENCY_NAME, db),
    agency_subtitle: await getSetting('agency_subtitle', config.AGENCY_SUBTITLE, db),
    agency_location: await getSetting('agency_location', config.AGENCY_LOCATION, db),
    agency_phone: await getSetting('agency_phone', '', db),
    agency_gst: await getSetting('agency_gst', '', db),
  };
}

async function handleGetDashboard(req, res) {
  const auth = await requireActiveShop(req);
  const db = getDb();

  const balance = await db.get(
    `SELECT
       shop_code, shop_name, status, opening_balance_paise, order_count,
       total_billed_paise, pending_order_paise, delivered_order_paise,
       total_paid_paise, outstanding_paise
     FROM v_shop_balances
     WHERE shop_id = $1`,
    [auth.shopId]
  );

  const shop = await db.get(
    'SELECT credit_limit_paise, area, city FROM shops WHERE id = $1',
    [auth.shopId]
  );

  const recentOrders = await db.all(
    `SELECT id, order_number, status, total_paise, created_at,
       (SELECT COUNT(*)::int FROM order_items oi WHERE oi.order_id = orders.id) AS item_count
     FROM orders
     WHERE shop_id = $1
     ORDER BY created_at DESC
     LIMIT 5`,
    [auth.shopId]
  );

  const recentPayments = await db.all(
    `SELECT id, receipt_number, amount_paise, payment_mode, payment_date, reference_number
     FROM payments
     WHERE shop_id = $1 AND is_voided = FALSE
     ORDER BY payment_date DESC, created_at DESC
     LIMIT 5`,
    [auth.shopId]
  );

  const statusCounts = await db.all(
    `SELECT status, COUNT(*)::int AS cnt
     FROM orders
     WHERE shop_id = $1
     GROUP BY status`,
    [auth.shopId]
  );

  const countsByStatus = { pending: 0, confirmed: 0, dispatched: 0, delivered: 0, cancelled: 0 };
  for (const row of statusCounts) countsByStatus[row.status] = row.cnt;

  sendJson(res, 200, {
    summary: {
      ...balance,
      credit_limit_paise: shop?.credit_limit_paise || 0,
      area: shop?.area || '',
      city: shop?.city || 'Mahabubabad',
      status_counts: countsByStatus,
    },
    recent_orders: recentOrders,
    recent_payments: recentPayments,
    agency: await getAgencyInfo(db),
  });
}

async function handleGetProfile(req, res) {
  const auth = await requireActiveShop(req);
  const db = getDb();
  const profile = await db.get(
    `SELECT
       shop_code, shop_name, owner_name, mobile, email, address, area, city,
       gst_number, status, credit_limit_paise, created_at, updated_at
     FROM shops
     WHERE id = $1`,
    [auth.shopId]
  );

  if (!profile) throw new AppError(404, 'Shop profile not found.', 'NOT_FOUND');
  sendJson(res, 200, { profile, agency: await getAgencyInfo(db) });
}

async function handleUpdateProfile(req, res) {
  const auth = await requireActiveShop(req, { checkCsrf: true });
  const body = await readJsonBody(req, config.MAX_JSON_BYTES);

  const ownerName = validateText(body.owner_name, 'Owner / contact person name', { min: 2, max: 100 });
  const address = validateMultilineText(body.address, 'Shop address', { required: true, max: 300 });
  const area = validateText(body.area, 'Area / locality', { min: 2, max: 80 });
  const email = validateEmail(body.email, { required: false });
  const gstNumber = validateGst(body.gst_number);

  const db = getDb();
  if (email) {
    const taken = await db.get('SELECT id FROM users WHERE email = $1 AND id != $2', [email, auth.userId]);
    if (taken) {
      throw new AppError(409, 'This email address is already used by another account.', 'DUPLICATE_EMAIL');
    }
  }

  await withTransaction(async (tx) => {
    await tx.run(
      `UPDATE shops
       SET owner_name = $1, email = $2, address = $3, area = $4, gst_number = $5, updated_at = NOW()
       WHERE id = $6`,
      [ownerName, email, address, area, gstNumber, auth.shopId]
    );

    await tx.run(
      `UPDATE users
       SET display_name = $1, email = $2, updated_at = NOW()
       WHERE id = $3`,
      [ownerName, email, auth.userId]
    );

    await logAudit({
      actorUserId: auth.userId,
      actorRole: 'shop',
      actorName: ownerName,
      action: 'shop.profile_updated',
      entityType: 'shop',
      entityId: auth.shopId,
      summary: `Shop ${auth.shopName} (${auth.shopCode}) updated contact/address profile`,
      ipAddress: getClientIp(req, config.TRUST_PROXY),
    }, tx);
  });

  const updated = await db.get(
    `SELECT shop_code, shop_name, owner_name, mobile, email, address, area, city,
            gst_number, status, credit_limit_paise, updated_at
     FROM shops WHERE id = $1`,
    [auth.shopId]
  );

  sendJson(res, 200, { message: 'Shop profile updated successfully.', profile: updated });
}

async function handleGetProducts(req, res, _params, urlObj) {
  await requireActiveShop(req);
  const db = getDb();

  const search = (urlObj.searchParams.get('q') || '').trim();
  const category = (urlObj.searchParams.get('category') || '').trim();

  const where = ['is_active = TRUE'];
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
    const p = addParam(category);
    where.push(`category = ${p}`);
  }

  const products = await db.all(
    `SELECT
       id, sku, name, category, brand, unit, description, hsn_code,
       mrp_paise, wholesale_price_paise, gst_percent, stock_qty, image_url,
       (stock_qty > 0) AS in_stock,
       is_demo
     FROM products
     WHERE ${where.join(' AND ')}
     ORDER BY category ASC, name ASC`,
    params
  );

  const categories = (await db.all(
    'SELECT DISTINCT category FROM products WHERE is_active = TRUE ORDER BY category ASC'
  )).map((r) => r.category);

  sendJson(res, 200, { products, categories });
}

async function handlePlaceOrder(req, res) {
  const auth = await requireActiveShop(req, { checkCsrf: true });
  const body = await readJsonBody(req, config.MAX_JSON_BYTES);

  const rawItems = Array.isArray(body.items) ? body.items : [];
  if (rawItems.length === 0) {
    throw new AppError(400, 'Please add at least one product to place an order.', 'VALIDATION_ERROR');
  }
  if (rawItems.length > 100) {
    throw new AppError(400, 'Maximum 100 different items per order.', 'VALIDATION_ERROR');
  }
  const customerNotes = validateMultilineText(body.customer_notes, 'Order notes', { required: false, max: 400 });

  const qtyByProduct = new Map();
  for (const item of rawItems) {
    const productId = toIntId(item?.product_id, 'product');
    const qty = Number(item?.quantity);
    if (!Number.isInteger(qty) || qty <= 0 || qty > 10000) {
      throw new AppError(400, 'Item quantity must be a whole number between 1 and 10,000.', 'VALIDATION_ERROR');
    }
    qtyByProduct.set(productId, (qtyByProduct.get(productId) || 0) + qty);
  }

  const orderResult = await withTransaction(async (tx) => {
    let subtotalPaise = 0;
    let gstPaise = 0;
    const preparedLines = [];

    for (const [productId, quantity] of qtyByProduct.entries()) {
      const product = await tx.get(
        `SELECT id, sku, name, unit, hsn_code, wholesale_price_paise, gst_percent, stock_qty, is_active
         FROM products
         WHERE id = $1
         FOR UPDATE`,
        [productId]
      );

      if (!product || !product.is_active) {
        throw new AppError(400, 'One of the selected products is no longer available. Please refresh the product list.', 'PRODUCT_UNAVAILABLE');
      }
      if (product.stock_qty < quantity) {
        throw new AppError(
          400,
          `Only ${product.stock_qty} unit(s) available for ${product.name} (${product.unit}). Please reduce the quantity.`,
          'INSUFFICIENT_STOCK'
        );
      }

      const lineSubtotal = product.wholesale_price_paise * quantity;
      const lineGst = Math.round((lineSubtotal * Number(product.gst_percent || 0)) / 100);
      const lineTotal = lineSubtotal + lineGst;

      subtotalPaise += lineSubtotal;
      gstPaise += lineGst;

      preparedLines.push({ product, quantity, lineSubtotal, lineGst, lineTotal });
    }

    const totalPaise = subtotalPaise + gstPaise;
    const orderNumber = await nextOrderNumber(tx);

    const orderInsert = await tx.get(
      `INSERT INTO orders (
        order_number, shop_id, status, subtotal_paise, gst_paise, discount_paise, total_paise,
        customer_notes, placed_by_user_id, is_demo
      ) VALUES ($1, $2, 'pending', $3, $4, 0, $5, $6, $7, FALSE)
      RETURNING id`,
      [orderNumber, auth.shopId, subtotalPaise, gstPaise, totalPaise, customerNotes, auth.userId]
    );

    const orderId = orderInsert.id;

    for (const line of preparedLines) {
      await tx.run(
        `INSERT INTO order_items (
          order_id, product_id, sku_snapshot, product_name_snapshot, unit_snapshot, hsn_snapshot,
          quantity, unit_price_paise, gst_percent_snapshot, line_subtotal_paise, line_gst_paise, line_total_paise
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [
          orderId,
          line.product.id,
          line.product.sku,
          line.product.name,
          line.product.unit,
          line.product.hsn_code,
          line.quantity,
          line.product.wholesale_price_paise,
          line.product.gst_percent,
          line.lineSubtotal,
          line.lineGst,
          line.lineTotal,
        ]
      );

      const stockRes = await tx.run(
        `UPDATE products
         SET stock_qty = stock_qty - $1, updated_at = NOW()
         WHERE id = $2 AND stock_qty >= $1`,
        [line.quantity, line.product.id]
      );
      if (stockRes.rowCount !== 1) {
        throw new AppError(409, `Stock changed for ${line.product.name}. Please try placing the order again.`, 'STOCK_CONFLICT');
      }
      const newBalance = line.product.stock_qty - line.quantity;
      await tx.run(
        `INSERT INTO stock_movements (
          product_id, change_qty, balance_after, reason, reference_type, reference_id, notes, created_by
        ) VALUES ($1, $2, $3, 'order_out', 'order', $4, $5, $6)`,
        [
          line.product.id,
          -line.quantity,
          newBalance,
          orderId,
          `Order ${orderNumber} by ${auth.shopName}`,
          auth.userId,
        ]
      );
    }

    await logAudit({
      actorUserId: auth.userId,
      actorRole: 'shop',
      actorName: auth.displayName,
      action: 'order.placed',
      entityType: 'order',
      entityId: orderId,
      summary: `Order ${orderNumber} placed by ${auth.shopName} (${auth.shopCode}) for ₹${(totalPaise / 100).toFixed(2)}`,
      details: { order_number: orderNumber, item_count: preparedLines.length, total_paise: totalPaise },
      ipAddress: getClientIp(req, config.TRUST_PROXY),
    }, tx);

    return { orderId, orderNumber, totalPaise, subtotalPaise, gstPaise };
  });

  sendJson(res, 201, {
    message: `Order ${orderResult.orderNumber} placed successfully! Saibaba agency will confirm it shortly.`,
    order: {
      id: orderResult.orderId,
      order_number: orderResult.orderNumber,
      status: 'pending',
      subtotal_paise: orderResult.subtotalPaise,
      gst_paise: orderResult.gstPaise,
      total_paise: orderResult.totalPaise,
    },
  });
}

async function handleGetMyOrders(req, res, _params, urlObj) {
  const auth = await requireActiveShop(req);
  const db = getDb();
  const { page, limit, offset } = parsePagination(urlObj, 25, 100);
  const status = (urlObj.searchParams.get('status') || '').trim();

  const where = ['shop_id = $1'];
  const params = [auth.shopId];

  if (status && ['pending', 'confirmed', 'dispatched', 'delivered', 'cancelled'].includes(status)) {
    params.push(status);
    where.push(`status = $${params.length}`);
  }

  const totalRow = await db.get(`SELECT COUNT(*)::int AS cnt FROM orders WHERE ${where.join(' AND ')}`, params);
  const listParams = [...params, limit, offset];
  const orders = await db.all(
    `SELECT
       id, order_number, status, subtotal_paise, gst_paise, discount_paise, total_paise,
       customer_notes, created_at, confirmed_at, dispatched_at, delivered_at, cancelled_at, is_demo,
       (SELECT COUNT(*)::int FROM order_items oi WHERE oi.order_id = orders.id) AS item_count
     FROM orders
     WHERE ${where.join(' AND ')}
     ORDER BY created_at DESC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    listParams
  );

  sendJson(res, 200, {
    orders,
    pagination: { page, limit, total: totalRow.cnt, pages: Math.max(1, Math.ceil(totalRow.cnt / limit)) },
  });
}

async function handleGetMyOrderDetail(req, res, params) {
  const auth = await requireActiveShop(req);
  const orderId = toIntId(params.id, 'order');
  const db = getDb();

  const order = await db.get(
    `SELECT
       o.id, o.order_number, o.status, o.subtotal_paise, o.gst_paise, o.discount_paise, o.total_paise,
       o.customer_notes, o.created_at, o.confirmed_at, o.dispatched_at, o.delivered_at, o.cancelled_at, o.is_demo,
       s.shop_code, s.shop_name, s.owner_name, s.mobile, s.address, s.area, s.city, s.gst_number
     FROM orders o
     JOIN shops s ON s.id = o.shop_id
     WHERE o.id = $1 AND o.shop_id = $2`,
    [orderId, auth.shopId]
  );

  if (!order) {
    throw new AppError(404, 'Order not found.', 'NOT_FOUND');
  }

  const items = await db.all(
    `SELECT
       sku_snapshot, product_name_snapshot, unit_snapshot, hsn_snapshot,
       quantity, unit_price_paise, gst_percent_snapshot,
       line_subtotal_paise, line_gst_paise, line_total_paise
     FROM order_items
     WHERE order_id = $1
     ORDER BY id ASC`,
    [orderId]
  );

  const payments = await db.all(
    `SELECT receipt_number, amount_paise, payment_mode, payment_date, reference_number
     FROM payments
     WHERE order_id = $1 AND shop_id = $2 AND is_voided = FALSE
     ORDER BY payment_date DESC`,
    [orderId, auth.shopId]
  );

  sendJson(res, 200, { order, items, payments, agency: await getAgencyInfo(db) });
}

async function handleGetMyPayments(req, res, _params, urlObj) {
  const auth = await requireActiveShop(req);
  const db = getDb();
  const { page, limit, offset } = parsePagination(urlObj, 30, 100);

  const balance = await db.get(
    `SELECT opening_balance_paise, total_billed_paise, total_paid_paise, outstanding_paise
     FROM v_shop_balances
     WHERE shop_id = $1`,
    [auth.shopId]
  );

  const totalRow = await db.get(
    'SELECT COUNT(*)::int AS cnt FROM payments WHERE shop_id = $1 AND is_voided = FALSE',
    [auth.shopId]
  );

  const payments = await db.all(
    `SELECT
       p.id, p.receipt_number, p.amount_paise, p.payment_mode, p.reference_number,
       p.payment_date, p.notes, p.is_demo, o.order_number
     FROM payments p
     LEFT JOIN orders o ON o.id = p.order_id AND o.shop_id = p.shop_id
     WHERE p.shop_id = $1 AND p.is_voided = FALSE
     ORDER BY p.payment_date DESC, p.created_at DESC
     LIMIT $2 OFFSET $3`,
    [auth.shopId, limit, offset]
  );

  sendJson(res, 200, {
    balance,
    payments,
    pagination: { page, limit, total: totalRow.cnt, pages: Math.max(1, Math.ceil(totalRow.cnt / limit)) },
  });
}

function registerShopRoutes(router) {
  router.add('GET', '/api/shop/dashboard', handleGetDashboard);
  router.add('GET', '/api/shop/profile', handleGetProfile);
  router.add('PUT', '/api/shop/profile', handleUpdateProfile);
  router.add('GET', '/api/shop/products', handleGetProducts);
  router.add('POST', '/api/shop/orders', handlePlaceOrder);
  router.add('GET', '/api/shop/orders', handleGetMyOrders);
  router.add('GET', '/api/shop/orders/:id', handleGetMyOrderDetail);
  router.add('GET', '/api/shop/payments', handleGetMyPayments);
}

module.exports = { registerShopRoutes };
