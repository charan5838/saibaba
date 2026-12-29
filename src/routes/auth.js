'use strict';

const config = require('../config');
const { getDb, withTransaction, nextShopCode, getSetting } = require('../db');
const {
  hashPassword,
  verifyPassword,
  validateMobile,
  validateEmail,
  validateGst,
  validateText,
  validateMultilineText,
  normalizeMobile,
  RateLimiter,
} = require('../security');
const {
  createSession,
  destroySession,
  destroyAllUserSessions,
  getSessionFromRequest,
  requireAuth,
  verifyOrigin,
  buildClearSessionCookie,
} = require('../auth');
const { logAudit } = require('../audit');
const { AppError, sendJson, readJsonBody, getClientIp } = require('../utils');

const loginLimiter = new RateLimiter({ maxAttempts: 10, windowMs: 15 * 60 * 1000 });
const registerLimiter = new RateLimiter({ maxAttempts: 12, windowMs: 30 * 60 * 1000 });

async function formatAuthUser(auth) {
  const db = getDb();
  const demoSeeded = (await getSetting('is_demo_seeded', '0', db)) === '1';
  const agencyPhone = await getSetting('agency_phone', '', db);
  const base = {
    user_id: auth.userId,
    role: auth.role,
    display_name: auth.displayName,
    mobile: auth.mobile,
    email: auth.email,
    csrf_token: auth.csrfToken,
    demo_mode: demoSeeded,
    agency_phone: agencyPhone,
  };
  if (auth.role === 'shop') {
    const shopRow = await db.get(
      `SELECT id, shop_code, shop_name, owner_name, status, area, city, is_demo
       FROM shops WHERE id = $1`,
      [auth.shopId]
    );
    base.shop = shopRow || null;
  }
  return base;
}

async function handleRegister(req, res) {
  if (!verifyOrigin(req)) {
    throw new AppError(403, 'Request origin is not allowed.', 'CSRF_ORIGIN_FAILED');
  }
  const ip = getClientIp(req, config.TRUST_PROXY);
  const rate = registerLimiter.check(`reg:${ip}`);
  if (!rate.allowed) {
    throw new AppError(429, `Too many registration attempts. Please try again in ${Math.ceil(rate.retryAfterSec / 60)} minutes.`, 'RATE_LIMITED');
  }

  const body = await readJsonBody(req, config.MAX_JSON_BYTES);

  // Strictly ignore any role/status/balance/admin fields sent by client
  const shopName = validateText(body.shop_name, 'Shop name', { min: 2, max: 120 });
  const ownerName = validateText(body.owner_name, 'Owner / contact person name', { min: 2, max: 100 });
  const mobile = validateMobile(body.mobile, 'Mobile number');
  const address = validateMultilineText(body.address, 'Shop address', { required: true, max: 300 });
  const area = validateText(body.area, 'Area / locality', { min: 2, max: 80 });
  const email = validateEmail(body.email, { required: false });
  const gstNumber = validateGst(body.gst_number);
  const password = body.password;
  const confirmPassword = body.confirm_password;

  if (confirmPassword !== undefined && password !== confirmPassword) {
    throw new AppError(400, 'Passwords do not match. Please re-enter carefully.', 'VALIDATION_ERROR');
  }

  const passwordHash = hashPassword(password);
  registerLimiter.record(`reg:${ip}`);

  const db = getDb();
  const existingMobile = await db.get('SELECT id FROM users WHERE mobile = $1', [mobile]);
  if (existingMobile) {
    throw new AppError(409, 'An account with this mobile number is already registered. Please log in instead.', 'DUPLICATE_MOBILE');
  }
  if (email) {
    const existingEmail = await db.get('SELECT id FROM users WHERE email = $1', [email]);
    if (existingEmail) {
      throw new AppError(409, 'An account with this email address is already registered.', 'DUPLICATE_EMAIL');
    }
  }

  const created = await withTransaction(async (tx) => {
    const userRow = await tx.get(
      `INSERT INTO users (mobile, email, password_hash, role, display_name, is_active)
       VALUES ($1, $2, $3, 'shop', $4, TRUE)
       RETURNING id`,
      [mobile, email, passwordHash, ownerName]
    );
    const userId = userRow.id;

    const shopCode = await nextShopCode(tx);
    const shopRow = await tx.get(
      `INSERT INTO shops (
        user_id, shop_code, shop_name, owner_name, mobile, email, address, area, city, gst_number, status, is_demo
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'Mahabubabad', $9, 'pending', FALSE)
      RETURNING id`,
      [userId, shopCode, shopName, ownerName, mobile, email, address, area, gstNumber]
    );
    const shopId = shopRow.id;

    await logAudit({
      actorUserId: userId,
      actorRole: 'shop',
      actorName: ownerName,
      action: 'shop.registered',
      entityType: 'shop',
      entityId: shopId,
      summary: `New retail shop registered: ${shopName} (${shopCode}, ${area}) — pending approval`,
      details: { shop_code: shopCode, shop_name: shopName, owner_name: ownerName, mobile, area },
      ipAddress: ip,
    }, tx);

    return { userId, shopId, shopCode };
  });

  sendJson(res, 201, {
    message: 'Thank you for registering! Your shop account is pending approval by Saibaba agency. Once approved, you can log in to browse prices and place orders.',
    shop: {
      shop_code: created.shopCode,
      shop_name: shopName,
      status: 'pending',
    },
  });
}

