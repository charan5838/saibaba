'use strict';

/**
 * Downloads verified official product images from astraladhesives.com into
 * public/images/products/ and updates `products.image_url` in SQLite.
 *
 * Usage: node scripts/download-product-images.js
 */

const fs = require('node:fs');
const path = require('node:path');
const { getDb, withTransaction, closeDb } = require('../src/db');
const { logAudit } = require('../src/audit');

const IMG_DIR = path.resolve(__dirname, '..', 'public', 'images', 'products');

// Exact verified URLs gathered from https://www.astraladhesives.com/catalogue/ & product pages
const PRODUCT_IMAGES = [
  {
    name: 'Bondtite Pro',
    file: 'bondtite-pro.jpg',
    url: 'https://www.astraladhesives.com/media/magefan_blog/Discover-Bondtide-Pro.jpg',
    note: 'Official Astral Adhesives blog banner (no standalone catalogue page listed)',
  },
  {
    name: 'Bondtite Super Strength',
    file: 'bondtite-super-strength.webp',
    url: 'https://www.astraladhesives.com/media/catalog/product/b/o/bondtite-super-strength.webp',
  },
  {
    name: 'Bondtite Fast & Clear',
    file: 'bondtite-fast-and-clear.webp',
    url: 'https://www.astraladhesives.com/media/catalog/product/f/a/fast-and-clear.webp',
  },
  {
    name: 'Bondtite Rapid',
    file: 'bondtite-rapid.webp',
    url: 'https://www.astraladhesives.com/media/catalog/product/b/o/bondtite-rapid.webp',
  },
  {
    name: 'Bondtite Deluxe',
    file: 'bondtite-deluxe.webp',
    url: 'https://www.astraladhesives.com/media/catalog/product/d/e/deluxe_490x490px.webp',
  },
  {
    name: 'Bondtite PVC Bond',
    file: 'bondtite-pvc-bond.webp',
    url: 'https://www.astraladhesives.com/media/catalog/product/b/o/bondtite-pvc-bond.webp',
  },
  {
    name: 'Resibond GP 100',
    file: 'resibond-gp-100.webp',
    url: 'https://www.astraladhesives.com/media/catalog/product/g/p/gp100_490_x_490px.webp',
  },
  {
    name: 'Resibond Neutral 3010',
    file: 'resibond-neutral-3010.webp',
    url: 'https://www.astraladhesives.com/media/catalog/product/n/e/neutral_490_x_490px.webp',
  },
  {
    name: 'Resibond Bathmate',
    file: 'resibond-bathmate.webp',
    url: 'https://www.astraladhesives.com/media/catalog/product/b/a/bathmate_490_x_490px.webp',
  },
  {
    name: 'Solvobond CPVC 707',
    file: 'solvobond-cpvc-707.webp',
    url: 'https://www.astraladhesives.com/media/catalog/product/s/o/solvobond-cpvc-707_1_.webp',
  },
  {
    name: 'Solvobond uPVC 606',
    file: 'solvobond-upvc-606.webp',
    url: 'https://www.astraladhesives.com/media/catalog/product/s/o/solvobond-upvc-606_1_.webp',
  },
  {
    name: 'Bondset Fast Setting',
    file: 'bondset-fast-setting.webp',
    url: 'https://www.astraladhesives.com/media/catalog/product/b/o/bondset-fast-setting.webp',
  },
  // Note: Vetra LV-401 (cyanoacrylate) is not listed on astraladhesives.com/catalogue/.
  // The site only has an unrelated two-part epoxy image (`vetra_part_a_b.webp`), so we
  // intentionally do not attach a mismatched photo for Vetra LV-401.
];

async function downloadFile(url, dest) {
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; SaibabaCatalogueSync/1.0)',
      'Accept': 'image/webp,image/png,image/jpeg,image/*;q=0.8',
      'Referer': 'https://www.astraladhesives.com/catalogue/',
    },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} for ${url}`);
  }
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (!ct.startsWith('image/')) {
    throw new Error(`Unexpected content-type "${ct}" for ${url}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 512) {
    throw new Error(`Downloaded file too small (${buf.length} bytes) for ${url}`);
  }
  fs.writeFileSync(dest, buf);
  return { bytes: buf.length, contentType: ct };
}

async function main() {
  if (!fs.existsSync(IMG_DIR)) {
    fs.mkdirSync(IMG_DIR, { recursive: true });
  }

  const results = [];
  for (const item of PRODUCT_IMAGES) {
    const dest = path.join(IMG_DIR, item.file);
    try {
      const info = await downloadFile(item.url, dest);
      results.push({ ...item, ok: true, localUrl: `/images/products/${item.file}`, bytes: info.bytes });
      console.log(`OK   ${item.name} -> ${item.file} (${Math.round(info.bytes / 1024)} KB)`);
    } catch (err) {
      results.push({ ...item, ok: false, error: err.message });
      console.warn(`FAIL ${item.name}: ${err.message}`);
    }
  }

  const db = getDb();
  let updatedRows = 0;
  withTransaction((tx) => {
    const stmt = tx.prepare(`
      UPDATE products
      SET image_url = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE name = ?
    `);
    for (const r of results) {
      if (!r.ok) continue;
      updatedRows += stmt.run(r.localUrl, r.name).changes;
    }
    logAudit({
      actorRole: 'system',
      actorName: 'Image Sync',
      action: 'products.images_updated',
      entityType: 'product',
      summary: `Downloaded ${results.filter((r) => r.ok).length}/${results.length} official Astral product images and updated ${updatedRows} SKU row(s)`,
    }, tx);
  });

  console.log(`\nDone! Updated image_url on ${updatedRows} SKU row(s).`);
  closeDb();
}

main().catch((err) => {
  console.error('Error:', err);
  closeDb();
  process.exit(1);
});
