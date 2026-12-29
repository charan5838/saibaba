'use strict';

/**
 * DEMO DATA SEEDER (for evaluation & testing only!)
 * Usage: npm run seed:demo
 *
 * Inserts clearly labeled DEMO Astral Adhesives products, retail shops around
 * Mahabubabad, sample orders, and sample payments.
 * Does NOT create an admin account — run `npm run setup:admin` separately.
 */

const { getDb, withTransaction, nextShopCode, nextOrderNumber, nextReceiptNumber, setSetting, closeDb } = require('../src/db');
const { hashPassword } = require('../src/security');
const { logAudit } = require('../src/audit');
const { ASTRAL_CATALOG, buildDescription, makeSku } = require('./load-astral-products');

const DEMO_PRODUCTS = ASTRAL_CATALOG.flatMap((item) =>
  item.sizes.map((sz) => ({
    sku: makeSku(item.code, sz.unit),
    name: item.name,
    category: item.brand,
    brand: item.brand,
    unit: sz.unit,
    hsn: item.hsn,
    mrp: sz.mrp,
    rate: sz.rate,
    gst: item.gst,
    stock: sz.stock,
    low: sz.stock <= 12 ? 3 : (sz.stock <= 35 ? 8 : 15),
    desc: buildDescription(item),
  }))
);

const DEMO_SHOPS = [
  { shop_name: 'Sri Venkateswara Hardware [DEMO]', owner_name: 'Ramesh Babu', mobile: '9000011001', email: 'demo.shop1@example.com', area: 'Station Road', address: '12-4-56, Main Market, Station Road', gst: '36ABCDE1234F1Z5', status: 'active', opening: 1250000, limit: 10000000 },
  { shop_name: 'Lakshmi Paints & Sanitary [DEMO]', owner_name: 'Srinivas Rao', mobile: '9000011002', email: 'demo.shop2@example.com', area: 'Nehru Nagar', address: '4-2-18, Near Bus Stand, Nehru Nagar', gst: '36BCDEF2345G1Z2', status: 'active', opening: 450000, limit: 7500000 },
  { shop_name: 'Balaji Pipes & Fittings [DEMO]', owner_name: 'Prakash Reddy', mobile: '9000011003', email: null, area: 'Kesamudram Road', address: '8-1-92, Kesamudram Main Road', gst: null, status: 'active', opening: 0, limit: 5000000 },
  { shop_name: 'Durga Timber & Ply [DEMO]', owner_name: 'Nagaraju Goud', mobile: '9000011004', email: 'demo.shop4@example.com', area: 'Kuravi Cross', address: 'Shop 7, Kuravi Cross Road Complex', gst: '36CDEFG3456H1Z9', status: 'pending', opening: 0, limit: 0 },
  { shop_name: 'Shiva Constructions Store [DEMO]', owner_name: 'Mahesh Kumar', mobile: '9000011005', email: null, area: 'Maripeda', address: 'Opp. Gram Panchayat, Maripeda', gst: null, status: 'pending', opening: 0, limit: 0 },
  { shop_name: 'Kaveri Glass & Aluminium [DEMO]', owner_name: 'Kavitha Devi', mobile: '9000011006', email: null, area: 'Dornakal Road', address: '2-3-44, Dornakal Road, Mahabubabad', gst: null, status: 'inactive', opening: 200000, limit: 4000000 },
];

// Demo retail shop login password (ONLY for demo accounts — clearly labeled)
const DEMO_SHOP_PASSWORD = 'DemoUser@123';

