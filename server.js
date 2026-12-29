'use strict';

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const config = require('./src/config');
const { initDatabase, closeDb } = require('./src/db');
const { sendError, sendJson } = require('./src/utils');
const { registerAuthRoutes } = require('./src/routes/auth');
const { registerShopRoutes } = require('./src/routes/shop');
const { registerAdminRoutes } = require('./src/routes/admin');

class Router {
  constructor() {
    this.routes = [];
  }

  add(method, pattern, handler) {
    const paramNames = [];
    const regexStr = '^' + pattern.replace(/:([a-zA-Z0-9_]+)/g, (_, name) => {
      paramNames.push(name);
      return '([^/]+)';
    }) + '$';
    this.routes.push({ method, regex: new RegExp(regexStr), paramNames, handler });
  }

  match(method, pathname) {
    for (const r of this.routes) {
      if (r.method !== method) continue;
      const m = pathname.match(r.regex);
      if (!m) continue;
      const params = {};
      r.paramNames.forEach((name, idx) => {
        params[name] = decodeURIComponent(m[idx + 1]);
      });
      return { handler: r.handler, params };
    }
    return null;
  }
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
};

function setSecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
  );
  if (config.COOKIE_SECURE) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
}

function serveStatic(res, pathname) {
  const safePath = pathname === '/' ? '/index.html' : pathname;
  let decoded;
  try {
    decoded = decodeURIComponent(safePath);
  } catch {
    res.writeHead(400);
    res.end('Bad Request');
    return;
  }

  const normalized = path.normalize(decoded).replace(/^(\.\.(\/|\\|$))+/, '');
  let filePath = path.join(config.PUBLIC_DIR, normalized);

  // Prevent path traversal outside PUBLIC_DIR
  if (!filePath.startsWith(config.PUBLIC_DIR + path.sep) && filePath !== config.PUBLIC_DIR) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  // SPA fallback for client routes (non-asset paths)
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    const ext = path.extname(filePath);
    if (!ext || ext === '.html') {
      filePath = path.join(config.PUBLIC_DIR, 'index.html');
    } else {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
  }

  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  const baseName = path.basename(filePath);
  const cacheControl = (ext === '.html' || baseName === 'sw.js' || baseName === 'manifest.json')
    ? 'no-cache'
    : 'public, max-age=300';

  res.writeHead(200, {
    'Content-Type': mime,
    'Cache-Control': cacheControl,
  });
  fs.createReadStream(filePath).pipe(res);
}

function createServer() {
  const router = new Router();
  router.add('GET', '/api/health', async (_req, res) => {
    sendJson(res, 200, { ok: true, service: 'saibaba-wholesale-app', db: 'postgresql' });
  });
  registerAuthRoutes(router);
  registerShopRoutes(router);
  registerAdminRoutes(router);

  return http.createServer(async (req, res) => {
    setSecurityHeaders(res);
    const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = urlObj.pathname;

    if (pathname.startsWith('/api/')) {
      const matched = router.match(req.method || 'GET', pathname);
      if (!matched) {
        sendJson(res, 404, { error: 'API endpoint not found.', code: 'NOT_FOUND' });
        return;
      }
      try {
        await matched.handler(req, res, matched.params, urlObj);
      } catch (err) {
        sendError(res, err);
      }
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Method Not Allowed');
      return;
    }

    serveStatic(res, pathname);
  });
}

if (require.main === module) {
  (async () => {
    await initDatabase();
    const server = createServer();
    server.listen(config.PORT, config.HOST, () => {
      console.log('');
      console.log('=====================================================');
      console.log('  Saibaba — Astral Adhesives Wholesale Agency');
      console.log('  Mahabubabad | Shop Management Server');
      console.log('=====================================================');
      console.log(`  URL:      http://${config.HOST}:${config.PORT}`);
      console.log('  Database: Neon PostgreSQL (DATABASE_URL)');
      console.log('  Admin:    Run `node scripts/create-admin.js`');
      console.log('=====================================================');
      console.log('');
    });

    const shutdown = () => {
      console.log('\nShutting down cleanly...');
      server.close(async () => {
        await closeDb();
        process.exit(0);
      });
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  })().catch(async (err) => {
    console.error('\nFailed to start server:', err.message);
    await closeDb();
    process.exit(1);
  });
}

module.exports = { createServer };
