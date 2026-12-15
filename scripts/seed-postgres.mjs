import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const out = {};
  for (const rawLine of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

const localEnv = loadEnvFile(path.join(ROOT, '.env.local'));
const connectionString =
  process.env.DATABASE_URL ||
  process.env.POSTGRES_URL ||
  localEnv.DATABASE_URL ||
  localEnv.POSTGRES_URL ||
  '';

if (!connectionString) {
  console.error('ERROR: DATABASE_URL / POSTGRES_URL tidak ditemukan.');
  process.exit(1);
}

const pool = new pg.Pool({
  connectionString,
  ssl: { rejectUnauthorized: false },
  max: 2,
});

function extractInsertBlocks(sql) {
  const blocks = [];
  const re = /INSERT\s+IGNORE\s+INTO\s+`?(\w+)`?\s*\(([\s\S]*?)\)\s*VALUES\s*([\s\S]*?);/gi;
  let m;
  while ((m = re.exec(sql)) !== null) {
    const table = m[1];
    const cols = m[2].replace(/`/g, '');
    const values = m[3].replace(/\\"/g, '"').replace(/\\'/g, "''");
    blocks.push(`INSERT INTO ${table} (${cols}) VALUES ${values} ON CONFLICT DO NOTHING;`);
  }
  return blocks;
}

async function main() {
  const client = await pool.connect();
  try {
    const schemaSql = fs.readFileSync(path.join(ROOT, 'database', 'postgres_schema.sql'), 'utf8');
    await client.query(schemaSql);
    console.log('[OK] Schema PostgreSQL diterapkan.');

    const seedSql = fs.readFileSync(path.join(ROOT, 'database', 'seed.sql'), 'utf8');
    const blocks = extractInsertBlocks(seedSql);
    await client.query('BEGIN');
    for (const stmt of blocks) {
      await client.query(stmt);
    }

    // Advance serial sequences past explicit seed IDs
    await client.query(`SELECT setval(pg_get_serial_sequence('roles', 'id'), COALESCE((SELECT MAX(id) FROM roles), 1), true);`);
    await client.query(`SELECT setval(pg_get_serial_sequence('equipment_categories', 'id'), COALESCE((SELECT MAX(id) FROM equipment_categories), 1), true);`);

    // Seed authenticated accounts matching scripts/seed-auth-users.php
    const defaultPass = process.env.SEED_DEFAULT_PASSWORD || 'DhanisLocal#2026';
    const hash = bcrypt.hashSync(defaultPass, 10);
    const accounts = [
      {
        id: '019a2f00-9000-7000-8000-000000000001',
        email: 'owner@dhanispro.local',
        phone: '085642760440',
        roleId: 1,
        roleCode: 'owner',
        fullName: 'Dhanis Pratama',
        jobFunction: 'Owner & Operational Director',
      },
      {
        id: '019a2f00-9000-7000-8000-000000000002',
        email: 'admin@dhanispro.local',
        phone: '085642760441',
        roleId: 2,
        roleCode: 'admin',
        fullName: 'Raka Wijaya',
        jobFunction: 'Administrator CS & Administrasi',
      },
      {
        id: '019a2f00-9000-7000-8000-000000000003',
        email: 'staff@dhanispro.local',
        phone: '085642760442',
        roleId: 3,
        roleCode: 'staff',
        fullName: 'Budi Santoso',
        jobFunction: 'Staff Gudang & Kru Lapangan',
      },
      {
        id: '019a2f00-9000-7000-8000-000000000004',
        email: 'customer@dhanispro.local',
        phone: '081200001111',
        roleId: 4,
        roleCode: 'customer',
        fullName: 'Nadia Kusuma',
        organization: 'Panitia Event Yogyakarta',
      },
    ];

    for (const acc of accounts) {
      await client.query(
        `INSERT INTO users (id, email, phone, password_hash, role_id, is_active)
         VALUES ($1, $2, $3, $4, $5, 1)
         ON CONFLICT (email) DO NOTHING`,
        [acc.id, acc.email, acc.phone, hash, acc.roleId]
      );
      const uRow = await client.query(`SELECT id FROM users WHERE email = $1 LIMIT 1`, [acc.email]);
      const uid = uRow.rows[0].id;
      if (acc.roleCode === 'customer') {
        const cExists = await client.query(`SELECT 1 FROM customers WHERE user_id = $1 LIMIT 1`, [uid]);
        if (cExists.rowCount === 0) {
          await client.query(
            `INSERT INTO customers (id, user_id, full_name, organization_name, whatsapp_number, email, status)
             VALUES ($1, $2, $3, $4, $5, $6, 'Active')
             ON CONFLICT (id) DO NOTHING`,
            ['019a2f00-2222-7000-8000-000000000004', uid, acc.fullName, acc.organization, acc.phone, acc.email]
          );
        }
      } else {
        await client.query(
          `INSERT INTO staff (id, user_id, full_name, job_function, phone, is_active)
           VALUES ($1, $2, $3, $4, $5, 1)
           ON CONFLICT (user_id) DO NOTHING`,
          [`019a2f00-9100-7000-8000-00000000000${acc.roleId}`, uid, acc.fullName, acc.jobFunction, acc.phone]
        );
      }
    }

    await client.query('COMMIT');

    const counts = await client.query(`
      SELECT
        (SELECT COUNT(*)::int FROM roles) AS roles,
        (SELECT COUNT(*)::int FROM equipment_categories) AS categories,
        (SELECT COUNT(*)::int FROM equipment WHERE deleted_at IS NULL) AS equipment,
        (SELECT COUNT(*)::int FROM users WHERE deleted_at IS NULL) AS users,
        (SELECT COUNT(*)::int FROM bookings WHERE deleted_at IS NULL) AS bookings,
        (SELECT COUNT(*)::int FROM invoices) AS invoices,
        (SELECT COUNT(*)::int FROM payments) AS payments
    `);
    console.log('[OK] Neon Postgres seeded:', JSON.stringify(counts.rows[0]));
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('[FAIL] Seed error:', err.message);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

main();