async function handleLogin(req, res) {
  if (!verifyOrigin(req)) {
    throw new AppError(403, 'Request origin is not allowed.', 'CSRF_ORIGIN_FAILED');
  }
  const ip = getClientIp(req, config.TRUST_PROXY);
  const body = await readJsonBody(req, config.MAX_JSON_BYTES);

  const rawIdentifier = typeof body.identifier === 'string'
    ? body.identifier.trim()
    : (typeof body.mobile === 'string' ? body.mobile.trim() : (typeof body.email === 'string' ? body.email.trim() : ''));
  const password = typeof body.password === 'string' ? body.password : '';

  if (!rawIdentifier || !password) {
    throw new AppError(400, 'Please enter your mobile number (or email) and password.', 'VALIDATION_ERROR');
  }

  const isEmail = rawIdentifier.includes('@');
  const identifierKey = isEmail ? rawIdentifier.toLowerCase() : normalizeMobile(rawIdentifier);
  const rateKey = `login:${ip}:${identifierKey}`;
  const rate = loginLimiter.check(rateKey);
  if (!rate.allowed) {
    throw new AppError(
      429,
      `Too many login attempts. Please wait ${Math.ceil(rate.retryAfterSec / 60)} minute(s) and try again.`,
      'RATE_LIMITED'
    );
  }

  const db = getDb();
  const user = isEmail
    ? await db.get(
        `SELECT u.*, sh.id AS shop_id, sh.shop_code, sh.shop_name, sh.owner_name, sh.status AS shop_status
         FROM users u
         LEFT JOIN shops sh ON sh.user_id = u.id
         WHERE u.email = $1`,
        [identifierKey]
      )
    : await db.get(
        `SELECT u.*, sh.id AS shop_id, sh.shop_code, sh.shop_name, sh.owner_name, sh.status AS shop_status
         FROM users u
         LEFT JOIN shops sh ON sh.user_id = u.id
         WHERE u.mobile = $1`,
        [identifierKey]
      );

  const valid = user ? verifyPassword(password, user.password_hash) : false;
  if (!user || !valid) {
    loginLimiter.record(rateKey);
    throw new AppError(401, 'Invalid mobile number/email or password.', 'INVALID_CREDENTIALS');
  }

  if (!user.is_active) {
    throw new AppError(403, 'This account has been deactivated. Please contact Saibaba agency.', 'ACCOUNT_INACTIVE');
  }

  loginLimiter.reset(rateKey);
  await db.run('UPDATE users SET last_login_at = NOW() WHERE id = $1', [user.id]);

  const session = await createSession(req, user.id);

  const authInfo = {
    userId: user.id,
    role: user.role,
    displayName: user.display_name,
    mobile: user.mobile,
    email: user.email,
    csrfToken: session.csrfToken,
    shopId: user.shop_id || null,
  };

  sendJson(res, 200, {
    message: 'Login successful.',
    user: await formatAuthUser(authInfo),
  }, {
    'Set-Cookie': session.cookieHeader,
  });
}

