import crypto from 'node:crypto';
import Busboy from 'busboy';
import { query } from './db.mjs';

const COOKIE_NAME = 'DHANIS_SESSID';
const CSRF_COOKIE = 'DHANIS_CSRF';
const IDLE_TIMEOUT_SEC = 14400; // 4 jam

function getSecret() {
  const s = process.env.SESSION_SECRET || '';
  if (s.length >= 16) return s;
  if (process.env.DATABASE_URL) {
    return crypto.createHash('sha256').update(`dhanis:${process.env.DATABASE_URL}`).digest('hex');
  }
  return 'dhanis-local-dev-fallback-secret-change-in-prod';
}

function b64urlEncode(buf) {
  return Buffer.from(buf).toString('base64url');
}

function b64urlDecode(str) {
  return Buffer.from(String(str || ''), 'base64url');
}

function signToken(payloadObj) {
  const body = b64urlEncode(JSON.stringify(payloadObj));
  const sig = crypto.createHmac('sha256', getSecret()).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifyToken(token) {
  if (!token || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expected = crypto.createHmac('sha256', getSecret()).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    return JSON.parse(b64urlDecode(body).toString('utf8'));
  } catch {
    return null;
  }
}

export function parseCookies(req) {
  const header = String(req.headers?.cookie || '');
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const k = part.slice(0, eq).trim();
    const v = decodeURIComponent(part.slice(eq + 1).trim());
    out[k] = v;
  }
  return out;
}

function appendSetCookie(res, cookieStr) {
  const prev = res.getHeader('Set-Cookie');
  if (!prev) res.setHeader('Set-Cookie', [cookieStr]);
  else if (Array.isArray(prev)) res.setHeader('Set-Cookie', [...prev, cookieStr]);
  else res.setHeader('Set-Cookie', [String(prev), cookieStr]);
}

function isSecureReq(req) {
  const proto = String(req.headers?.['x-forwarded-proto'] || '').toLowerCase();
  return proto === 'https' || process.env.VERCEL === '1';
}

export function clientIp(req) {
  const fwd = String(req.headers?.['x-forwarded-for'] || '').split(',')[0].trim();
  const real = String(req.headers?.['x-real-ip'] || '').trim();
  const ip = fwd || real || req.socket?.remoteAddress || '127.0.0.1';
  return ip.slice(0, 45);
}

export function setSecurityHeaders(res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
}

export function jsonOk(res, data, meta = null, status = 200) {
  setSecurityHeaders(res);
  const payload = { data };
  if (meta && Object.keys(meta).length > 0) payload.meta = meta;
  res.status(status).end(JSON.stringify(payload));
}

export function jsonErr(res, code, message, status = 400, details = null) {
  setSecurityHeaders(res);
  const error = { code, message };
  if (details !== null && details !== undefined) error.details = details;
  res.status(status).end(JSON.stringify({ error }));
}

export function setSessionCookie(req, res, user, csrfToken) {
  const payload = {
    id: user.id,
    email: user.email,
    role: user.role,
    role_name: user.role_name || user.role,
    full_name: user.full_name || user.email,
    phone: user.phone || '',
    organization: user.organization || '',
    csrf: csrfToken || crypto.randomBytes(32).toString('hex'),
    last: Math.floor(Date.now() / 1000),
  };
  const tok = signToken(payload);
  const sec = isSecureReq(req) ? '; Secure' : '';
  appendSetCookie(res, `${COOKIE_NAME}=${encodeURIComponent(tok)}; Path=/; HttpOnly; SameSite=Lax${sec}`);
  appendSetCookie(res, `${CSRF_COOKIE}=${encodeURIComponent(payload.csrf)}; Path=/; HttpOnly; SameSite=Lax${sec}`);
  return payload;
}

export function clearSessionCookie(req, res) {
  const sec = isSecureReq(req) ? '; Secure' : '';
  appendSetCookie(res, `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${sec}`);
}

export function readSession(req) {
  const cookies = parseCookies(req);
  const parsed = verifyToken(cookies[COOKIE_NAME]);
  if (!parsed || !parsed.id || !parsed.role) return null;
  return parsed;
}

