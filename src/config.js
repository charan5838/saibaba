'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

loadEnvFile(path.join(ROOT_DIR, '.env'));

function parseBool(val, fallback = false) {
  if (val === undefined || val === '') return fallback;
  return String(val).toLowerCase() === 'true' || val === '1';
}

const rawDbPath = process.env.DB_PATH || './data/saibaba.db';
const DB_PATH = path.isAbsolute(rawDbPath) ? rawDbPath : path.resolve(ROOT_DIR, rawDbPath);
const DATABASE_URL = (process.env.DATABASE_URL || '').trim();

module.exports = {
  ROOT_DIR,
  PUBLIC_DIR: path.join(ROOT_DIR, 'public'),
  SCHEMA_PATH: path.join(ROOT_DIR, 'db', 'schema.sql'),
  PG_SCHEMA_PATH: path.join(ROOT_DIR, 'db', 'schema.postgres.sql'),
  PORT: Math.max(1, Math.min(65535, Number.parseInt(process.env.PORT || '3000', 10) || 3000)),
  HOST: process.env.HOST || '127.0.0.1',
  DB_PATH,
  DATABASE_URL,
  SESSION_COOKIE_NAME: 'saibaba_sid',
  SESSION_TTL_HOURS: Math.max(1, Math.min(720, Number.parseInt(process.env.SESSION_TTL_HOURS || '72', 10) || 72)),
  COOKIE_SECURE: parseBool(process.env.COOKIE_SECURE, false),
  TRUST_PROXY: parseBool(process.env.TRUST_PROXY, false),
  ALLOWED_ORIGIN: (process.env.ALLOWED_ORIGIN || '').trim(),
  MAX_JSON_BYTES: 1024 * 1024, // 1 MB
  AGENCY_NAME: 'Saibaba',
  AGENCY_SUBTITLE: 'Astral Adhesives Wholesale Agency',
  AGENCY_LOCATION: 'Mahabubabad',
};
