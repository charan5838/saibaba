'use strict';

/**
 * Loads the official Saibaba Astral Adhesives product catalog (13 product lines, 56 SKUs)
 * from the agency's Brand_Line / Product_Name / Chemistry_Type / Cure_Time / Primary_Substrates / SKU_Sizes list.
 *
 * Usage: node scripts/load-astral-products.js
 *
 * Notes:
 * - Removes old `DEMO-*` placeholder products safely (historical order_items keep their immutable snapshots).
 * - Preserves any custom non-demo products added manually by the admin.
 * - Wholesale prices / MRPs / opening stock quantities are indicative placeholders —
 *   update your actual dealer rates & live stock inside Admin -> Products & Stock.
 */

const { getDb, withTransaction, closeDb } = require('../src/db');
const { logAudit } = require('../src/audit');

const ASTRAL_CATALOG = [
  {
    code: 'BT-PRO',
    brand: 'Bondtite',
    name: 'Bondtite Pro',
    chemistry: '2-Part Epoxy',
    cureTime: '4 hrs handling strength',
    substrates: 'Marble; Granite; Stone; Metal; Wood',
    hsn: '3506',
    gst: 18,
    sizes: [
      { unit: '90g', mrp: 24000, rate: 18000, stock: 60 },
      { unit: '180g', mrp: 42000, rate: 31500, stock: 45 },
      { unit: '450g', mrp: 89000, rate: 66500, stock: 30 },
      { unit: '1.8kg', mrp: 295000, rate: 221000, stock: 16 },
    ],
  },
  {
    code: 'BT-SS',
    brand: 'Bondtite',
    name: 'Bondtite Super Strength',
    chemistry: '2-Part Epoxy',
    cureTime: '8 hrs set / 24 hrs full',
    substrates: 'Heavy Stone; Metal; Wood; Ceramic',
    hsn: '3506',
    gst: 18,
    sizes: [
      { unit: '3g', mrp: 2000, rate: 1400, stock: 200 },
      { unit: '13g', mrp: 4500, rate: 3300, stock: 150 },
      { unit: '36g', mrp: 9500, rate: 7000, stock: 120 },
      { unit: '90g', mrp: 19000, rate: 14200, stock: 90 },
      { unit: '180g', mrp: 34000, rate: 25500, stock: 60 },
      { unit: '270g', mrp: 47000, rate: 35200, stock: 40 },
      { unit: '450g', mrp: 72000, rate: 54000, stock: 35 },
      { unit: '1kg', mrp: 145000, rate: 109000, stock: 25 },
      { unit: '2kg', mrp: 275000, rate: 206000, stock: 12 },
    ],
  },
  {
    code: 'BT-FC',
    brand: 'Bondtite',
    name: 'Bondtite Fast & Clear',
    chemistry: '2-Part Transparent Epoxy',
    cureTime: '5 mins set / 24 hrs full',
    substrates: 'Glass; Ceramic; Concrete; Jewelry',
    hsn: '3506',
    gst: 18,
    sizes: [
      { unit: '3g', mrp: 2500, rate: 1800, stock: 180 },
      { unit: '7g', mrp: 4000, rate: 2900, stock: 140 },
      { unit: '12g', mrp: 5500, rate: 4000, stock: 120 },
      { unit: '36g', mrp: 12000, rate: 8900, stock: 90 },
      { unit: '90g', mrp: 22000, rate: 16500, stock: 75 },
      { unit: '180g', mrp: 39000, rate: 29200, stock: 45 },
    ],
  },
  {
    code: 'BT-RPD',
    brand: 'Bondtite',
    name: 'Bondtite Rapid',
    chemistry: '2-Part Epoxy',
    cureTime: '10 mins set / 24 hrs full',
    substrates: 'Machinery; Auto Parts; Metal; Marble',
    hsn: '3506',
    gst: 18,
    sizes: [
      { unit: '3g', mrp: 2500, rate: 1800, stock: 150 },
      { unit: '36g', mrp: 11000, rate: 8200, stock: 100 },
      { unit: '90g', mrp: 21000, rate: 15800, stock: 70 },
      { unit: '180g', mrp: 37000, rate: 27800, stock: 40 },
    ],
  },
  {
    code: 'BT-DLX',
    brand: 'Bondtite',
    name: 'Bondtite Deluxe',
    chemistry: '1-Part PVA Emulsion',
    cureTime: 'Fast drying cold press',
    substrates: 'Wood; Plywood; Laminates; MDF',
    hsn: '3506',
    gst: 18,
    sizes: [
      { unit: '500g', mrp: 19500, rate: 14500, stock: 90 },
      { unit: '1kg', mrp: 34000, rate: 25500, stock: 80 },
      { unit: '2kg', mrp: 65000, rate: 48800, stock: 50 },
      { unit: '5kg', mrp: 155000, rate: 116000, stock: 30 },
      { unit: '10kg', mrp: 295000, rate: 221000, stock: 18 },
      { unit: '20kg', mrp: 560000, rate: 420000, stock: 10 },
      { unit: '50kg', mrp: 1320000, rate: 990000, stock: 6 },
    ],
  },
  {
    code: 'BT-PVC',
    brand: 'Bondtite',
    name: 'Bondtite PVC Bond',
    chemistry: '1-Part Liquid Adhesive',
    cureTime: '4-6 hrs handling / 24 hrs full',
    substrates: 'PVC Sheets; Edge Banding; MDF; Plywood',
    hsn: '3506',
    gst: 18,
    sizes: [
      { unit: '500g', mrp: 26000, rate: 19500, stock: 60 },
      { unit: '1kg', mrp: 48000, rate: 36000, stock: 45 },
      { unit: '5kg', mrp: 225000, rate: 169000, stock: 18 },
      { unit: '10kg', mrp: 430000, rate: 322000, stock: 8 },
    ],
  },
  {
    code: 'RB-GP100',
    brand: 'Resibond',
    name: 'Resibond GP 100',
    chemistry: 'Acetoxy Silicone Sealant',
    cureTime: '10-15 mins tack-free',
    substrates: 'Glass; Aluminum; Wood; Window Seals',
    hsn: '3214',
    gst: 18,
    sizes: [
      { unit: '300ml', mrp: 26000, rate: 18200, stock: 120 },
    ],
  },
  {
    code: 'RB-N3010',
    brand: 'Resibond',
    name: 'Resibond Neutral 3010',
    chemistry: 'Neutral Silicone Sealant',
    cureTime: 'Room temp neutral cure',
    substrates: 'ACP Panels; uPVC; Stone; Glass Facades',
    hsn: '3214',
    gst: 18,
    sizes: [
      { unit: '300ml', mrp: 32000, rate: 23000, stock: 80 },
    ],
  },
  {
    code: 'RB-BMT',
    brand: 'Resibond',
    name: 'Resibond Bathmate',
    chemistry: 'Anti-Fungal Silicone Sealant',
    cureTime: 'Flexible waterproof cure',
    substrates: 'Wash Basins; Bathtubs; Sinks; Tiles',
    hsn: '3214',
    gst: 18,
    sizes: [
      { unit: '300ml', mrp: 34000, rate: 24500, stock: 60 },
    ],
  },
  {
    code: 'SB-CPVC707',
    brand: 'Solvobond',
    name: 'Solvobond CPVC 707',
    chemistry: 'Solvent Cement',
    cureTime: 'Fast-setting fusion',
    substrates: 'CPVC Hot & Cold Water Pipes',
    hsn: '3506',
    gst: 18,
    sizes: [
      { unit: '50ml', mrp: 8500, rate: 6200, stock: 140 },
      { unit: '118ml', mrp: 16500, rate: 12200, stock: 110 },
      { unit: '237ml', mrp: 28500, rate: 21200, stock: 85 },
      { unit: '473ml', mrp: 48000, rate: 36000, stock: 55 },
      { unit: '946ml', mrp: 89000, rate: 66500, stock: 30 },
    ],
  },
  {
    code: 'SB-UPVC606',
    brand: 'Solvobond',
    name: 'Solvobond uPVC 606',
    chemistry: 'Solvent Cement',
    cureTime: 'Fast-setting fusion',
    substrates: 'uPVC Plumbing; Agriculture Pipes',
    hsn: '3506',
    gst: 18,
    sizes: [
      { unit: '50ml', mrp: 6500, rate: 4800, stock: 160 },
      { unit: '118ml', mrp: 12500, rate: 9200, stock: 120 },
      { unit: '237ml', mrp: 21500, rate: 16000, stock: 95 },
      { unit: '473ml', mrp: 36500, rate: 27200, stock: 60 },
      { unit: '946ml', mrp: 68000, rate: 50800, stock: 35 },
    ],
  },
  {
    code: 'BS-FS',
    brand: 'Bondset',
    name: 'Bondset Fast Setting',
    chemistry: '2-Part Epoxy Putty',
    cureTime: 'Fast-setting (>400 kg/cm2)',
    substrates: 'Plumbing Leaks; Metal; Wood; Plastic',
    hsn: '3506',
    gst: 18,
    sizes: [
      { unit: '25g', mrp: 2500, rate: 1800, stock: 180 },
      { unit: '50g', mrp: 4500, rate: 3300, stock: 140 },
      { unit: '100g', mrp: 8000, rate: 5900, stock: 110 },
      { unit: '250g', mrp: 17500, rate: 13000, stock: 65 },
      { unit: '1kg', mrp: 61000, rate: 45800, stock: 24 },
    ],
  },
  {
    code: 'VT-LV401',
    brand: 'Vetra',
    name: 'Vetra LV-401',
    chemistry: 'Cyanoacrylate Instant Glue',
    cureTime: 'Seconds',
    substrates: 'Plastic; Rubber; Metal; Acrylic; Leather',
    hsn: '3506',
    gst: 18,
    sizes: [
      { unit: '10g', mrp: 4500, rate: 3200, stock: 150 },
      { unit: '20g', mrp: 7500, rate: 5400, stock: 120 },
      { unit: '30g', mrp: 10500, rate: 7600, stock: 90 },
      { unit: '50g', mrp: 16500, rate: 12000, stock: 60 },
    ],
  },
];

