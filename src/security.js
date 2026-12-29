'use strict';

const crypto = require('node:crypto');
const { AppError } = require('./utils');

// Strong scrypt parameters (Node.js default maxmem is 32MB; N=16384, r=8, p=1 uses ~16MB)
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LEN = 64;

function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 8) {
    throw new AppError(400, 'Password must be at least 8 characters long.', 'WEAK_PASSWORD');
  }
  if (password.length > 128) {
    throw new AppError(400, 'Password must be 128 characters or fewer.', 'VALIDATION_ERROR');
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, KEY_LEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: 64 * 1024 * 1024,
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt}$${derived.toString('hex')}`;
}

function verifyPassword(password, storedHash) {
  if (typeof password !== 'string' || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const N = Number.parseInt(parts[1], 10);
  const r = Number.parseInt(parts[2], 10);
  const p = Number.parseInt(parts[3], 10);
  const salt = parts[4];
  const expectedHex = parts[5];
  if (!Number.isFinite(N) || !Number.isFinite(r) || !Number.isFinite(p) || !salt || !expectedHex) {
    return false;
  }
  try {
    const expected = Buffer.from(expectedHex, 'hex');
    const derived = crypto.scryptSync(password, salt, expected.length, {
      N,
      r,
      p,
      maxmem: 64 * 1024 * 1024,
    });
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function generateToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function safeEqualStrings(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

// Validation helpers
function normalizeMobile(raw) {
  if (typeof raw !== 'string' && typeof raw !== 'number') return '';
  let digits = String(raw).replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  return digits;
}

function validateMobile(raw, label = 'Mobile number') {
  const mobile = normalizeMobile(raw);
  if (!/^[6-9]\d{9}$/.test(mobile)) {
    throw new AppError(400, `Please enter a valid 10-digit Indian ${label.toLowerCase()}.`, 'VALIDATION_ERROR');
  }
  return mobile;
}

function validateEmail(raw, { required = false } = {}) {
  const val = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (!val) {
    if (required) {
      throw new AppError(400, 'Email address is required.', 'VALIDATION_ERROR');
    }
    return null;
  }
  if (val.length > 150 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(val)) {
    throw new AppError(400, 'Please enter a valid email address.', 'VALIDATION_ERROR');
  }
  return val;
}

function validateGst(raw) {
  const val = typeof raw === 'string' ? raw.trim().toUpperCase().replace(/\s+/g, '') : '';
  if (!val) return null;
  // Standard Indian 15-character GSTIN format
  if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(val)) {
    throw new AppError(
      400,
      'Please enter a valid 15-character GST number (e.g., 36ABCDE1234F1Z5) or leave it blank.',
      'VALIDATION_ERROR'
    );
  }
  return val;
}

function validateText(raw, label, { required = true, min = 1, max = 200 } = {}) {
  const val = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : '';
  if (!val) {
    if (required) throw new AppError(400, `${label} is required.`, 'VALIDATION_ERROR');
    return null;
  }
  if (val.length < min) {
    throw new AppError(400, `${label} must be at least ${min} characters.`, 'VALIDATION_ERROR');
  }
  if (val.length > max) {
    throw new AppError(400, `${label} must be ${max} characters or fewer.`, 'VALIDATION_ERROR');
  }
  return val;
}

function validateMultilineText(raw, label, { required = false, max = 500 } = {}) {
  const val = typeof raw === 'string' ? raw.trim() : '';
  if (!val) {
    if (required) throw new AppError(400, `${label} is required.`, 'VALIDATION_ERROR');
    return null;
  }
  if (val.length > max) {
    throw new AppError(400, `${label} must be ${max} characters or fewer.`, 'VALIDATION_ERROR');
  }
  return val;
}

// Simple in-memory sliding-window rate limiter
class RateLimiter {
  constructor({ maxAttempts = 10, windowMs = 15 * 60 * 1000 } = {}) {
    this.maxAttempts = maxAttempts;
    this.windowMs = windowMs;
    this.hits = new Map();
  }

  check(key) {
    const now = Date.now();
    const list = (this.hits.get(key) || []).filter((ts) => now - ts < this.windowMs);
    if (list.length >= this.maxAttempts) {
      const retryAfterSec = Math.ceil((this.windowMs - (now - list[0])) / 1000);
      return { allowed: false, retryAfterSec };
    }
    this.hits.set(key, list);
    return { allowed: true, retryAfterSec: 0 };
  }

  record(key) {
    const now = Date.now();
    const list = (this.hits.get(key) || []).filter((ts) => now - ts < this.windowMs);
    list.push(now);
    this.hits.set(key, list);
    if (this.hits.size > 5000) {
      for (const [k, v] of this.hits.entries()) {
        if (v.every((ts) => now - ts >= this.windowMs)) {
          this.hits.delete(k);
        }
      }
    }
  }

  reset(key) {
    this.hits.delete(key);
  }
}

module.exports = {
  hashPassword,
  verifyPassword,
  generateToken,
  sha256,
  safeEqualStrings,
  normalizeMobile,
  validateMobile,
  validateEmail,
  validateGst,
  validateText,
  validateMultilineText,
  RateLimiter,
};