async function handleLogout(req, res) {
  const auth = await getSessionFromRequest(req);
  if (auth) {
    await destroySession(auth.rawToken);
  }
  sendJson(res, 200, { message: 'You have been logged out safely.' }, {
    'Set-Cookie': buildClearSessionCookie(),
  });
}

async function handleMe(req, res) {
  const auth = await getSessionFromRequest(req);
  const db = getDb();
  const publicMeta = {
    agency_name: await getSetting('agency_name', config.AGENCY_NAME, db),
    agency_subtitle: await getSetting('agency_subtitle', config.AGENCY_SUBTITLE, db),
    agency_location: await getSetting('agency_location', config.AGENCY_LOCATION, db),
    agency_phone: await getSetting('agency_phone', '', db),
    demo_mode: (await getSetting('is_demo_seeded', '0', db)) === '1',
  };
  if (!auth) {
    sendJson(res, 200, { authenticated: false, user: null, agency: publicMeta });
    return;
  }
  sendJson(res, 200, { authenticated: true, user: await formatAuthUser(auth), agency: publicMeta });
}

async function handleChangePassword(req, res) {
  const auth = await requireAuth(req, { checkCsrf: true });
  const body = await readJsonBody(req, config.MAX_JSON_BYTES);
  const currentPassword = typeof body.current_password === 'string' ? body.current_password : '';
  const newPassword = body.new_password;
  const confirmPassword = body.confirm_password;

  if (!currentPassword) {
    throw new AppError(400, 'Please enter your current password.', 'VALIDATION_ERROR');
  }
  if (confirmPassword !== undefined && newPassword !== confirmPassword) {
    throw new AppError(400, 'New passwords do not match.', 'VALIDATION_ERROR');
  }

  const db = getDb();
  const user = await db.get('SELECT id, password_hash FROM users WHERE id = $1', [auth.userId]);
  if (!user || !verifyPassword(currentPassword, user.password_hash)) {
    throw new AppError(400, 'Your current password is incorrect.', 'INVALID_PASSWORD');
  }

  const newHash = hashPassword(newPassword);
  await withTransaction(async (tx) => {
    await tx.run(
      'UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2',
      [newHash, auth.userId]
    );
    await tx.run('DELETE FROM sessions WHERE user_id = $1 AND id != $2', [auth.userId, auth.sessionId]);

    await logAudit({
      actorUserId: auth.userId,
      actorRole: auth.role,
      actorName: auth.displayName,
      action: 'auth.password_changed',
      entityType: 'user',
      entityId: auth.userId,
      summary: `${auth.role === 'admin' ? 'Admin' : 'Shop user'} ${auth.displayName} changed password`,
      ipAddress: getClientIp(req, config.TRUST_PROXY),
    }, tx);
  });

  sendJson(res, 200, { message: 'Your password has been updated successfully.' });
}

function registerAuthRoutes(router) {
  router.add('POST', '/api/auth/register', handleRegister);
  router.add('POST', '/api/auth/login', handleLogin);
  router.add('POST', '/api/auth/logout', handleLogout);
  router.add('GET', '/api/auth/me', handleMe);
  router.add('POST', '/api/auth/change-password', handleChangePassword);
}

module.exports = { registerAuthRoutes, destroyAllUserSessions };
