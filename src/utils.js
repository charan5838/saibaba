'use strict';

class AppError extends Error {
  constructor(status, message, code = 'ERROR', details = undefined) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Pragma': 'no-cache',
    ...extraHeaders,
  });
  res.end(body);
}

function sendError(res, err) {
  if (err instanceof AppError) {
    const payload = { error: err.message, code: err.code };
    if (err.details) payload.details = err.details;
    sendJson(res, err.status, payload);
    return;
  }
  console.error('[Server Error]', err);
  sendJson(res, 500, {
    error: 'Something went wrong on our side. Please try again.',
    code: 'INTERNAL_ERROR',
  });
}

function readJsonBody(req, maxBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let finished = false;

    req.on('data', (chunk) => {
      if (finished) return;
      total += chunk.length;
      if (total > maxBytes) {
        finished = true;
        reject(new AppError(413, 'Request is too large.', 'PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (finished) return;
      finished = true;
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(raw);
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject(new AppError(400, 'Please send a valid JSON object.', 'INVALID_JSON'));
          return;
        }
        resolve(parsed);
      } catch {
        reject(new AppError(400, 'Invalid request format. Please try again.', 'INVALID_JSON'));
      }
    });

    req.on('error', () => {
      if (!finished) {
        finished = true;
        reject(new AppError(400, 'Failed to read request body.', 'READ_ERROR'));
      }
    });
  });
}

function parseCookies(cookieHeader) {
  const result = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

function getClientIp(req, trustProxy = false) {
  if (trustProxy) {
    const xff = req.headers['x-forwarded-for'];
    if (typeof xff === 'string' && xff.trim()) {
      return xff.split(',')[0].trim();
    }
  }
  return req.socket?.remoteAddress || 'unknown';
}

function toIntId(value, label = 'ID') {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) {
    throw new AppError(400, `Invalid ${label}.`, 'INVALID_ID');
  }
  return n;
}

function parseRupeesToPaise(input, { allowNegative = false, allowZero = true, label = 'Amount' } = {}) {
  if (input === undefined || input === null || input === '') {
    if (allowZero) return 0;
    throw new AppError(400, `${label} is required.`, 'VALIDATION_ERROR');
  }
  const str = String(input).replace(/,/g, '').trim();
  if (!/^-?\d+(\.\d{1,2})?$/.test(str)) {
    throw new AppError(400, `${label} must be a valid amount (up to 2 decimal places).`, 'VALIDATION_ERROR');
  }
  const num = Number(str);
  if (!Number.isFinite(num)) {
    throw new AppError(400, `${label} is invalid.`, 'VALIDATION_ERROR');
  }
  const paise = Math.round(num * 100);
  if (Math.abs(paise) > 999_999_999_00) {
    throw new AppError(400, `${label} exceeds the maximum allowed value.`, 'VALIDATION_ERROR');
  }
  if (!allowNegative && paise < 0) {
    throw new AppError(400, `${label} cannot be negative.`, 'VALIDATION_ERROR');
  }
  if (!allowZero && paise === 0) {
    throw new AppError(400, `${label} must be greater than zero.`, 'VALIDATION_ERROR');
  }
  return paise;
}

function paiseToRupees(paise) {
  return Number((Number(paise || 0) / 100).toFixed(2));
}

function parsePagination(urlObj, defaultLimit = 50, maxLimit = 200) {
  const pageRaw = Number.parseInt(urlObj.searchParams.get('page') || '1', 10);
  const limitRaw = Number.parseInt(urlObj.searchParams.get('limit') || String(defaultLimit), 10);
  const page = Number.isFinite(pageRaw) && pageRaw > 0 ? pageRaw : 1;
  const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, maxLimit) : defaultLimit;
  const offset = (page - 1) * limit;
  return { page, limit, offset };
}

function todayIsoDate() {
  const now = new Date();
  const offsetMs = 5.5 * 60 * 60 * 1000; // IST (Mahabubabad, Telangana)
  return new Date(now.getTime() + offsetMs).toISOString().slice(0, 10);
}

function isValidIsoDate(str) {
  if (typeof str !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(str)) return false;
  const d = new Date(`${str}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === str;
}

function escapeCsvCell(value) {
  if (value === null || value === undefined) return '';
  let str = String(value);
  // Prevent CSV formula injection in Excel / Google Sheets
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function buildCsv(headers, rows) {
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(','));
  }
  return '\uFEFF' + lines.join('\r\n'); // UTF-8 BOM for clean Excel INR symbol support
}

module.exports = {
  AppError,
  sendJson,
  sendError,
  readJsonBody,
  parseCookies,
  getClientIp,
  toIntId,
  parseRupeesToPaise,
  paiseToRupees,
  parsePagination,
  todayIsoDate,
  isValidIsoDate,
  escapeCsvCell,
  buildCsv,
};