function main() {
  const db = getDb();
  const already = db.prepare('SELECT COUNT(*) AS cnt FROM products WHERE is_demo = 1').get();
  if (already.cnt > 0) {
    console.log('Demo data is already present in this database. Skipping duplicate seed.');
    closeDb();
    return;
  }

  const demoPassHash = hashPassword(DEMO_SHOP_PASSWORD);

  withTransaction((tx) => {
    const prodIds = {};
    const insProd = tx.prepare(`
      INSERT INTO products (
        sku, name, category, brand, unit, description, hsn_code,
        mrp_paise, wholesale_price_paise, gst_percent, stock_qty, low_stock_threshold, is_active, is_demo
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1)
    `);
    const insMov = tx.prepare(`
      INSERT INTO stock_movements (product_id, change_qty, balance_after, reason, reference_type, notes)
      VALUES (?, ?, ?, 'initial', 'manual', 'DEMO seed opening stock')
    `);

    for (const p of DEMO_PRODUCTS) {
      const info = insProd.run(p.sku, p.name, p.category, p.brand, p.unit, p.desc, p.hsn, p.mrp, p.rate, p.gst, p.stock, p.low);
      const pid = Number(info.lastInsertRowid);
      prodIds[p.sku] = { id: pid, ...p };
      insMov.run(pid, p.stock, p.stock);
    }

    const shopIds = [];
    for (const s of DEMO_SHOPS) {
      const uInfo = tx.prepare(`
        INSERT INTO users (mobile, email, password_hash, role, display_name, is_active)
        VALUES (?, ?, ?, 'shop', ?, 1)
      `).run(s.mobile, s.email, demoPassHash, s.owner_name);
      const uid = Number(uInfo.lastInsertRowid);
      const code = nextShopCode(tx);
      const approvedAt = s.status === 'active' || s.status === 'inactive' ? new Date().toISOString() : null;
      const shInfo = tx.prepare(`
        INSERT INTO shops (
          user_id, shop_code, shop_name, owner_name, mobile, email, address, area, city, gst_number,
          status, opening_balance_paise, credit_limit_paise, approved_at, is_demo
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Mahabubabad', ?, ?, ?, ?, ?, 1)
      `).run(uid, code, s.shop_name, s.owner_name, s.mobile, s.email, s.address, s.area, s.gst, s.status, s.opening, s.limit, approvedAt);
      shopIds.push(Number(shInfo.lastInsertRowid));
    }

    // Create sample demo orders
    const placeDemoOrder = (shopId, status, daysAgo, items, note) => {
      const created = new Date(Date.now() - daysAgo * 86400000).toISOString();
      let sub = 0;
      let gst = 0;
      const lines = items.map(([sku, qty]) => {
        const p = prodIds[sku];
        const lSub = p.rate * qty;
        const lGst = Math.round((lSub * p.gst) / 100);
        sub += lSub;
        gst += lGst;
        return { p, qty, lSub, lGst, lTot: lSub + lGst };
      });
      const ordNum = nextOrderNumber(tx);
      const oInfo = tx.prepare(`
        INSERT INTO orders (
          order_number, shop_id, status, subtotal_paise, gst_paise, discount_paise, total_paise,
          customer_notes, created_at, updated_at, is_demo,
          confirmed_at, dispatched_at, delivered_at
        ) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, 1, ?, ?, ?)
      `).run(
        ordNum, shopId, status, sub, gst, sub + gst, note, created, created,
        ['confirmed', 'dispatched', 'delivered'].includes(status) ? created : null,
        ['dispatched', 'delivered'].includes(status) ? created : null,
        status === 'delivered' ? created : null
      );
      const oid = Number(oInfo.lastInsertRowid);
      for (const l of lines) {
        tx.prepare(`
          INSERT INTO order_items (
            order_id, product_id, sku_snapshot, product_name_snapshot, unit_snapshot, hsn_snapshot,
            quantity, unit_price_paise, gst_percent_snapshot, line_subtotal_paise, line_gst_paise, line_total_paise
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(oid, l.p.id, l.p.sku, l.p.name, l.p.unit, l.p.hsn, l.qty, l.p.rate, l.p.gst, l.lSub, l.lGst, l.lTot);
      }
      return oid;
    };

    const ord1 = placeDemoOrder(shopIds[0], 'delivered', 14, [['BT-SS-1KG', 10], ['SB-UPVC606-237ML', 25]], 'DEMO: Morning tempo delivery');
    const ord2 = placeDemoOrder(shopIds[1], 'dispatched', 3, [['BT-DLX-1KG', 15], ['RB-GP100-300ML', 20]], 'DEMO: Call before dispatch');
    placeDemoOrder(shopIds[2], 'confirmed', 1, [['SB-CPVC707-473ML', 12], ['VT-LV401-20G', 10]], 'DEMO: Regular stock order');
    placeDemoOrder(shopIds[0], 'pending', 0, [['BT-FC-90G', 30], ['BT-DLX-5KG', 4]], 'DEMO: Urgent requirement');

    // Create sample demo payments
    const addDemoPayment = (shopId, orderId, amountPaise, mode, ref, daysAgo) => {
      const dt = new Date(Date.now() - daysAgo * 86400000 + 5.5 * 3600000).toISOString().slice(0, 10);
      const rcp = nextReceiptNumber(tx);
      tx.prepare(`
        INSERT INTO payments (receipt_number, shop_id, order_id, amount_paise, payment_mode, reference_number, payment_date, notes, is_demo)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'DEMO payment entry', 1)
      `).run(rcp, shopId, orderId, amountPaise, mode, ref, dt);
    };

    addDemoPayment(shopIds[0], ord1, 1500000, 'upi', 'UPI/DEMO/482193', 10);
    addDemoPayment(shopIds[1], ord2, 500000, 'cash', null, 2);

    setSetting('is_demo_seeded', '1', tx);
    setSetting('agency_phone', '9848000000', tx);

    logAudit({
      actorRole: 'system',
      actorName: 'Demo Seeder',
      action: 'system.demo_seeded',
      entityType: 'settings',
      summary: 'Seeded clearly labeled DEMO products, Mahabubabad retail shops, orders, and payments',
    }, tx);
  });

  console.log('');
  console.log('=== DEMO Data Seeded Successfully ===');
  console.log(`  Products added: ${DEMO_PRODUCTS.length} Astral Adhesives SKUs`);
  console.log('  Shops added:    6 demo shops (3 active, 2 pending, 1 inactive)');
  console.log('  Orders added:   4 sample orders (Pending/Confirmed/Dispatched/Delivered)');
  console.log('  Payments added: 2 sample receipts');
  console.log('');
  console.log('  Sample DEMO retail shop login (active):');
  console.log('    Mobile:   9000011001  (Sri Venkateswara Hardware [DEMO])');
  console.log(`    Password: ${DEMO_SHOP_PASSWORD}`);
  console.log('  Sample DEMO pending shop login (blocked from catalog/orders):');
  console.log('    Mobile:   9000011004  (Durga Timber & Ply [DEMO])');
  console.log(`    Password: ${DEMO_SHOP_PASSWORD}`);
  console.log('');
  console.log('  Note: Remove demo data before live production use.');
  console.log('');
  closeDb();
}

main();