function buildDescription(item) {
  const substratesClean = item.substrates.replace(/;\s*/g, ', ');
  return `${item.chemistry} · Cure: ${item.cureTime} · For: ${substratesClean}`;
}

function makeSku(code, unit) {
  const suffix = unit.toUpperCase().replace(/[^A-Z0-9.]/g, '');
  return `${code}-${suffix}`;
}

function main() {
  const db = getDb();

  const summary = withTransaction((tx) => {
    // 1. Remove old placeholder DEMO-* products (existing order_items keep their snapshots safely)
    const deletedOld = tx.prepare(`DELETE FROM products WHERE sku LIKE 'DEMO-%'`).run().changes;

    const upsert = tx.prepare(`
      INSERT INTO products (
        sku, name, category, brand, unit, description, hsn_code,
        mrp_paise, wholesale_price_paise, gst_percent, stock_qty, low_stock_threshold, is_active, is_demo
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0)
      ON CONFLICT(sku) DO UPDATE SET
        name = excluded.name,
        category = excluded.category,
        brand = excluded.brand,
        unit = excluded.unit,
        description = excluded.description,
        hsn_code = excluded.hsn_code,
        is_active = 1,
        is_demo = 0,
        updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    `);

    const insMov = tx.prepare(`
      INSERT INTO stock_movements (product_id, change_qty, balance_after, reason, reference_type, notes)
      VALUES (?, ?, ?, 'initial', 'manual', 'Initial Astral catalog import')
    `);

    let added = 0;
    let updated = 0;

    for (const item of ASTRAL_CATALOG) {
      const desc = buildDescription(item);
      for (const sz of item.sizes) {
        const sku = makeSku(item.code, sz.unit);
        const existing = tx.prepare('SELECT id FROM products WHERE sku = ?').get(sku);
        const lowThreshold = sz.stock <= 12 ? 3 : (sz.stock <= 35 ? 8 : 15);
        upsert.run(
          sku,
          item.name,
          item.brand,
          item.brand,
          sz.unit,
          desc,
          item.hsn,
          sz.mrp,
          sz.rate,
          item.gst,
          sz.stock,
          lowThreshold
        );
        if (!existing) {
          const row = tx.prepare('SELECT id FROM products WHERE sku = ?').get(sku);
          insMov.run(row.id, sz.stock, sz.stock);
          added++;
        } else {
          updated++;
        }
      }
    }

    logAudit({
      actorRole: 'system',
      actorName: 'Catalog Importer',
      action: 'products.catalog_imported',
      entityType: 'product',
      summary: `Loaded ${added + updated} Astral Adhesives SKUs (13 lines, 5 brands); removed ${deletedOld} old placeholder DEMO products`,
      details: { added, updated, deletedOld },
    }, tx);

    return { added, updated, deletedOld };
  });

  const totalProducts = db.prepare('SELECT COUNT(*) AS cnt FROM products').get().cnt;
  const byBrand = db.prepare('SELECT brand, COUNT(*) AS cnt FROM products GROUP BY brand ORDER BY brand').all();

  console.log('');
  console.log('=== Astral Adhesives Catalog Updated ===');
  console.log(`  Old placeholder DEMO-* removed: ${summary.deletedOld}`);
  console.log(`  New SKUs added:                 ${summary.added}`);
  console.log(`  Existing SKUs updated:          ${summary.updated}`);
  console.log(`  Total products in database:     ${totalProducts}`);
  console.log('  Breakdown by Brand Line:');
  for (const b of byBrand) {
    console.log(`    - ${b.brand}: ${b.cnt} SKU(s)`);
  }
  console.log('');
  console.log('  NOTE: Prices (MRP & wholesale rate) and opening stock are sample estimates.');
  console.log('        Update your exact dealer prices & stock in Admin -> Products & Stock.');
  console.log('');

  closeDb();
}

module.exports = { ASTRAL_CATALOG, buildDescription, makeSku };
if (require.main === module) {
  main();
}
