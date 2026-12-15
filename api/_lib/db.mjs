import crypto from 'node:crypto';
import pg from 'pg';

let cachedPool = null;

export function getPool() {
  if (cachedPool) return cachedPool;
  const connectionString = process.env.DATABASE_URL || process.env.POSTGRES_URL || '';
  if (!connectionString) {
    throw new Error('DATABASE_URL belum dikonfigurasi pada environment Vercel.');
  }
  cachedPool = new pg.Pool({
    connectionString,
    ssl: { rejectUnauthorized: false },
    max: 5,
    idleTimeoutMillis: 15000,
    connectionTimeoutMillis: 10000,
  });
  return cachedPool;
}

export async function query(text, params = []) {
  return getPool().query(text, params);
}

export async function withTx(fn) {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export function uuidv4() {
  return crypto.randomUUID();
}

export function decodeJsonCol(raw, fallback = []) {
  if (raw === null || raw === undefined || raw === '') return fallback;
  if (typeof raw !== 'string') return raw;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : fallback;
  } catch {
    return fallback;
  }
}

export function fmtDate(val) {
  if (!val) return '';
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  const s = String(val);
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : s;
}

export function fmtDateTime(val) {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString().replace('T', ' ').slice(0, 19);
  const s = String(val);
  return s.replace('T', ' ').slice(0, 19);
}

const ALLOWED_DOC_TARGETS = {
  bookings: 'booking_code',
  quotations: 'quotation_number',
  rental_orders: 'order_number',
  invoices: 'invoice_number',
  payments_code: 'payment_code',
  payments_rcp: 'receipt_number',
};

export async function nextDocNumber(client, table, column, prefix) {
  const key = table === 'payments' ? (column === 'receipt_number' ? 'payments_rcp' : 'payments_code') : table;
  if (!ALLOWED_DOC_TARGETS[key] || ALLOWED_DOC_TARGETS[key] !== column) {
    throw new Error(`Invalid doc number target: ${table}.${column}`);
  }
  const now = new Date();
  const ym = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;
  const monthPrefix = `${prefix}-${ym}-`;
  const res = await client.query(
    `SELECT COALESCE(MAX(CASE WHEN SPLIT_PART(${column}, '-', 3) ~ '^[0-9]+$' THEN SPLIT_PART(${column}, '-', 3)::INT ELSE 0 END), 0) AS max_seq
     FROM ${table}
     WHERE ${column} LIKE $1`,
    [`${monthPrefix}%`]
  );
  const seq = Number(res.rows[0]?.max_seq || 0) + 1;
  let candidate = `${monthPrefix}${String(seq).padStart(3, '0')}`;
  const exists = await client.query(`SELECT 1 FROM ${table} WHERE ${column} = $1 LIMIT 1`, [candidate]);
  if (exists.rowCount > 0) {
    candidate = `${monthPrefix}${String(seq).padStart(3, '0')}${Math.floor(10 + Math.random() * 89)}`;
  }
  return candidate;
}

export async function writeAuditLog(clientOrPool, actor, action, entityType, entityId, oldValues = null, newValues = null, ipAddress = '127.0.0.1') {
  await clientOrPool.query(
    `INSERT INTO audit_logs (actor_user_id, actor_role, action, entity_type, entity_id, old_values_json, new_values_json, ip_address)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      actor?.id || null,
      actor?.role || 'customer',
      action,
      entityType,
      String(entityId || '').slice(0, 64),
      oldValues !== null ? JSON.stringify(oldValues) : null,
      newValues !== null ? JSON.stringify(newValues) : null,
      String(ipAddress || '127.0.0.1').slice(0, 45),
    ]
  );
}

function rateLimitKey(bucket, identifier) {
  const hash = crypto.createHash('sha256').update(String(identifier || '127.0.0.1').toLowerCase()).digest('hex');
  return `${bucket}:${hash}`.slice(0, 128);
}

export async function checkRateLimit(bucket, maxHits, identifier) {
  const key = rateLimitKey(bucket, identifier);
  const now = Math.floor(Date.now() / 1000);
  try {
    const r = await query('SELECT hit_count, window_reset_at FROM api_rate_limits WHERE rate_key = $1 LIMIT 1', [key]);
    const row = r.rows[0];
    if (row && Number(row.window_reset_at) > now && Number(row.hit_count) >= maxHits) {
      return Math.max(1, Number(row.window_reset_at) - now);
    }
  } catch {
    // Allow if table unavailable.
  }
  return 0;
}

export async function recordRateLimitHit(bucket, windowSec, identifier) {
  const key = rateLimitKey(bucket, identifier);
  const now = Math.floor(Date.now() / 1000);
  const resetAt = now + Math.max(10, windowSec);
  try {
    await query(
      `INSERT INTO api_rate_limits (rate_key, hit_count, window_reset_at)
       VALUES ($1, 1, $2)
       ON CONFLICT (rate_key) DO UPDATE SET
         hit_count = CASE WHEN api_rate_limits.window_reset_at <= $3 THEN 1 ELSE api_rate_limits.hit_count + 1 END,
         window_reset_at = CASE WHEN api_rate_limits.window_reset_at <= $3 THEN $2 ELSE api_rate_limits.window_reset_at END,
         updated_at = NOW()`,
      [key, resetAt, now]
    );
  } catch {
    // Non-blocking.
  }
}

export async function clearRateLimit(bucket, identifier) {
  const key = rateLimitKey(bucket, identifier);
  try {
    await query('DELETE FROM api_rate_limits WHERE rate_key = $1', [key]);
  } catch {
    // Non-blocking.
  }
}
