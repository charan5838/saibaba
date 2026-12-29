'use strict';

const config = require('./config');
const { getDb } = require('./db');
const { generateToken, sha256, safeEqualStrings } = require('./security');
const { AppError, parseCookies, getClientIp } = require('./utils');

function buildSessionCookie(token, maxAgeSeconds) {
  const parts = [
    `${config.SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (config.COOKIE_SECURE) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

function buildClearSessionCookie() {
  const parts = [
    `${config.SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (config.COOKIE_SECURE) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

async function createSession(req, userId) {
  const db = getDb();
  const rawToken = generateToken(32);
  const tokenHash = sha256(rawToken);
  const csrfToken = generateToken(24);
  const ttlSeconds = config.SESSION_TTL_HOURS * 3600;
  const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();
  const ip = getClientIp(req, config.TRUST_PROXY);
  const ua = String(req.headers['user-agent'] || '').slice(0, 250);

  await db.run(
    `INSERT INTO sessions (token_hash, csrf_token, user_id, ip_address, user_agent, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [tokenHash, csrfToken, userId, ip, ua, expiresAt]
  );

  // Lazy cleanup of expired sessions
  await db.run('DELETE FROM sessions WHERE expires_at <= NOW()');

  return {
    rawToken,
    csrfToken,
    cookieHeader: buildSessionCookie(rawToken, ttlSeconds),
    expiresAt,
  };
}

async function destroySession(rawToken) {
  if (!rawToken) return;
  const db = getDb();
  await db.run('DELETE FROM sessions WHERE token_hash = $1', [sha256(rawToken)]);
}

async function destroyAllUserSessions(userId, db = getDb()) {
  await db.run('DELETE FROM sessions WHERE user_id = $1', [userId]);
}

async function getSessionFromRequest(req) {
  const cookies = parseCookies(req.headers.cookie || '');
  const rawToken = cookies[config.SESSION_COOKIE_NAME];
  if (!rawToken) return null;

  const db = getDb();
  const tokenHash = sha256(rawToken);
  const row = await db.get(
    `SELECT
       s.id AS session_id,
       s.csrf_token,
       s.expires_at,
       u.id AS user_id,
       u.mobile,
       u.email,
       u.role,
       u.display_name,
       u.is_active AS user_active,
       sh.id AS shop_id,
       sh.shop_code,
       sh.shop_name,
       sh.owner_name,
       sh.status AS shop_status
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     LEFT JOIN shops sh ON sh.user_id = u.id
     WHERE s.token_hash = $1`,
    [tokenHash]
  );

  if (!row) return null;
  if (new Date(row.expires_at).getTime() <= Date.now() || !row.user_active) {
    await db.run('DELETE FROM sessions WHERE id = $1', [row.session_id]);
    return null;
  }

  return {
    rawToken,
    sessionId: row.session_id,
    csrfToken: row.csrf_token,
    userId: row.user_id,
    mobile: row.mobile,
    email: row.email,
    role: row.role,
    displayName: row.display_name,
    shopId: row.shop_id || null,
    shopCode: row.shop_code || null,
    shopName: row.shop_name || null,
    ownerName: row.owner_name || null,
    shopStatus: row.shop_status || null,
  };
}

function verifyOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  if (config.ALLOWED_ORIGIN) {
    return origin === config.ALLOWED_ORIGIN;
  }
  const host = req.headers.host;
  if (!host) return false;
  try {
    const parsed = new URL(origin);
    return parsed.host === host;
  } catch {
    return false;
  }
}

function requireCsrf(req, auth) {
  if (!verifyOrigin(req)) {
    throw new AppError(403, 'Request origin is not allowed.', 'CSRF_ORIGIN_FAILED');
  }
  const headerToken = req.headers['x-csrf-token'];
  if (!headerToken || !safeEqualStrings(String(headerToken), auth.csrfToken)) {
    throw new AppError(403, 'Security check failed. Please refresh the page and try again.', 'CSRF_INVALID');
  }
}

async function requireAuth(req, { checkCsrf = false } = {}) {
  const auth = await getSessionFromRequest(req);
  if (!auth) {
    throw new AppError(401, 'Please log in to continue.', 'UNAUTHENTICATED');
  }
  if (checkCsrf) {
    requireCsrf(req, auth);
  }
  return auth;
}

async function requireAdmin(req, { checkCsrf = false } = {}) {
  const auth = await requireAuth(req, { checkCsrf });
  if (auth.role !== 'admin') {
    throw new AppError(403, 'Admin access is required for this action.', 'FORBIDDEN');
  }
  return auth;
}

async function requireActiveShop(req, { checkCsrf = false } = {}) {
  const auth = await requireAuth(req, { checkCsrf });
  if (auth.role !== 'shop' || !auth.shopId) {
    throw new AppError(403, 'This page is available only for retail shop accounts.', 'FORBIDDEN');
  }
  if (auth.shopStatus === 'pending') {
    throw new AppError(
      403,
      'Your shop account is waiting for approval from Saibaba agency. You can place orders and view account details once approved.',
      'ACCOUNT_PENDING'
    );
  }
  if (auth.shopStatus === 'inactive') {
    throw new AppError(
      403,
      'Your shop account is currently inactive. Please contact Saibaba agency.',
      'ACCOUNT_INACTIVE'
    );
  }
  if (auth.shopStatus === 'rejected') {
    throw new AppError(
      403,
      'Your shop registration was not approved. Please contact Saibaba agency for details.',
      'ACCOUNT_REJECTED'
    );
  }
  return auth;
}

module.exports = {
  buildSessionCookie,
  buildClearSessionCookie,
  createSession,
  destroySession,
  destroyAllUserSessions,
  getSessionFromRequest,
  verifyOrigin,
  requireCsrf,
  requireAuth,
  requireAdmin,
  requireActiveShop,
};