export function ensureCsrfToken(req, res, session) {
  if (session?.csrf) return session.csrf;
  const cookies = parseCookies(req);
  if (cookies[CSRF_COOKIE] && cookies[CSRF_COOKIE].length >= 32) {
    return cookies[CSRF_COOKIE];
  }
  const csrf = crypto.randomBytes(32).toString('hex');
  const sec = isSecureReq(req) ? '; Secure' : '';
  appendSetCookie(res, `${CSRF_COOKIE}=${encodeURIComponent(csrf)}; Path=/; HttpOnly; SameSite=Lax${sec}`);
  return csrf;
}

export function verifyCsrfHeader(req, res, session) {
  const cookies = parseCookies(req);
  const expected = String(session?.csrf || cookies[CSRF_COOKIE] || '');
  const provided = String(req.headers?.['x-csrf-token'] || '');
  const a = Buffer.from(expected);
  const b = Buffer.from(provided);
  if (!expected || !provided || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    jsonErr(res, 'INVALID_CSRF_TOKEN', 'Token keamanan sesi tidak valid. Muat ulang halaman lalu coba kembali.', 403);
    return false;
  }
  return true;
}

export async function validateActiveSessionUser(req, res, session) {
  const now = Math.floor(Date.now() / 1000);
  if (session.last && now - Number(session.last) > IDLE_TIMEOUT_SEC) {
    clearSessionCookie(req, res);
    return { error: 'SESSION_EXPIRED', message: 'Sesi login Anda telah berakhir karena tidak aktif selama 4 jam. Silakan masuk kembali.' };
  }
  const r = await query('SELECT is_active, deleted_at FROM users WHERE id = $1 LIMIT 1', [session.id]);
  const row = r.rows[0];
  if (!row || row.deleted_at !== null || Number(row.is_active) !== 1) {
    clearSessionCookie(req, res);
    return { error: 'ACCOUNT_DISABLED', message: 'Akun Anda telah dinonaktifkan oleh Owner. Sesi dihentikan.' };
  }
  return null;
}

export async function requireAuthRoles(req, res, allowedRoles) {
  const session = readSession(req);
  if (!session) {
    jsonErr(res, 'UNAUTHORIZED', 'Autentikasi akun diperlukan untuk mengakses sumber daya ini.', 401);
    return null;
  }
  const activeErr = await validateActiveSessionUser(req, res, session);
  if (activeErr) {
    jsonErr(res, activeErr.error, activeErr.message, 401);
    return null;
  }
  if (!allowedRoles.includes(session.role)) {
    jsonErr(res, 'FORBIDDEN', 'Peran akun Anda tidak memiliki izin untuk mengakses sumber daya ini.', 403);
    return null;
  }
  setSessionCookie(req, res, session, session.csrf);
  return session;
}

export async function readJsonBody(req, maxBytes = 65536) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return req.body;
  }
  if (typeof req.body === 'string') {
    return JSON.parse(req.body || '{}');
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      const err = new Error('Ukuran data permintaan melebihi batas maksimal.');
      err.code = 'PAYLOAD_TOO_LARGE';
      err.status = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') throw new Error('Invalid JSON');
    return parsed;
  } catch {
    const err = new Error('Body permintaan harus berupa JSON valid.');
    err.code = 'INVALID_JSON';
    err.status = 400;
    throw err;
  }
}

export function parseMultipart(req, maxFileBytes = 5 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const fields = {};
    const files = {};
    let oversized = false;
    const bb = Busboy({
      headers: req.headers,
      limits: { fileSize: maxFileBytes, files: 3, fields: 30 },
    });
    bb.on('field', (name, val) => {
      fields[name] = val;
    });
    bb.on('file', (name, stream, info) => {
      const chunks = [];
      stream.on('data', (d) => chunks.push(d));
      stream.on('limit', () => {
        oversized = true;
      });
      stream.on('end', () => {
        files[name] = {
          filename: info.filename || 'upload.bin',
          mimeType: info.mimeType || 'application/octet-stream',
          buffer: Buffer.concat(chunks),
        };
      });
    });
    bb.on('error', reject);
    bb.on('finish', () => {
      if (oversized) {
        const err = new Error('Ukuran file melebihi batas maksimal 5 MB.');
        err.code = 'INVALID_FILE_SIZE';
        err.status = 422;
        reject(err);
        return;
      }
      resolve({ fields, files });
    });
    req.pipe(bb);
  });
}

export function detectMimeFromBytes(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 4) return '';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  if (buf.subarray(0, 4).toString('ascii') === '%PDF') return 'application/pdf';
  return '';
}
