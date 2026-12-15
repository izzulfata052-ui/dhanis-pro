import bcrypt from 'bcryptjs';
import {
  query,
  withTx,
  uuidv4,
  decodeJsonCol,
  fmtDate,
  fmtDateTime,
  nextDocNumber,
  writeAuditLog,
  checkRateLimit,
  recordRateLimitHit,
  clearRateLimit,
} from './db.mjs';
import {
  jsonOk,
  jsonErr,
  clientIp,
  readSession,
  ensureCsrfToken,
  setSessionCookie,
  clearSessionCookie,
  validateActiveSessionUser,
  requireAuthRoles,
  verifyCsrfHeader,
  readJsonBody,
  parseMultipart,
  detectMimeFromBytes,
} from './auth.mjs';

const DUMMY_BCRYPT = '$2a$10$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVWXYZ01234';
const ALLOWED_IMG_MIMES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const ALLOWED_PROOF_MIMES = { ...ALLOWED_IMG_MIMES, 'application/pdf': 'pdf' };

function todayIso() {
  return new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

function addDaysIso(days) {
  return new Date(Date.now() + 7 * 3600 * 1000 + days * 86400000).toISOString().slice(0, 10);
}

function daysBetween(startStr, endStr) {
  const s = Date.parse(`${startStr}T00:00:00Z`);
  const e = Date.parse(`${endStr}T00:00:00Z`);
  if (!Number.isFinite(s) || !Number.isFinite(e) || e < s) return 1;
  return Math.max(1, Math.min(30, Math.round((e - s) / 86400000) + 1));
}

async function saveUploadedFile(clientOrPool, file, bucket, allowedMap) {
  if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
    const err = new Error('File unggahan kosong atau tidak ditemukan.');
    err.code = 'MISSING_FILE';
    err.status = 422;
    throw err;
  }
  if (file.buffer.length > 5 * 1024 * 1024) {
    const err = new Error('Ukuran file harus antara 1 byte sampai 5 MB.');
    err.code = 'INVALID_FILE_SIZE';
    err.status = 422;
    throw err;
  }
  const mime = detectMimeFromBytes(file.buffer);
  if (!allowedMap[mime]) {
    const err = new Error('Format file tidak valid atau tidak diizinkan (gunakan JPG, PNG, WebP' + (allowedMap['application/pdf'] ? ', atau PDF).' : ').'));
    err.code = bucket === 'payment_proof' ? 'INVALID_PROOF_FILE' : 'INVALID_IMAGE_FILE';
    err.status = 422;
    throw err;
  }
  const id = `${uuidv4()}.${allowedMap[mime]}`;
  const safeName = String(file.filename || id).replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120);
  await clientOrPool.query(
    `INSERT INTO uploaded_files (id, bucket, mime_type, filename, data) VALUES ($1, $2, $3, $4, $5)`,
    [id, bucket, mime, safeName, file.buffer]
  );
  return { id, mime, url: `./api/v1/files/${encodeURIComponent(id)}` };
}

async function fetchBookingItemsMap(bookingIds) {
  if (!bookingIds.length) return new Map();
  const r = await query(
    `SELECT bi.booking_id, bi.equipment_id, bi.custom_item_name, bi.requested_qty, bi.duration_units,
            e.slug, e.sku, e.name AS equipment_name, e.unit_price, e.price_unit
     FROM booking_items bi
     LEFT JOIN equipment e ON e.id = bi.equipment_id
     WHERE bi.booking_id = ANY($1::char(36)[])`,
    [bookingIds]
  );
  const map = new Map();
  for (const row of r.rows) {
    const bid = String(row.booking_id).trim();
    if (!map.has(bid)) map.set(bid, []);
    map.get(bid).push({
      equipmentId: row.slug || row.equipment_id || 'custom',
      dbEquipmentId: row.equipment_id,
      sku: row.sku || 'CUSTOM',
      name: row.equipment_name || row.custom_item_name || 'Perlengkapan Event',
      qty: Number(row.requested_qty || 1),
      duration: Number(row.duration_units || 1),
      unitPrice: Number(row.unit_price || 0),
      priceUnit: row.price_unit || 'per event / hari',
    });
  }
  return map;
}

async function fetchEquipmentList(includeDrafts = true, hidePrices = false) {
  const where = includeDrafts ? 'e.deleted_at IS NULL' : "e.publish_status = 'Published' AND e.deleted_at IS NULL";
  const r = await query(
    `SELECT e.*, c.slug AS category_slug, c.code AS category_code, c.name AS category_label
     FROM equipment e
     INNER JOIN equipment_categories c ON c.id = e.category_id
     WHERE ${where}
     ORDER BY c.sort_order ASC, e.name ASC`
  );
  return r.rows.map((row) => ({
    id: row.slug,
    dbId: row.id,
    slug: row.slug,
    sku: row.sku,
    category: row.category_slug,
    categoryCode: row.category_code,
    categoryLabel: row.category_label,
    name: row.name,
    brand: row.brand || '',
    model: row.model || '',
    shortDesc: row.description || '',
    specs: decodeJsonCol(row.specs_json, []),
    inclusions: decodeJsonCol(row.inclusions_json, []),
    idealFor: decodeJsonCol(row.ideal_for_json, []),
    images: decodeJsonCol(row.image_urls_json, []),
    unitPrice: hidePrices ? 0 : Number(row.unit_price || 0),
    priceUnit: row.price_unit,
    showPrice: hidePrices ? false : Boolean(Number(row.show_price)),
    totalUnits: Number(row.total_units || 0),
    maintenanceUnits: Number(row.maintenance_units || 0),
    damagedUnits: Number(row.damaged_units || 0),
    bufferUnits: Number(row.buffer_units || 0),
    publishStatus: row.publish_status,
    dataOrigin: row.data_origin || '',
  }));
}

async function formatBookings(rows, hidePrices = false) {
  const ids = rows.map((r) => String(r.id).trim());
  const itemsMap = await fetchBookingItemsMap(ids);
  return rows.map((r) => {
    const bid = String(r.id).trim();
    let items = itemsMap.get(bid) || [];
    if (hidePrices) items = items.map((it) => ({ ...it, unitPrice: 0 }));
    return {
      id: r.booking_code,
      dbId: bid,
      booking_code: r.booking_code,
      customer_id: r.customer_id || null,
      customerName: r.customer_name || 'Pelanggan',
      customer_name: r.customer_name || 'Pelanggan',
      organization: r.organization_name || 'Individu',
      organization_name: r.organization_name || 'Individu',
      whatsapp: r.whatsapp_number || '',
      whatsapp_number: r.whatsapp_number || '',
      email: r.customer_email || '',
      eventType: r.event_type || 'Acara Event',
      event_type: r.event_type || 'Acara Event',
      eventName: r.event_name || r.event_type || 'Acara Event',
      event_name: r.event_name || r.event_type || 'Acara Event',
      startDate: fmtDate(r.start_date),
      start_date: fmtDate(r.start_date),
      endDate: fmtDate(r.end_date || r.start_date),
      end_date: fmtDate(r.end_date || r.start_date),
      eventTime: r.event_time || '-',
      venue: r.venue_address,
      venue_address: r.venue_address,
      venueType: r.venue_type || 'Outdoor',
      venue_type: r.venue_type || 'Outdoor',
      guests: Number(r.estimated_guests || 0),
      estimated_guests: Number(r.estimated_guests || 0),
      powerWatt: Number(r.available_power_watt || 0),
      available_power_watt: Number(r.available_power_watt || 0),
      notes: r.notes || '',
      status: r.status || 'Submitted',
      rejectionReason: r.rejection_or_cancel_reason || '',
      assignedStaffId: r.assigned_staff_id || null,
      assignedStaffName: r.assigned_staff_name || '',
      source: r.source || 'WebForm',
      created_at: fmtDateTime(r.created_at),
      item_count: items.length,
      items,
      syncedToDb: true,
      timeline: [{
        at: fmtDateTime(r.created_at) || fmtDateTime(new Date()),
        actor: 'Database',
        status: r.status || 'Submitted',
        note: 'Tercatat di Neon Postgres',
      }],
    };
  });
}

function formatQuotations(rows) {
  return rows.map((r) => ({
    id: r.id,
    number: r.quotation_number,
    bookingId: r.booking_code,
    bookingDbId: r.booking_id,
    customerName: r.customer_name || 'Pelanggan',
    organization: r.organization_name || 'Individu',
    whatsapp: r.whatsapp_number || '',
    eventName: r.event_name || r.event_type || '',
    startDate: fmtDate(r.start_date),
    endDate: fmtDate(r.end_date),
    version: Number(r.version_no || 1),
    items: decodeJsonCol(r.items_snapshot_json, []),
    subtotal: Number(r.subtotal || 0),
    additionalFees: decodeJsonCol(r.additional_fees_json, []),
    discount: Number(r.discount_amount || 0),
    discountReason: r.discount_reason || '',
    grandTotal: Number(r.grand_total || 0),
    dpPercent: Number(r.dp_percentage || 40),
    validUntil: fmtDate(r.valid_until),
    terms: r.terms_text || '',
    status: r.status,
    approvedAt: fmtDateTime(r.approved_at),
    createdAt: fmtDateTime(r.created_at),
  }));
}

async function formatRentalOrders(rows, hidePrices = false) {
  if (!rows.length) return [];
  const roIds = rows.map((r) => String(r.id).trim());
  const [itRes, avRes] = await Promise.all([
    query(
      `SELECT roi.*, e.slug
       FROM rental_order_items roi
       LEFT JOIN equipment e ON e.id = roi.equipment_id
       WHERE roi.rental_order_id = ANY($1::char(36)[])`,
      [roIds]
    ),
    query(
      `SELECT ea.*, e.slug, e.sku, e.name AS equipment_name
       FROM equipment_availability ea
       LEFT JOIN equipment e ON e.id = ea.equipment_id
       WHERE ea.rental_order_id = ANY($1::char(36)[])`,
      [roIds]
    ),
  ]);
  const itemsByRo = new Map();
  for (const it of itRes.rows) {
    const k = String(it.rental_order_id).trim();
    if (!itemsByRo.has(k)) itemsByRo.set(k, []);
    itemsByRo.get(k).push({
      id: it.id,
      equipmentId: it.slug || it.equipment_id,
      dbEquipmentId: it.equipment_id,
      sku: it.sku_snapshot,
      name: it.name_snapshot,
      qty: Number(it.qty || 1),
      duration: Number(it.duration_units || 1),
      unitPrice: hidePrices ? 0 : Number(it.unit_price_snapshot || 0),
      lineSubtotal: hidePrices ? 0 : Number(it.line_subtotal || 0),
      dispatchedQty: Number(it.dispatched_qty || 0),
      returnedQty: Number(it.returned_qty || 0),
      returnCondition: it.return_condition,
    });
  }
  const availByRo = new Map();
  for (const av of avRes.rows) {
    const k = String(av.rental_order_id).trim();
    if (!availByRo.has(k)) availByRo.set(k, []);
    availByRo.get(k).push({
      equipmentId: av.slug || av.equipment_id,
      sku: av.sku || '',
      name: av.equipment_name || '',
      startDate: fmtDate(av.start_date),
      endDate: fmtDate(av.end_date),
      qty: Number(av.allocated_qty || 0),
      status: av.allocation_status,
    });
  }
  return rows.map((r) => {
    const k = String(r.id).trim();
    const roItems = itemsByRo.get(k) || [];
    const returnConditions = {};
    for (const it of roItems) {
      if (it.returnCondition) returnConditions[it.equipmentId] = it.returnCondition;
    }
    return {
      id: k,
      orderNumber: r.order_number,
      bookingId: r.booking_code,
      quotationNumber: r.quotation_number || null,
      customerName: r.customer_name || 'Pelanggan',
      organization: r.organization_name || 'Individu',
      whatsapp: r.whatsapp_number || '',
      eventName: r.event_name || '',
      eventType: r.event_type || '',
      startDate: fmtDate(r.start_date),
      endDate: fmtDate(r.end_date || r.start_date),
      eventTime: r.event_time || '-',
      venue: r.venue_address || '',
      venueType: r.venue_type || 'Outdoor',
      status: r.status,
      subtotal: hidePrices ? 0 : Number(r.subtotal || 0),
      additionalFeesTotal: hidePrices ? 0 : Number(r.additional_fees_total || 0),
      discount: hidePrices ? 0 : Number(r.discount_amount || 0),
      grandTotal: hidePrices ? 0 : Number(r.grand_total || 0),
      confirmedAt: fmtDateTime(r.confirmed_at),
      prepChecked: decodeJsonCol(r.prep_checked_json, []),
      dispatchedAt: fmtDateTime(r.dispatched_at),
      returnedAt: fmtDateTime(r.returned_at),
      items: roItems,
      allocations: availByRo.get(k) || [],
      returnConditions,
    };
  });
}

function formatInvoices(rows) {
  return rows.map((r) => ({
    id: r.id,
    number: r.invoice_number,
    orderNumber: r.order_number,
    bookingId: r.booking_code,
    customerName: r.customer_name || 'Pelanggan',
    organization: r.organization_name || 'Individu',
    whatsapp: r.whatsapp_number || '',
    eventName: r.event_name || '',
    type: r.invoice_type,
    totalAmount: Number(r.total_amount || 0),
    dpRequired: Number(r.dp_required_amount || 0),
    verifiedPaid: Number(r.verified_paid_amount || 0),
    remainingAmount: Number(r.remaining_amount || 0),
    paymentStatus: r.payment_status,
    dueDate: fmtDate(r.due_date),
    issuedAt: fmtDateTime(r.issued_at),
  }));
}

function formatPayments(rows) {
  return rows.map((r) => {
    const hasProof = Boolean(r.proof_file_url);
    return {
      id: r.id,
      code: r.payment_code,
      receiptNumber: r.receipt_number,
      invoiceNumber: r.invoice_number,
      orderNumber: r.order_number || '',
      bookingId: r.booking_code || '',
      customerName: r.customer_name || 'Pelanggan',
      stage: r.payment_stage,
      amount: Number(r.amount || 0),
      date: fmtDate(r.payment_date),
      method: r.payment_method,
      reference: r.reference_no,
      hasProof,
      proofUrl: hasProof ? `./api/v1/payments/${encodeURIComponent(r.payment_code)}/proof` : null,
      status: r.verification_status,
      verifiedAt: fmtDateTime(r.verified_at),
      note: r.notes || '',
    };
  });
}

async function recalcInvoiceTotals(client, invoiceId) {
  const invRes = await client.query('SELECT id, total_amount FROM invoices WHERE id = $1 FOR UPDATE', [invoiceId]);
  const inv = invRes.rows[0];
  if (!inv) {
    const err = new Error('Invoice tidak ditemukan.');
    err.code = 'INVOICE_NOT_FOUND';
    err.status = 404;
    throw err;
  }
  const sumRes = await client.query(
    `SELECT COALESCE(SUM(amount), 0) AS total FROM payments WHERE invoice_id = $1 AND verification_status = 'Verified'`,
    [invoiceId]
  );
  const verifiedPaid = Number(sumRes.rows[0]?.total || 0);
  const total = Number(inv.total_amount || 0);
  const remaining = Math.max(0, total - verifiedPaid);
  const status = verifiedPaid <= 0 ? 'Unpaid' : remaining <= 0.01 ? 'Paid' : 'Partially Paid';
  await client.query(
    `UPDATE invoices SET verified_paid_amount = $1, remaining_amount = $2, payment_status = $3 WHERE id = $4`,
    [verifiedPaid, remaining, status, invoiceId]
  );
  return { verifiedPaid, remainingAmount: remaining, paymentStatus: status };
}

export async function handleHealth(req, res) {
  const r = await query(`SELECT COUNT(*)::int AS cnt FROM equipment WHERE publish_status = 'Published' AND deleted_at IS NULL`);
  return jsonOk(res, {
    app: 'DhanisPro',
    status: 'ok',
    runtime: 'vercel-node-postgres',
    timezone: 'Asia/Jakarta',
    published_products: Number(r.rows[0]?.cnt || 0),
    ai_llm_configured: Boolean(process.env.GEMINI_API_KEY || process.env.AI_API_KEY),
    ai_model: process.env.GEMINI_MODEL || 'gemini-2.5-flash-lite',
    timestamp: new Date().toISOString(),
  });
}

export async function handleAuthMe(req, res) {
  let session = readSession(req);
  if (session) {
    const err = await validateActiveSessionUser(req, res, session);
    if (err) {
      const csrf = ensureCsrfToken(req, res, null);
      return jsonOk(res, { authenticated: false, user: null, csrf_token: csrf, reason: err.error });
    }
    const { csrf, last, ...user } = session;
    return jsonOk(res, { authenticated: true, user, csrf_token: csrf });
  }
  const csrf = ensureCsrfToken(req, res, null);
  return jsonOk(res, { authenticated: false, user: null, csrf_token: csrf });
}

export async function handleLogin(req, res) {
  const body = await readJsonBody(req, 8192);
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !password) {
    return jsonErr(res, 'INVALID_CREDENTIALS', 'Email dan kata sandi wajib diisi dengan format yang benar.', 422);
  }
  const ip = clientIp(req);
  const retryAfter = await checkRateLimit('login_fail', 8, ip);
  if (retryAfter > 0) {
    res.setHeader('Retry-After', String(retryAfter));
    return jsonErr(res, 'RATE_LIMIT_EXCEEDED', `Terlalu banyak permintaan dalam waktu singkat. Coba lagi dalam ${retryAfter} detik.`, 429, { retry_after_seconds: retryAfter });
  }

  const r = await query(
    `SELECT u.id, u.email, u.phone, u.password_hash, u.is_active,
            r.code AS role_code, r.name AS role_name,
            COALESCE(s.full_name, c.full_name, u.email) AS full_name,
            c.organization_name, c.whatsapp_number
     FROM users u
     INNER JOIN roles r ON r.id = u.role_id
     LEFT JOIN staff s ON s.user_id = u.id AND s.deleted_at IS NULL
     LEFT JOIN customers c ON c.user_id = u.id AND c.deleted_at IS NULL
     WHERE LOWER(u.email) = $1 AND u.deleted_at IS NULL
     LIMIT 1`,
    [email]
  );
  const row = r.rows[0];
  const hash = row ? String(row.password_hash).replace(/^\$2y\$/, '$2a$') : DUMMY_BCRYPT;
  const ok = await bcrypt.compare(password, hash);
  if (!row || !ok) {
    await recordRateLimitHit('login_fail', 300, ip);
    return jsonErr(res, 'INVALID_CREDENTIALS', 'Email atau kata sandi tidak sesuai.', 401);
  }
  if (Number(row.is_active) !== 1) {
    return jsonErr(res, 'ACCOUNT_DISABLED', 'Akun Anda saat ini dinonaktifkan. Hubungi Owner atau Administrator.', 403);
  }
  const portal = String(body.portal || '').trim().toLowerCase();
  if (portal === 'internal' && row.role_code === 'customer') {
    return jsonErr(res, 'PORTAL_ROLE_MISMATCH', 'Akun pelanggan tidak memiliki akses ke Portal Internal. Gunakan halaman login pada website utama.', 403);
  }
  if (portal === 'customer' && ['admin', 'staff', 'owner'].includes(row.role_code)) {
    return jsonErr(res, 'PORTAL_ROLE_MISMATCH', 'Akun tim internal harus masuk melalui Portal Operasional terpisah (/admin/).', 403);
  }

  await clearRateLimit('login_fail', ip);
  const authUser = {
    id: String(row.id).trim(),
    email: row.email,
    role: row.role_code,
    role_name: row.role_name,
    full_name: row.full_name,
    phone: row.whatsapp_number || row.phone || '',
    organization: row.organization_name || '',
  };
  const sess = setSessionCookie(req, res, authUser);
  await query('UPDATE users SET last_login_at = NOW() WHERE id = $1', [authUser.id]);
  await writeAuditLog({ query }, authUser, 'LOGIN_SUCCESS', 'users', authUser.id, null, { role: authUser.role }, ip);
  return jsonOk(res, { authenticated: true, user: authUser, csrf_token: sess.csrf });
}

export async function handleRegister(req, res) {
  const ip = clientIp(req);
  const retryAfter = await checkRateLimit('register', 8, ip);
  if (retryAfter > 0) {
    res.setHeader('Retry-After', String(retryAfter));
    return jsonErr(res, 'RATE_LIMIT_EXCEEDED', `Terlalu banyak pendaftaran. Coba lagi dalam ${retryAfter} detik.`, 429);
  }
  await recordRateLimitHit('register', 900, ip);

  const body = await readJsonBody(req, 8192);
  const fullName = String(body.full_name || '').trim().slice(0, 120);
  const wa = String(body.whatsapp || '').trim().slice(0, 32);
  const waDigits = wa.replace(/\D+/g, '');
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');
  const org = String(body.organization || 'Individu').trim().slice(0, 120);

  if (!fullName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || waDigits.length < 9 || waDigits.length > 15 || password.length < 8) {
    return jsonErr(res, 'VALIDATION_ERROR', 'Lengkapi nama, WhatsApp (9-15 digit), email valid, dan kata sandi minimal 8 karakter.', 422);
  }
  const dup = await query('SELECT 1 FROM users WHERE LOWER(email) = $1 LIMIT 1', [email]);
  if (dup.rowCount > 0) {
    return jsonErr(res, 'EMAIL_ALREADY_EXISTS', 'Alamat email ini sudah terdaftar. Silakan masuk dengan akun Anda.', 409);
  }
  const roleRes = await query(`SELECT id FROM roles WHERE code = 'customer' LIMIT 1`);
  const roleId = roleRes.rows[0]?.id;
  if (!roleId) return jsonErr(res, 'ROLE_CONFIG_ERROR', 'Konfigurasi peran customer tidak tersedia.', 500);

  const uid = uuidv4();
  const hash = await bcrypt.hash(password, 10);
  await withTx(async (client) => {
    await client.query(
      `INSERT INTO users (id, email, phone, password_hash, role_id, is_active, last_login_at) VALUES ($1, $2, $3, $4, $5, 1, NOW())`,
      [uid, email, wa, hash, roleId]
    );
    await client.query(
      `INSERT INTO customers (id, user_id, full_name, organization_name, whatsapp_number, email, status) VALUES ($1, $2, $3, $4, $5, $6, 'Active')`,
      [uuidv4(), uid, fullName, org, wa, email]
    );
    await writeAuditLog(client, { id: uid, role: 'customer' }, 'REGISTER_CUSTOMER', 'users', uid, null, { role: 'customer' }, ip);
  });

  const authUser = { id: uid, email, role: 'customer', role_name: 'Customer / Client', full_name: fullName, phone: wa, organization: org };
  const sess = setSessionCookie(req, res, authUser);
  return jsonOk(res, { authenticated: true, user: authUser, csrf_token: sess.csrf }, null, 201);
}

export async function handleLogout(req, res) {
  const sess = readSession(req);
  if (sess) {
    if (!verifyCsrfHeader(req, res, sess)) return;
    await writeAuditLog({ query }, sess, 'LOGOUT', 'users', sess.id, null, { role: sess.role }, clientIp(req)).catch(() => {});
  }
  clearSessionCookie(req, res);
  return jsonOk(res, { authenticated: false });
}

export async function handleChangePassword(req, res) {
  const actor = await requireAuthRoles(req, res, ['customer', 'admin', 'staff', 'owner']);
  if (!actor || !verifyCsrfHeader(req, res, actor)) return;
  const body = await readJsonBody(req, 4096);
  const currentPassword = String(body.currentPassword || '');
  const newPassword = String(body.newPassword || '');
  if (!currentPassword || newPassword.length < 8) {
    return jsonErr(res, 'VALIDATION_ERROR', 'Masukkan kata sandi saat ini dan kata sandi baru minimal 8 karakter.', 422);
  }
  if (currentPassword === newPassword) {
    return jsonErr(res, 'SAME_PASSWORD', 'Kata sandi baru tidak boleh sama dengan kata sandi saat ini.', 422);
  }
  const r = await query('SELECT id, password_hash FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1', [actor.id]);
  const row = r.rows[0];
  if (!row || !(await bcrypt.compare(currentPassword, String(row.password_hash).replace(/^\$2y\$/, '$2a$')))) {
    return jsonErr(res, 'INVALID_CURRENT_PASSWORD', 'Kata sandi saat ini tidak sesuai.', 401);
  }
  const hash = await bcrypt.hash(newPassword, 10);
  await query('UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2', [hash, actor.id]);
  await writeAuditLog({ query }, actor, 'USER_CHANGE_PASSWORD', 'users', actor.id, null, { role: actor.role }, clientIp(req));
  return jsonOk(res, { updated: true });
}

export async function handleCategories(req, res) {
  const r = await query('SELECT id, slug, code, name, sort_order FROM equipment_categories WHERE is_active = 1 ORDER BY sort_order ASC');
  return jsonOk(res, r.rows);
}

export async function handleProducts(req, res, sp) {
  const category = String(sp.get('category') || '').trim();
  const q = String(sp.get('q') || '').trim();
  const where = ["e.publish_status = 'Published'", 'e.deleted_at IS NULL'];
  const params = [];
  if (category && category !== 'all') {
    params.push(category);
    where.push(`c.slug = $${params.length}`);
  }
  if (q) {
    params.push(`%${q}%`);
    const p = `$${params.length}`;
    where.push(`(e.name ILIKE ${p} OR e.sku ILIKE ${p} OR e.brand ILIKE ${p} OR e.description ILIKE ${p})`);
  }
  const r = await query(
    `SELECT e.*, c.slug AS category_slug, c.code AS category_code, c.name AS category_label
     FROM equipment e
     INNER JOIN equipment_categories c ON c.id = e.category_id
     WHERE ${where.join(' AND ')}
     ORDER BY c.sort_order ASC, e.name ASC`,
    params
  );
  const rows = r.rows.map((row) => ({
    id: row.id,
    slug: row.slug,
    sku: row.sku,
    category: row.category_slug,
    categoryCode: row.category_code,
    categoryLabel: row.category_label,
    name: row.name,
    brand: row.brand,
    model: row.model,
    shortDesc: row.description,
    specs: decodeJsonCol(row.specs_json, []),
    inclusions: decodeJsonCol(row.inclusions_json, []),
    idealFor: decodeJsonCol(row.ideal_for_json, []),
    images: decodeJsonCol(row.image_urls_json, []),
    unitPrice: Number(row.unit_price || 0),
    priceUnit: row.price_unit,
    showPrice: Boolean(Number(row.show_price)),
    totalUnits: Number(row.total_units || 0),
    dataOrigin: row.data_origin,
  }));
  return jsonOk(res, rows, { total: rows.length });
}

export async function handleProductDetail(req, res, key) {
  const r = await query(
    `SELECT e.*, c.slug AS category_slug, c.code AS category_code, c.name AS category_label
     FROM equipment e
     INNER JOIN equipment_categories c ON c.id = e.category_id
     WHERE e.publish_status = 'Published' AND e.deleted_at IS NULL
       AND (e.id = $1 OR e.slug = $1 OR e.sku = $1)
     LIMIT 1`,
    [key]
  );
  const row = r.rows[0];
  if (!row) return jsonErr(res, 'EQUIPMENT_NOT_FOUND', 'Peralatan tidak ditemukan pada katalog publik.', 404);
  return jsonOk(res, {
    id: row.id,
    slug: row.slug,
    sku: row.sku,
    category: row.category_slug,
    categoryCode: row.category_code,
    categoryLabel: row.category_label,
    name: row.name,
    brand: row.brand,
    model: row.model,
    shortDesc: row.description,
    specs: decodeJsonCol(row.specs_json, []),
    inclusions: decodeJsonCol(row.inclusions_json, []),
    idealFor: decodeJsonCol(row.ideal_for_json, []),
    images: decodeJsonCol(row.image_urls_json, []),
    unitPrice: Number(row.unit_price || 0),
    priceUnit: row.price_unit,
    showPrice: Boolean(Number(row.show_price)),
    totalUnits: Number(row.total_units || 0),
  });
}

export async function handleAvailability(req, res, sp) {
  const equipKey = String(sp.get('equipment_id') || sp.get('sku') || '').trim();
  const startDate = String(sp.get('start_date') || '').trim();
  const endDate = String(sp.get('end_date') || startDate).trim();
  if (!equipKey || !/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate) || endDate < startDate) {
    return jsonErr(res, 'INVALID_DATE_RANGE', 'Parameter equipment_id/sku, start_date, dan end_date (YYYY-MM-DD) wajib valid.', 400);
  }
  const eqRes = await query(
    `SELECT id, sku, name, total_units, maintenance_units, damaged_units, buffer_units
     FROM equipment WHERE (id = $1 OR slug = $1 OR sku = $1) AND deleted_at IS NULL LIMIT 1`,
    [equipKey]
  );
  const eq = eqRes.rows[0];
  if (!eq) return jsonErr(res, 'EQUIPMENT_NOT_FOUND', 'Unit peralatan tidak ditemukan.', 404);
  const allocRes = await query(
    `SELECT COALESCE(SUM(allocated_qty), 0)::int AS booked
     FROM equipment_availability
     WHERE equipment_id = $1
       AND allocation_status IN ('Locked', 'Dispatched')
       AND NOT (end_date < $2::date OR start_date > $3::date)`,
    [eq.id, startDate, endDate]
  );
  const booked = Number(allocRes.rows[0]?.booked || 0);
  const available = Math.max(0, Number(eq.total_units) - Number(eq.maintenance_units) - Number(eq.damaged_units) - Number(eq.buffer_units) - booked);
  return jsonOk(res, {
    equipment_id: eq.id,
    sku: eq.sku,
    name: eq.name,
    date_range: { start_date: startDate, end_date: endDate },
    total_units: Number(eq.total_units),
    maintenance_units: Number(eq.maintenance_units),
    damaged_units: Number(eq.damaged_units),
    buffer_units: Number(eq.buffer_units),
    confirmed_booked_units: booked,
    available_units: available,
    verified_at: new Date().toISOString(),
  });
}

export async function handlePublicPortfolio(req, res) {
  const r = await query(
    `SELECT id, title, subtitle, category, image_url, display_order, created_at
     FROM cms_portfolio_items
     WHERE is_active = 1 AND deleted_at IS NULL
     ORDER BY display_order ASC, created_at DESC
     LIMIT 60`
  );
  const rows = r.rows.map((p) => ({
    id: p.id,
    title: p.title,
    subtitle: p.subtitle,
    category: p.category,
    image: p.image_url,
    isCms: true,
    createdAt: fmtDateTime(p.created_at),
  }));
  return jsonOk(res, rows, { total: rows.length });
}

export async function handleServePublicFile(req, res, fileId) {
  const r = await query(
    `SELECT mime_type, filename, data, bucket FROM uploaded_files WHERE id = $1 AND bucket IN ('equipment', 'cms') LIMIT 1`,
    [fileId]
  );
  const row = r.rows[0];
  if (!row) return jsonErr(res, 'FILE_NOT_FOUND', 'File tidak ditemukan.', 404);
  res.status(200);
  res.setHeader('Content-Type', row.mime_type);
  res.setHeader('Cache-Control', 'public, max-age=604800');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(row.data);
}

export async function handleTrackBooking(req, res, sp) {
  const code = String(sp.get('code') || '').trim().toUpperCase();
  const waInput = String(sp.get('wa') || '').replace(/\D+/g, '');
  if (!code || waInput.length < 4) {
    return jsonErr(res, 'INVALID_TRACK_PARAMS', 'Masukkan kode booking dan minimal 4 digit terakhir nomor WhatsApp.', 422);
  }
  const r = await query(
    `SELECT b.id, b.booking_code, b.event_type, b.event_name, b.start_date, b.end_date,
            b.event_time, b.venue_address, b.venue_type, b.estimated_guests, b.status, b.source, b.created_at,
            c.full_name AS customer_name, c.organization_name, c.whatsapp_number
     FROM bookings b
     INNER JOIN customers c ON c.id = b.customer_id
     WHERE b.booking_code = $1 AND b.deleted_at IS NULL
     LIMIT 1`,
    [code]
  );
  const row = r.rows[0];
  if (!row) return jsonErr(res, 'BOOKING_NOT_FOUND', 'Kode booking atau nomor WhatsApp tidak cocok dengan data kami.', 404);
  const storedDigits = String(row.whatsapp_number || '').replace(/\D+/g, '');
  const len = Math.min(waInput.length, storedDigits.length);
  if (len < 4 || storedDigits.slice(-len) !== waInput.slice(-len)) {
    return jsonErr(res, 'BOOKING_NOT_FOUND', 'Kode booking atau nomor WhatsApp tidak cocok dengan data kami.', 404);
  }
  const itemsRes = await query(
    `SELECT bi.equipment_id, bi.custom_item_name, bi.requested_qty, bi.duration_units,
            e.sku, e.name AS equipment_name, e.unit_price
     FROM booking_items bi LEFT JOIN equipment e ON e.id = bi.equipment_id
     WHERE bi.booking_id = $1`,
    [row.id]
  );
  const maskedName = String(row.customer_name || '')
    .trim()
    .split(/\s+/)
    .map((p) => (p.length <= 2 ? p : p.slice(0, 2) + '*'.repeat(Math.max(2, p.length - 2))))
    .join(' ');
  return jsonOk(res, {
    booking_code: row.booking_code,
    customer_name_masked: maskedName,
    organization_name: row.organization_name,
    event_type: row.event_type,
    event_name: row.event_name,
    start_date: fmtDate(row.start_date),
    end_date: fmtDate(row.end_date),
    venue_address: row.venue_address,
    venue_type: row.venue_type,
    estimated_guests: Number(row.estimated_guests || 0),
    status: row.status,
    source: row.source,
    created_at: fmtDateTime(row.created_at),
    items: itemsRes.rows.map((it) => ({
      equipment_id: it.equipment_id,
      sku: it.sku || 'CUSTOM',
      name: it.equipment_name || it.custom_item_name || 'Perlengkapan Event',
      qty: Number(it.requested_qty || 1),
      duration: Number(it.duration_units || 1),
      unit_price: Number(it.unit_price || 0),
    })),
  });
}

export async function handlePublicCreateBooking(req, res) {
  const ip = clientIp(req);
  const retryAfter = await checkRateLimit('bookings_create', 10, ip);
  if (retryAfter > 0) {
    res.setHeader('Retry-After', String(retryAfter));
    return jsonErr(res, 'RATE_LIMIT_EXCEEDED', `Terlalu banyak pengajuan booking. Coba lagi dalam ${retryAfter} detik.`, 429);
  }
  await recordRateLimitHit('bookings_create', 900, ip);

  const body = await readJsonBody(req, 65536);
  const custName = String(body.customer_name || '').trim().slice(0, 120);
  const wa = String(body.whatsapp || '').trim().slice(0, 32);
  const waDigits = wa.replace(/\D+/g, '');
  const eventType = String(body.event_type || 'Acara Umum').trim().slice(0, 80);
  const eventName = String(body.event_name || eventType).trim().slice(0, 140);
  const startDate = String(body.start_date || '').trim();
  const endDate = String(body.end_date || startDate).trim();
  const venue = String(body.venue_address || '').trim().slice(0, 255);
  if (!custName || !wa || !/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !venue) {
    return jsonErr(res, 'VALIDATION_ERROR', 'Field wajib belum lengkap.', 422);
  }
  if (waDigits.length < 9 || waDigits.length > 15) {
    return jsonErr(res, 'INVALID_WHATSAPP', 'Format nomor WhatsApp harus 9 sampai 15 digit angka.', 422);
  }
  if (startDate < todayIso()) {
    return jsonErr(res, 'PAST_DATE_NOT_ALLOWED', 'Tanggal mulai acara tidak boleh di masa lalu (BR-007).', 422);
  }
  const safeEnd = /^\d{4}-\d{2}-\d{2}$/.test(endDate) && endDate >= startDate ? endDate : startDate;
  const authUser = readSession(req);

  const result = await withTx(async (client) => {
    let custId = null;
    if (authUser && authUser.role === 'customer') {
      const cRes = await client.query('SELECT id FROM customers WHERE user_id = $1 AND deleted_at IS NULL LIMIT 1', [authUser.id]);
      if (cRes.rowCount > 0) {
        custId = cRes.rows[0].id;
        await client.query('UPDATE customers SET full_name = $1, organization_name = $2, whatsapp_number = $3 WHERE id = $4', [
          custName,
          String(body.organization || 'Individu').trim().slice(0, 120),
          wa,
          custId,
        ]);
      }
    }
    if (!custId) {
      custId = uuidv4();
      await client.query(
        `INSERT INTO customers (id, user_id, full_name, organization_name, whatsapp_number, email) VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          custId,
          authUser?.role === 'customer' ? authUser.id : null,
          custName,
          String(body.organization || 'Individu').trim().slice(0, 120),
          wa,
          String(body.email || (authUser?.role === 'customer' ? authUser.email : '')).trim().slice(0, 120) || null,
        ]
      );
    }
    const code = await nextDocNumber(client, 'bookings', 'booking_code', 'BK');
    const bkId = uuidv4();
    await client.query(
      `INSERT INTO bookings (id, booking_code, customer_id, event_type, event_name, start_date, end_date, event_time, venue_address, venue_type, estimated_guests, available_power_watt, notes, status, source)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'Submitted',$14)`,
      [
        bkId, code, custId, eventType, eventName, startDate, safeEnd,
        String(body.event_time || '').trim().slice(0, 40),
        venue,
        ['Outdoor', 'Indoor'].includes(body.venue_type) ? body.venue_type : 'Outdoor',
        Math.min(100000, Math.max(0, Number(body.guests || 0))),
        Math.min(1000000, Math.max(0, Number(body.power_watt || 0))),
        String(body.notes || '').trim().slice(0, 1000),
        String(body.source || 'WebForm').trim().slice(0, 40),
      ]
    );
    const items = Array.isArray(body.items) ? body.items.slice(0, 30) : [];
    let inserted = 0;
    for (const it of items) {
      if (!it || typeof it !== 'object') continue;
      const eqKey = String(it.equipment_id || it.sku || '').trim();
      let eqId = null;
      if (eqKey) {
        const er = await client.query('SELECT id FROM equipment WHERE id = $1 OR slug = $1 OR sku = $1 LIMIT 1', [eqKey]);
        if (er.rowCount > 0) eqId = er.rows[0].id;
      }
      await client.query(
        `INSERT INTO booking_items (id, booking_id, equipment_id, custom_item_name, requested_qty, duration_units) VALUES ($1,$2,$3,$4,$5,$6)`,
        [
          uuidv4(), bkId, eqId,
          eqId ? null : String(it.name || eqKey).trim().slice(0, 140),
          Math.min(50, Math.max(1, Number(it.qty || 1))),
          Math.min(30, Math.max(1, Number(it.duration || 1))),
        ]
      );
      inserted++;
    }
    await writeAuditLog(client, authUser, 'CREATE_BOOKING', 'bookings', code, null, { status: 'Submitted', start_date: startDate, items: inserted }, ip);
    return { id: bkId, booking_code: code, status: 'Submitted', start_date: startDate, end_date: safeEnd, item_count: inserted };
  });

  return jsonOk(res, result, null, 201);
}

export async function handleMyBookings(req, res) {
  const user = await requireAuthRoles(req, res, ['customer', 'admin', 'staff', 'owner']);
  if (!user) return;
  const r = await query(
    `SELECT b.*, c.full_name AS customer_name, c.organization_name, c.whatsapp_number, c.email AS customer_email
     FROM bookings b INNER JOIN customers c ON c.id = b.customer_id
     WHERE b.deleted_at IS NULL AND (c.user_id = $1 OR LOWER(COALESCE(c.email, '')) = $2)
     ORDER BY b.created_at DESC LIMIT 50`,
    [user.id, String(user.email || '').toLowerCase()]
  );
  const bookings = await formatBookings(r.rows, false);
  const bookingDbIds = bookings.map((b) => b.dbId);
  let quotations = [], rentalOrders = [], invoices = [], payments = [];
  if (bookingDbIds.length) {
    const [qRes, roRes, invRes, payRes] = await Promise.all([
      query(`SELECT q.*, b.booking_code, b.event_name, b.event_type, b.start_date, b.end_date, c.full_name AS customer_name, c.organization_name, c.whatsapp_number FROM quotations q INNER JOIN bookings b ON b.id = q.booking_id INNER JOIN customers c ON c.id = q.customer_id WHERE q.booking_id = ANY($1::char(36)[]) ORDER BY q.created_at DESC`, [bookingDbIds]),
      query(`SELECT ro.*, b.booking_code, b.event_name, b.event_type, b.start_date, b.end_date, b.event_time, b.venue_address, b.venue_type, q.quotation_number, c.full_name AS customer_name, c.organization_name, c.whatsapp_number FROM rental_orders ro INNER JOIN bookings b ON b.id = ro.booking_id INNER JOIN customers c ON c.id = ro.customer_id LEFT JOIN quotations q ON q.id = ro.quotation_id WHERE ro.booking_id = ANY($1::char(36)[]) ORDER BY ro.confirmed_at DESC`, [bookingDbIds]),
      query(`SELECT i.*, ro.order_number, b.booking_code, b.event_name, c.full_name AS customer_name, c.organization_name, c.whatsapp_number FROM invoices i INNER JOIN rental_orders ro ON ro.id = i.rental_order_id INNER JOIN bookings b ON b.id = ro.booking_id INNER JOIN customers c ON c.id = i.customer_id WHERE ro.booking_id = ANY($1::char(36)[]) ORDER BY i.issued_at DESC`, [bookingDbIds]),
      query(`SELECT p.*, i.invoice_number, ro.order_number, b.booking_code, c.full_name AS customer_name FROM payments p INNER JOIN invoices i ON i.id = p.invoice_id INNER JOIN rental_orders ro ON ro.id = i.rental_order_id INNER JOIN bookings b ON b.id = ro.booking_id INNER JOIN customers c ON c.id = i.customer_id WHERE ro.booking_id = ANY($1::char(36)[]) ORDER BY p.created_at DESC`, [bookingDbIds]),
    ]);
    quotations = formatQuotations(qRes.rows);
    rentalOrders = await formatRentalOrders(roRes.rows, false);
    invoices = formatInvoices(invRes.rows);
    payments = formatPayments(payRes.rows);
  }
  return jsonOk(res, bookings, { total: bookings.length, quotations, rental_orders: rentalOrders, invoices, payments });
}

export async function handleListBookings(req, res) {
  const user = await requireAuthRoles(req, res, ['admin', 'staff', 'owner']);
  if (!user) return;
  const r = await query(
    `SELECT b.*, c.full_name AS customer_name, c.organization_name, c.whatsapp_number, c.email AS customer_email, s.full_name AS assigned_staff_name
     FROM bookings b
     INNER JOIN customers c ON c.id = b.customer_id
     LEFT JOIN staff s ON s.id = b.assigned_staff_id
     WHERE b.deleted_at IS NULL
     ORDER BY b.created_at DESC LIMIT 100`
  );
  const rows = await formatBookings(r.rows, user.role === 'staff');
  return jsonOk(res, rows, { total: rows.length });
}

export async function handleInternalWorkspace(req, res, sp) {
  const user = await requireAuthRoles(req, res, ['admin', 'staff', 'owner']);
  if (!user) return;
  const isStaff = user.role === 'staff';
  const isOwner = user.role === 'owner';

  const q = String(sp.get('q') || '').trim();
  let dateFrom = String(sp.get('date_from') || '').trim();
  let dateTo = String(sp.get('date_to') || '').trim();
  if (dateFrom && !/^\d{4}-\d{2}-\d{2}$/.test(dateFrom)) dateFrom = '';
  if (dateTo && !/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) dateTo = '';
  const page = Math.max(1, Number(sp.get('page') || 1) || 1);
  const limit = Math.min(100, Math.max(10, Number(sp.get('limit') || 25) || 25));
  const offset = (page - 1) * limit;

  const equipment = await fetchEquipmentList(true, isStaff);

  const bkWhere = ['b.deleted_at IS NULL'];
  const bkParams = [];
  if (q) {
    bkParams.push(`%${q}%`);
    const p = `$${bkParams.length}`;
    bkWhere.push(`(b.booking_code ILIKE ${p} OR b.event_name ILIKE ${p} OR b.venue_address ILIKE ${p} OR c.full_name ILIKE ${p} OR COALESCE(c.organization_name, '') ILIKE ${p} OR c.whatsapp_number ILIKE ${p})`);
  }
  if (dateFrom) {
    bkParams.push(dateFrom);
    bkWhere.push(`b.end_date >= $${bkParams.length}::date`);
  }
  if (dateTo) {
    bkParams.push(dateTo);
    bkWhere.push(`b.start_date <= $${bkParams.length}::date`);
  }
  const bkWhereSql = bkWhere.join(' AND ');

  const [cntRes, bkRes, calRes, roRes, schedRes, staffRes, mntRes] = await Promise.all([
    query(`SELECT COUNT(*)::int AS cnt FROM bookings b INNER JOIN customers c ON c.id = b.customer_id WHERE ${bkWhereSql}`, bkParams),
    query(
      `SELECT b.*, c.full_name AS customer_name, c.organization_name, c.whatsapp_number, c.email AS customer_email, s.full_name AS assigned_staff_name
       FROM bookings b
       INNER JOIN customers c ON c.id = b.customer_id
       LEFT JOIN staff s ON s.id = b.assigned_staff_id
       WHERE ${bkWhereSql}
       ORDER BY b.created_at DESC
       LIMIT ${limit} OFFSET ${offset}`,
      bkParams
    ),
    query(
      `SELECT b.id, b.booking_code, b.event_name, b.event_type, b.start_date, b.end_date, b.venue_address, b.status, c.full_name AS customer_name
       FROM bookings b INNER JOIN customers c ON c.id = b.customer_id
       WHERE b.deleted_at IS NULL AND b.status NOT IN ('Cancelled', 'Rejected')
       ORDER BY b.start_date ASC LIMIT 300`
    ),
    query(
      `SELECT ro.*, b.booking_code, b.event_name, b.event_type, b.start_date, b.end_date, b.event_time, b.venue_address, b.venue_type,
              q.quotation_number, c.full_name AS customer_name, c.organization_name, c.whatsapp_number
       FROM rental_orders ro
       INNER JOIN bookings b ON b.id = ro.booking_id
       INNER JOIN customers c ON c.id = ro.customer_id
       LEFT JOIN quotations q ON q.id = ro.quotation_id
       ORDER BY ro.confirmed_at DESC LIMIT 150`
    ),
    query(
      `SELECT es.*, ro.order_number, b.booking_code, b.event_name, s.full_name AS lead_staff_name
       FROM event_schedules es
       INNER JOIN rental_orders ro ON ro.id = es.rental_order_id
       INNER JOIN bookings b ON b.id = ro.booking_id
       LEFT JOIN staff s ON s.id = es.lead_staff_id
       ORDER BY es.scheduled_at ASC LIMIT 300`
    ),
    query(
      `SELECT s.id, s.user_id, s.full_name, s.job_function, s.phone, r.code AS role_code
       FROM staff s
       INNER JOIN users u ON u.id = s.user_id
       INNER JOIN roles r ON r.id = u.role_id
       WHERE s.deleted_at IS NULL AND s.is_active = 1 AND u.deleted_at IS NULL AND u.is_active = 1
       ORDER BY s.full_name ASC`
    ),
    query(
      `SELECT m.*, e.slug AS equipment_slug, e.sku, e.name AS equipment_name, ro.order_number
       FROM maintenance_records m
       INNER JOIN equipment e ON e.id = m.equipment_id
       LEFT JOIN rental_orders ro ON ro.id = m.rental_order_id
       ORDER BY m.started_at DESC LIMIT 100`
    ),
  ]);

  const bookingsTotal = Number(cntRes.rows[0]?.cnt || 0);
  const bookingsPages = Math.max(1, Math.ceil(bookingsTotal / limit));
  const bookings = await formatBookings(bkRes.rows, isStaff);
  const calItemsMap = await fetchBookingItemsMap(calRes.rows.map((r) => String(r.id).trim()));
  const calendarBookings = calRes.rows.map((r) => ({
    bookingCode: r.booking_code,
    eventName: r.event_name || r.event_type,
    customerName: r.customer_name,
    venue: r.venue_address,
    startDate: fmtDate(r.start_date),
    endDate: fmtDate(r.end_date || r.start_date),
    status: r.status,
    items: (calItemsMap.get(String(r.id).trim()) || []).map((it) => ({ equipmentId: it.equipmentId, name: it.name, qty: it.qty })),
  }));
  const rentalOrders = await formatRentalOrders(roRes.rows, isStaff);
  const eventSchedules = schedRes.rows.map((es) => ({
    id: es.id,
    orderNumber: es.order_number,
    bookingCode: es.booking_code,
    eventName: es.event_name,
    scheduleType: es.schedule_type,
    scheduledAt: fmtDateTime(es.scheduled_at),
    venueAddress: es.venue_address,
    leadStaffId: es.lead_staff_id,
    leadStaffName: es.lead_staff_name || '',
    fleetVehicle: es.fleet_vehicle || '',
    status: es.status,
    notes: es.notes || '',
  }));
  const staffList = staffRes.rows.map((s) => ({
    id: s.id,
    userId: s.user_id,
    fullName: s.full_name,
    jobFunction: s.job_function,
    phone: s.phone || '',
    roleCode: s.role_code,
  }));
  const maintenanceRecords = mntRes.rows.map((m) => ({
    id: m.id,
    equipmentId: m.equipment_slug,
    sku: m.sku,
    equipmentName: m.equipment_name,
    orderNumber: m.order_number,
    qty: Number(m.affected_qty || 1),
    issue: m.issue_description,
    status: m.maintenance_status,
    startedAt: fmtDateTime(m.started_at),
    resolvedAt: fmtDateTime(m.resolved_at),
  }));

  let quotations = [], invoices = [], payments = [], customers = [], auditLogs = [], cmsPortfolio = [], users = [];
  if (!isStaff) {
    const custWhere = q
      ? `c.deleted_at IS NULL AND (c.full_name ILIKE $1 OR COALESCE(c.organization_name,'') ILIKE $1 OR c.whatsapp_number ILIKE $1 OR COALESCE(c.email,'') ILIKE $1)`
      : `c.deleted_at IS NULL`;
    const [qRes, invRes, payRes, custRes, auditRes, cmsRes] = await Promise.all([
      query(`SELECT q.*, b.booking_code, b.event_name, b.event_type, b.start_date, b.end_date, c.full_name AS customer_name, c.organization_name, c.whatsapp_number FROM quotations q INNER JOIN bookings b ON b.id = q.booking_id INNER JOIN customers c ON c.id = q.customer_id ORDER BY q.created_at DESC LIMIT 150`),
      query(`SELECT i.*, ro.order_number, b.booking_code, b.event_name, c.full_name AS customer_name, c.organization_name, c.whatsapp_number FROM invoices i INNER JOIN rental_orders ro ON ro.id = i.rental_order_id INNER JOIN bookings b ON b.id = ro.booking_id INNER JOIN customers c ON c.id = i.customer_id ORDER BY i.issued_at DESC LIMIT 150`),
      query(`SELECT p.*, i.invoice_number, ro.order_number, b.booking_code, c.full_name AS customer_name FROM payments p INNER JOIN invoices i ON i.id = p.invoice_id INNER JOIN rental_orders ro ON ro.id = i.rental_order_id INNER JOIN bookings b ON b.id = ro.booking_id INNER JOIN customers c ON c.id = i.customer_id ORDER BY p.created_at DESC LIMIT 150`),
      query(`SELECT c.id, c.full_name, c.organization_name, c.whatsapp_number, c.email, c.status, COUNT(b.id)::int AS booking_count, MAX(b.start_date) AS latest_event_date FROM customers c LEFT JOIN bookings b ON b.customer_id = c.id AND b.deleted_at IS NULL WHERE ${custWhere} GROUP BY c.id ORDER BY c.created_at DESC LIMIT 150`, q ? [`%${q}%`] : []),
      query(`SELECT a.id, a.actor_role, a.action, a.entity_type, a.entity_id, a.new_values_json, a.created_at, COALESCE(s.full_name, c.full_name, u.email, a.actor_role) AS actor_name FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_user_id LEFT JOIN staff s ON s.user_id = u.id LEFT JOIN customers c ON c.user_id = u.id ORDER BY a.id DESC LIMIT 80`),
      query(`SELECT id, title, subtitle, category, image_url, display_order, is_active, created_at FROM cms_portfolio_items WHERE deleted_at IS NULL ORDER BY display_order ASC, created_at DESC LIMIT 100`),
    ]);
    quotations = formatQuotations(qRes.rows);
    invoices = formatInvoices(invRes.rows);
    payments = formatPayments(payRes.rows);
    customers = custRes.rows.map((c) => ({
      id: c.id,
      name: c.full_name,
      organization: c.organization_name || 'Individu',
      whatsapp: c.whatsapp_number,
      email: c.email || '',
      status: c.status,
      bookingCount: Number(c.booking_count || 0),
      latestEventDate: fmtDate(c.latest_event_date),
    }));
    auditLogs = auditRes.rows.map((a) => ({
      id: Number(a.id),
      at: fmtDateTime(a.created_at),
      actor: a.actor_name,
      role: a.actor_role,
      action: a.action,
      entityType: a.entity_type,
      entityId: a.entity_id,
      detail: `${a.entity_type || ''} ${a.entity_id || ''} ${a.new_values_json || ''}`.trim(),
    }));
    cmsPortfolio = cmsRes.rows.map((p) => ({
      id: p.id,
      title: p.title,
      subtitle: p.subtitle,
      category: p.category,
      image: p.image_url,
      displayOrder: Number(p.display_order || 100),
      isActive: Boolean(Number(p.is_active)),
      createdAt: fmtDateTime(p.created_at),
    }));
  }

  if (isOwner) {
    const uRes = await query(
      `SELECT u.id, u.email, u.phone, u.is_active, u.last_login_at, u.created_at,
              r.code AS role_code, r.name AS role_name,
              COALESCE(s.full_name, c.full_name, u.email) AS full_name,
              COALESCE(s.job_function, c.organization_name, r.name) AS unit_label
       FROM users u
       INNER JOIN roles r ON r.id = u.role_id
       LEFT JOIN staff s ON s.user_id = u.id AND s.deleted_at IS NULL
       LEFT JOIN customers c ON c.user_id = u.id AND c.deleted_at IS NULL
       WHERE u.deleted_at IS NULL
       ORDER BY r.id ASC, u.created_at ASC`
    );
    users = uRes.rows.map((u) => ({
      id: String(u.id).trim(),
      email: u.email,
      phone: u.phone || '',
      name: u.full_name,
      role: u.role_code,
      roleName: u.role_name,
      unit: u.unit_label,
      active: Number(u.is_active) === 1,
      lastLoginAt: fmtDateTime(u.last_login_at),
    }));
  }

  return jsonOk(
    res,
    {
      role: user.role,
      equipment,
      bookings,
      calendarBookings,
      quotations,
      rentalOrders,
      eventSchedules,
      staffList,
      invoices,
      payments,
      maintenanceRecords,
      customers,
      cmsPortfolio,
      auditLogs,
      users,
    },
    { pagination: { page, limit, bookingsTotal, bookingsPages, q, dateFrom, dateTo } }
  );
}

export async function handleAdminCreateBooking(req, res) {
  const actor = await requireAuthRoles(req, res, ['admin', 'owner']);
  if (!actor || !verifyCsrfHeader(req, res, actor)) return;
  const body = await readJsonBody(req, 65536);

  const customerName = String(body.customerName || '').trim().slice(0, 120);
  const wa = String(body.whatsapp || '').trim().slice(0, 32);
  const waDigits = wa.replace(/\D+/g, '');
  const email = String(body.email || '').trim().toLowerCase().slice(0, 160);
  const org = String(body.organization || 'Individu').trim().slice(0, 120);
  const eventName = String(body.eventName || '').trim().slice(0, 160);
  const eventType = String(body.eventType || 'Acara Umum').trim().slice(0, 80);
  const venue = String(body.venue || '').trim().slice(0, 255);
  const venueType = ['Outdoor', 'Indoor'].includes(body.venueType) ? body.venueType : 'Outdoor';
  const startDate = String(body.eventStart || '').trim();
  const endDate = String(body.eventEnd || startDate).trim();
  const guests = Math.min(100000, Math.max(0, Number(body.guests || 0)));
  const notes = String(body.notes || '').trim().slice(0, 1000);
  const source = ['WhatsApp', 'Telepon', 'Walk-in'].includes(body.source) ? body.source : 'WhatsApp';
  const items = Array.isArray(body.items) ? body.items.slice(0, 30) : [];

  if (!customerName || waDigits.length < 9 || waDigits.length > 15 || !eventName || !venue) {
    return jsonErr(res, 'VALIDATION_ERROR', 'Lengkapi nama klien, WhatsApp (9-15 digit), nama acara, dan lokasi venue.', 422);
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate) || endDate < startDate) {
    return jsonErr(res, 'INVALID_DATE_RANGE', 'Tanggal mulai dan selesai acara harus valid (YYYY-MM-DD).', 422);
  }
  if (!items.length) return jsonErr(res, 'EMPTY_ITEMS', 'Tambahkan minimal satu item peralatan.', 422);
  const days = daysBetween(startDate, endDate);

  const out = await withTx(async (client) => {
    let custId = null;
    if (email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      const c1 = await client.query('SELECT id FROM customers WHERE LOWER(email) = $1 AND deleted_at IS NULL LIMIT 1', [email]);
      if (c1.rowCount > 0) custId = c1.rows[0].id;
    }
    if (!custId) {
      const c2 = await client.query('SELECT id FROM customers WHERE whatsapp_number = $1 AND deleted_at IS NULL LIMIT 1', [wa]);
      if (c2.rowCount > 0) custId = c2.rows[0].id;
    }
    if (!custId) {
      custId = uuidv4();
      await client.query(
        `INSERT INTO customers (id, user_id, full_name, organization_name, whatsapp_number, email, status) VALUES ($1, NULL, $2, $3, $4, $5, 'Active')`,
        [custId, customerName, org || 'Individu', wa, email || null]
      );
    }
    const code = await nextDocNumber(client, 'bookings', 'booking_code', 'BK');
    const bkId = uuidv4();
    const fullNotes = notes ? `[Sumber: ${source}] ${notes}` : `[Sumber: ${source}]`;
    await client.query(
      `INSERT INTO bookings (id, booking_code, customer_id, event_type, event_name, start_date, end_date, event_time, venue_address, venue_type, estimated_guests, available_power_watt, notes, status, source)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'-',$8,$9,$10,0,$11,'Reviewing',$12)`,
      [bkId, code, custId, eventType, eventName, startDate, endDate, venue, venueType, guests, fullNotes.slice(0, 1000), source]
    );
    let inserted = 0;
    for (const it of items) {
      const eqKey = String(it?.equipmentId || it?.equipment_id || it?.sku || '').trim();
      if (!eqKey) continue;
      const eqRes = await client.query('SELECT id FROM equipment WHERE (id = $1 OR slug = $1 OR sku = $1) AND deleted_at IS NULL LIMIT 1', [eqKey]);
      if (eqRes.rowCount === 0) {
        const err = new Error(`Peralatan ${eqKey} tidak ditemukan di katalog aktif.`);
        err.code = 'EQUIPMENT_NOT_FOUND';
        err.status = 404;
        throw err;
      }
      await client.query(
        `INSERT INTO booking_items (id, booking_id, equipment_id, custom_item_name, requested_qty, duration_units) VALUES ($1,$2,$3,NULL,$4,$5)`,
        [uuidv4(), bkId, eqRes.rows[0].id, Math.min(50, Math.max(1, Number(it.qty || 1))), Math.max(1, Math.min(30, Number(it.duration || days)))]
      );
      inserted++;
    }
    if (!inserted) {
      const err = new Error('Tidak ada item peralatan valid.');
      err.code = 'EMPTY_ITEMS';
      err.status = 422;
      throw err;
    }
    await writeAuditLog(client, actor, 'MANUAL_BOOKING_CREATED', 'bookings', code, null, { source, customer: customerName, items: inserted }, clientIp(req));
    return { bookingCode: code, status: 'Reviewing', source, itemCount: inserted };
  });
  return jsonOk(res, out, null, 201);
}

export async function handleAdminUpdateBooking(req, res, bookingCode) {
  const actor = await requireAuthRoles(req, res, ['admin', 'owner']);
  if (!actor || !verifyCsrfHeader(req, res, actor)) return;
  const body = await readJsonBody(req, 32768);

  const out = await withTx(async (client) => {
    const r = await client.query('SELECT * FROM bookings WHERE booking_code = $1 AND deleted_at IS NULL FOR UPDATE', [bookingCode]);
    const bk = r.rows[0];
    if (!bk) {
      const err = new Error(`Booking ${bookingCode} tidak ditemukan.`);
      err.code = 'BOOKING_NOT_FOUND';
      err.status = 404;
      throw err;
    }
    if (['Confirmed', 'In Progress', 'Completed', 'Cancelled', 'Rejected'].includes(bk.status)) {
      const err = new Error(`Booking berstatus ${bk.status} sudah terkunci.`);
      err.code = 'BOOKING_LOCKED';
      err.status = 409;
      throw err;
    }
    const startDate = String(body.eventStart || fmtDate(bk.start_date)).trim();
    const endDate = String(body.eventEnd || fmtDate(bk.end_date)).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate) || endDate < startDate) {
      const err = new Error('Rentang tanggal acara tidak valid.');
      err.code = 'INVALID_DATE_RANGE';
      err.status = 422;
      throw err;
    }
    const days = daysBetween(startDate, endDate);
    const eventName = body.eventName !== undefined ? String(body.eventName).trim().slice(0, 160) : bk.event_name;
    const eventType = body.eventType !== undefined ? String(body.eventType).trim().slice(0, 80) : bk.event_type;
    const venue = body.venue !== undefined ? String(body.venue).trim().slice(0, 255) : bk.venue_address;
    const guests = body.guests !== undefined ? Math.min(100000, Math.max(0, Number(body.guests || 0))) : Number(bk.estimated_guests || 0);
    const notes = body.notes !== undefined ? String(body.notes).trim().slice(0, 1000) : bk.notes || '';

    await client.query(
      `UPDATE bookings SET event_name=$1, event_type=$2, start_date=$3, end_date=$4, venue_address=$5, estimated_guests=$6, notes=$7, updated_at=NOW() WHERE id=$8`,
      [eventName || bk.event_name, eventType || bk.event_type, startDate, endDate, venue || bk.venue_address, guests, notes, bk.id]
    );
    if (Array.isArray(body.items) && body.items.length > 0) {
      const resolved = [];
      for (const it of body.items.slice(0, 30)) {
        const eqKey = String(it?.equipmentId || it?.equipment_id || it?.sku || '').trim();
        if (!eqKey) continue;
        const eqRes = await client.query('SELECT id FROM equipment WHERE (id = $1 OR slug = $1 OR sku = $1) AND deleted_at IS NULL LIMIT 1', [eqKey]);
        if (eqRes.rowCount > 0) {
          resolved.push({ eid: eqRes.rows[0].id, qty: Math.min(50, Math.max(1, Number(it.qty || 1))), dur: Math.max(1, Math.min(30, Number(it.duration || days))) });
        }
      }
      if (resolved.length) {
        await client.query('DELETE FROM booking_items WHERE booking_id = $1', [bk.id]);
        for (const ri of resolved) {
          await client.query(
            `INSERT INTO booking_items (id, booking_id, equipment_id, custom_item_name, requested_qty, duration_units) VALUES ($1,$2,$3,NULL,$4,$5)`,
            [uuidv4(), bk.id, ri.eid, ri.qty, ri.dur]
          );
        }
      }
    }
    await writeAuditLog(client, actor, 'BOOKING_UPDATED', 'bookings', bookingCode, { start_date: fmtDate(bk.start_date) }, { start_date: startDate, end_date: endDate, venue }, clientIp(req));
    return { bookingCode, eventStart: startDate, eventEnd: endDate, venue };
  });
  return jsonOk(res, out);
}

export async function handleAdminCancelBooking(req, res, bookingCode) {
  const actor = await requireAuthRoles(req, res, ['admin', 'owner']);
  if (!actor || !verifyCsrfHeader(req, res, actor)) return;
  const body = await readJsonBody(req, 8192);
  const action = String(body.action || 'cancel').trim().toLowerCase();
  const targetStatus = action === 'reject' ? 'Rejected' : 'Cancelled';
  const reason = String(body.reason || '').trim().slice(0, 500);
  if (reason.length < 5) {
    return jsonErr(res, 'REASON_REQUIRED', 'Alasan penolakan atau pembatalan wajib diisi minimal 5 karakter.', 422);
  }
  const out = await withTx(async (client) => {
    const r = await client.query('SELECT id, status FROM bookings WHERE booking_code = $1 AND deleted_at IS NULL FOR UPDATE', [bookingCode]);
    const bk = r.rows[0];
    if (!bk) {
      const err = new Error(`Permintaan sewa ${bookingCode} tidak ditemukan.`);
      err.code = 'BOOKING_NOT_FOUND';
      err.status = 404;
      throw err;
    }
    if (['Completed', 'Cancelled', 'Rejected'].includes(bk.status)) {
      const err = new Error(`Booking berstatus ${bk.status} tidak dapat diubah lagi.`);
      err.code = 'INVALID_STATE';
      err.status = 409;
      throw err;
    }
    await client.query('UPDATE bookings SET status=$1, rejection_or_cancel_reason=$2, updated_at=NOW() WHERE id=$3', [targetStatus, reason, bk.id]);
    const roRes = await client.query('SELECT id FROM rental_orders WHERE booking_id = $1 FOR UPDATE', [bk.id]);
    let releasedLocks = 0;
    for (const ro of roRes.rows) {
      const lk = await client.query(
        `UPDATE equipment_availability SET allocation_status = 'Released' WHERE rental_order_id = $1 AND allocation_status IN ('Locked', 'Dispatched')`,
        [ro.id]
      );
      releasedLocks += lk.rowCount || 0;
      await client.query(`UPDATE rental_orders SET status = 'Cancelled' WHERE id = $1 AND status NOT IN ('Completed', 'Cancelled')`, [ro.id]);
      await client.query(`UPDATE invoices SET payment_status = 'Cancelled' WHERE rental_order_id = $1 AND payment_status IN ('Unpaid', 'Overdue')`, [ro.id]);
    }
    await writeAuditLog(client, actor, targetStatus === 'Rejected' ? 'BOOKING_REJECTED' : 'BOOKING_CANCELLED', 'bookings', bookingCode, { status: bk.status }, { status: targetStatus, reason, released_locks: releasedLocks }, clientIp(req));
    return { bookingCode, status: targetStatus, reason, releasedLocks };
  });
  return jsonOk(res, out);
}

export async function handleCreateQuotation(req, res) {
  const actor = await requireAuthRoles(req, res, ['admin', 'owner']);
  if (!actor || !verifyCsrfHeader(req, res, actor)) return;
  const body = await readJsonBody(req, 32768);
  const bookingCode = String(body.booking_code || '').trim().toUpperCase();
  if (!bookingCode) return jsonErr(res, 'VALIDATION_ERROR', 'booking_code wajib diisi.', 422);

  const bkRes = await query('SELECT * FROM bookings WHERE booking_code = $1 AND deleted_at IS NULL LIMIT 1', [bookingCode]);
  const bk = bkRes.rows[0];
  if (!bk) return jsonErr(res, 'BOOKING_NOT_FOUND', `Permintaan sewa ${bookingCode} tidak ditemukan.`, 404);
  const itemsMap = await fetchBookingItemsMap([String(bk.id).trim()]);
  const bkItems = itemsMap.get(String(bk.id).trim()) || [];
  if (!bkItems.length) return jsonErr(res, 'EMPTY_BOOKING_ITEMS', 'Permintaan sewa tidak memiliki item peralatan.', 422);

  let subtotal = 0;
  const snapshot = bkItems.map((it) => {
    subtotal += it.unitPrice * it.qty * it.duration;
    return { equipmentId: it.equipmentId, sku: it.sku, name: it.name, qty: it.qty, duration: it.duration, unitPrice: it.unitPrice };
  });
  const feeLabel = String(body.fee_label || 'Transportasi & Instalasi DIY').trim().slice(0, 120);
  const feeAmount = Math.max(0, Number(body.fee_amount || 0));
  const discount = Math.max(0, Number(body.discount || 0));
  const discountReason = String(body.discount_reason || '').trim().slice(0, 200);
  if (discount > 0 && !discountReason) {
    return jsonErr(res, 'DISCOUNT_REASON_REQUIRED', 'Alasan diskon wajib diisi apabila potongan harga lebih dari Rp 0.', 422);
  }
  const additionalFees = feeAmount > 0 ? [{ label: feeLabel || 'Biaya Tambahan', amount: feeAmount }] : [];
  const grandTotal = Math.max(0, subtotal + feeAmount - discount);
  const dpPercent = Math.min(100, Math.max(10, Number(body.dp_percent || 40)));
  let validUntil = String(body.valid_until || addDaysIso(5)).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(validUntil)) validUntil = addDaysIso(5);
  const terms = String(body.terms_text || 'Harga mencakup instalasi, pengujian audio/visual, operator standby, dan bongkar pasca acara. DP diperlukan untuk penguncian jadwal.').trim().slice(0, 1500);

  const out = await withTx(async (client) => {
    const vRes = await client.query('SELECT COALESCE(MAX(version_no), 0)::int AS mv FROM quotations WHERE booking_id = $1', [bk.id]);
    const versionNo = Number(vRes.rows[0]?.mv || 0) + 1;
    const sup = await client.query(`UPDATE quotations SET status = 'Superseded' WHERE booking_id = $1 AND status IN ('Draft', 'Sent')`, [bk.id]);
    const qtNumber = await nextDocNumber(client, 'quotations', 'quotation_number', 'QT');
    const qtId = uuidv4();
    await client.query(
      `INSERT INTO quotations (id, quotation_number, booking_id, customer_id, version_no, items_snapshot_json, subtotal, additional_fees_json, discount_amount, discount_reason, grand_total, dp_percentage, valid_until, terms_text, status, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'Sent',$15)`,
      [qtId, qtNumber, bk.id, bk.customer_id, versionNo, JSON.stringify(snapshot), subtotal, JSON.stringify(additionalFees), discount, discountReason, grandTotal, dpPercent, validUntil, terms, actor.id]
    );
    await client.query(`UPDATE bookings SET status = 'Quotation Sent', updated_at = NOW() WHERE id = $1`, [bk.id]);
    await writeAuditLog(client, actor, 'CREATE_QUOTATION', 'quotations', qtNumber, null, { booking_code: bookingCode, grand_total: grandTotal, version: versionNo }, clientIp(req));
    return { id: qtId, number: qtNumber, bookingId: bookingCode, version: versionNo, subtotal, additionalFees, discount, grandTotal, dpPercent, validUntil, status: 'Sent', supersededCount: sup.rowCount || 0 };
  });
  return jsonOk(res, out, null, 201);
}

export async function handleApproveQuotation(req, res, quotationNumber) {
  const actor = await requireAuthRoles(req, res, ['customer', 'admin', 'owner']);
  if (!actor || !verifyCsrfHeader(req, res, actor)) return;
  const r = await query(
    `SELECT q.*, b.booking_code, b.status AS booking_status, c.user_id AS owner_user_id, c.email AS owner_email
     FROM quotations q INNER JOIN bookings b ON b.id = q.booking_id INNER JOIN customers c ON c.id = q.customer_id
     WHERE q.quotation_number = $1 LIMIT 1`,
    [quotationNumber]
  );
  const qt = r.rows[0];
  if (!qt) return jsonErr(res, 'QUOTATION_NOT_FOUND', `Quotation ${quotationNumber} tidak ditemukan.`, 404);
  if (actor.role === 'customer') {
    const owns = (qt.owner_user_id && String(qt.owner_user_id).trim() === actor.id) || (qt.owner_email && qt.owner_email.toLowerCase() === actor.email.toLowerCase());
    if (!owns) return jsonErr(res, 'FORBIDDEN', 'Anda tidak memiliki izin menyetujui quotation pelanggan lain.', 403);
  }
  if (qt.status === 'Approved') return jsonOk(res, { number: quotationNumber, bookingId: qt.booking_code, status: 'Approved' });
  if (!['Sent', 'Draft'].includes(qt.status)) return jsonErr(res, 'INVALID_STATE', `Quotation berstatus ${qt.status} tidak dapat disetujui.`, 422);

  await withTx(async (client) => {
    await client.query(`UPDATE quotations SET status = 'Approved', approved_at = NOW() WHERE id = $1`, [qt.id]);
    if (!['Confirmed', 'In Progress', 'Completed'].includes(qt.booking_status)) {
      await client.query(`UPDATE bookings SET status = 'Approved', updated_at = NOW() WHERE id = $1`, [qt.booking_id]);
    }
    await writeAuditLog(client, actor, 'APPROVE_QUOTATION', 'quotations', quotationNumber, { status: qt.status }, { status: 'Approved', booking_code: qt.booking_code }, clientIp(req));
  });
  return jsonOk(res, { number: quotationNumber, bookingId: qt.booking_code, status: 'Approved' });
}

export async function handleCreateRentalOrder(req, res) {
  const actor = await requireAuthRoles(req, res, ['admin', 'owner']);
  if (!actor || !verifyCsrfHeader(req, res, actor)) return;
  const body = await readJsonBody(req, 16384);
  const bookingCode = String(body.booking_code || '').trim().toUpperCase();
  if (!bookingCode) return jsonErr(res, 'VALIDATION_ERROR', 'booking_code wajib diisi.', 422);

  const out = await withTx(async (client) => {
    const bkRes = await client.query('SELECT * FROM bookings WHERE booking_code = $1 AND deleted_at IS NULL FOR UPDATE', [bookingCode]);
    const bk = bkRes.rows[0];
    if (!bk) {
      const err = new Error(`Permintaan ${bookingCode} tidak ditemukan.`);
      err.code = 'BOOKING_NOT_FOUND';
      err.status = 404;
      throw err;
    }
    const dup = await client.query('SELECT order_number FROM rental_orders WHERE booking_id = $1 LIMIT 1', [bk.id]);
    if (dup.rowCount > 0) {
      const err = new Error(`Permintaan ${bookingCode} sudah terkonfirmasi sebagai ${dup.rows[0].order_number}.`);
      err.code = 'ALREADY_CONFIRMED';
      err.status = 409;
      throw err;
    }
    const qtRes = await client.query(`SELECT * FROM quotations WHERE booking_id = $1 AND status = 'Approved' ORDER BY version_no DESC LIMIT 1`, [bk.id]);
    const qt = qtRes.rows[0];
    if (!qt && bk.status !== 'Approved') {
      const err = new Error('Konfirmasi pesanan hanya dapat dilakukan setelah Quotation berstatus Approved.');
      err.code = 'QUOTATION_NOT_APPROVED';
      err.status = 422;
      throw err;
    }
    const biRes = await client.query('SELECT * FROM booking_items WHERE booking_id = $1', [bk.id]);
    if (biRes.rowCount === 0) {
      const err = new Error('Tidak ada peralatan yang bisa dikunci.');
      err.code = 'EMPTY_BOOKING_ITEMS';
      err.status = 422;
      throw err;
    }
    const startDate = fmtDate(bk.start_date);
    const endDate = fmtDate(bk.end_date || bk.start_date);
    const resolved = [];
    const conflicts = [];
    let subtotal = 0;
    for (const it of biRes.rows) {
      if (!it.equipment_id) continue;
      const eqRes = await client.query('SELECT * FROM equipment WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [it.equipment_id]);
      const eq = eqRes.rows[0];
      if (!eq) continue;
      const aRes = await client.query(
        `SELECT COALESCE(SUM(allocated_qty), 0)::int AS booked FROM equipment_availability
         WHERE equipment_id = $1 AND allocation_status IN ('Locked', 'Dispatched') AND NOT (end_date < $2::date OR start_date > $3::date)`,
        [eq.id, startDate, endDate]
      );
      const booked = Number(aRes.rows[0]?.booked || 0);
      const available = Math.max(0, Number(eq.total_units) - Number(eq.maintenance_units) - Number(eq.damaged_units) - Number(eq.buffer_units) - booked);
      const qty = Math.max(1, Number(it.requested_qty || 1));
      const dur = Math.max(1, Number(it.duration_units || 1));
      if (available < qty) conflicts.push({ sku: eq.sku, name: eq.name, requested: qty, available });
      const unitPrice = Number(eq.unit_price || 0);
      subtotal += unitPrice * qty * dur;
      resolved.push({ eq, qty, dur, unitPrice, lineSub: unitPrice * qty * dur });
    }
    if (conflicts.length > 0) {
      const err = new Error('Stok peralatan tidak mencukupi pada rentang tanggal yang dipilih.');
      err.code = 'INSUFFICIENT_STOCK';
      err.status = 409;
      err.details = { conflicts };
      throw err;
    }
    const feesTotal = qt ? decodeJsonCol(qt.additional_fees_json, []).reduce((s, f) => s + Number(f.amount || 0), 0) : 0;
    const discount = qt ? Number(qt.discount_amount || 0) : 0;
    const grandTotal = qt ? Number(qt.grand_total || subtotal) : Math.max(0, subtotal + feesTotal - discount);
    const roId = uuidv4();
    const roNo = await nextDocNumber(client, 'rental_orders', 'order_number', 'RO');
    await client.query(
      `INSERT INTO rental_orders (id, order_number, booking_id, quotation_id, customer_id, status, subtotal, additional_fees_total, discount_amount, grand_total, confirmed_by, prep_checked_json)
       VALUES ($1,$2,$3,$4,$5,'Confirmed',$6,$7,$8,$9,$10,'[]')`,
      [roId, roNo, bk.id, qt?.id || null, bk.customer_id, subtotal, feesTotal, discount, grandTotal, actor.id]
    );
    for (const ri of resolved) {
      await client.query(
        `INSERT INTO rental_order_items (id, rental_order_id, equipment_id, sku_snapshot, name_snapshot, specs_snapshot_json, qty, duration_units, unit_price_snapshot, line_subtotal)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [uuidv4(), roId, ri.eq.id, ri.eq.sku, ri.eq.name, ri.eq.specs_json, ri.qty, ri.dur, ri.unitPrice, ri.lineSub]
      );
      await client.query(
        `INSERT INTO equipment_availability (id, equipment_id, rental_order_id, start_date, end_date, allocated_qty, allocation_status)
         VALUES ($1,$2,$3,$4,$5,$6,'Locked')`,
        [uuidv4(), ri.eq.id, roId, startDate, endDate, ri.qty]
      );
    }
    await client.query(`UPDATE bookings SET status = 'Confirmed', updated_at = NOW() WHERE id = $1`, [bk.id]);
    await writeAuditLog(client, actor, 'CONFIRM_RENTAL_ORDER', 'rental_orders', roNo, null, { booking_code: bookingCode, locked_items: resolved.length }, clientIp(req));
    return { id: roId, orderNumber: roNo, bookingId: bookingCode, status: 'Confirmed', lockedItems: resolved.length, grandTotal };
  });
  return jsonOk(res, out, null, 201);
}

export async function handleUpdatePrep(req, res, orderNumber) {
  const actor = await requireAuthRoles(req, res, ['staff', 'admin', 'owner']);
  if (!actor || !verifyCsrfHeader(req, res, actor)) return;
  const body = await readJsonBody(req, 16384);
  const roRes = await query('SELECT id FROM rental_orders WHERE order_number = $1 LIMIT 1', [orderNumber]);
  if (roRes.rowCount === 0) return jsonErr(res, 'ORDER_NOT_FOUND', `Rental Order ${orderNumber} tidak ditemukan.`, 404);
  const checked = Array.isArray(body.checked_ids) ? [...new Set(body.checked_ids.map(String))] : [];
  await query('UPDATE rental_orders SET prep_checked_json = $1 WHERE id = $2', [JSON.stringify(checked), roRes.rows[0].id]);
  await writeAuditLog({ query }, actor, 'UPDATE_PREP_CHECKLIST', 'rental_orders', orderNumber, null, { checked_count: checked.length }, clientIp(req));
  return jsonOk(res, { orderNumber, prepChecked: checked });
}

export async function handleDispatchOrder(req, res, orderNumber) {
  const actor = await requireAuthRoles(req, res, ['staff', 'admin', 'owner']);
  if (!actor || !verifyCsrfHeader(req, res, actor)) return;
  const body = await readJsonBody(req, 16384);
  const out = await withTx(async (client) => {
    const roRes = await client.query('SELECT * FROM rental_orders WHERE order_number = $1 FOR UPDATE', [orderNumber]);
    const ro = roRes.rows[0];
    if (!ro) { const e = new Error('Order tidak ditemukan.'); e.code = 'ORDER_NOT_FOUND'; e.status = 404; throw e; }
    if (ro.status !== 'Confirmed') { const e = new Error(`Pesanan berstatus ${ro.status} tidak dapat dikirim ulang.`); e.code = 'INVALID_STATE'; e.status = 422; throw e; }
    const itRes = await client.query('SELECT roi.equipment_id, e.slug FROM rental_order_items roi LEFT JOIN equipment e ON e.id = roi.equipment_id WHERE roi.rental_order_id = $1', [ro.id]);
    const checked = Array.isArray(body.checked_ids) ? [...new Set(body.checked_ids.map(String))] : decodeJsonCol(ro.prep_checked_json, []);
    for (const it of itRes.rows) {
      if (!checked.includes(String(it.slug || '')) && !checked.includes(String(it.equipment_id || ''))) {
        const e = new Error('Seluruh item packing list harus dicentang siap muat sebelum konfirmasi pengiriman.');
        e.code = 'PREP_INCOMPLETE';
        e.status = 422;
        throw e;
      }
    }
    await client.query(`UPDATE rental_orders SET status = 'In Progress', prep_checked_json = $1, dispatched_at = NOW() WHERE id = $2`, [JSON.stringify(checked), ro.id]);
    await client.query('UPDATE rental_order_items SET dispatched_qty = qty WHERE rental_order_id = $1', [ro.id]);
    await client.query(`UPDATE equipment_availability SET allocation_status = 'Dispatched' WHERE rental_order_id = $1`, [ro.id]);
    await client.query(`UPDATE bookings SET status = 'In Progress', updated_at = NOW() WHERE id = $1`, [ro.booking_id]);
    await writeAuditLog(client, actor, 'DISPATCH_ORDER', 'rental_orders', orderNumber, { status: 'Confirmed' }, { status: 'In Progress' }, clientIp(req));
    return { orderNumber, status: 'In Progress', dispatchedAt: fmtDateTime(new Date()) };
  });
  return jsonOk(res, out);
}

export async function handleReturnOrder(req, res, orderNumber) {
  const actor = await requireAuthRoles(req, res, ['staff', 'admin', 'owner']);
  if (!actor || !verifyCsrfHeader(req, res, actor)) return;
  const body = await readJsonBody(req, 32768);
  const out = await withTx(async (client) => {
    const roRes = await client.query('SELECT * FROM rental_orders WHERE order_number = $1 FOR UPDATE', [orderNumber]);
    const ro = roRes.rows[0];
    if (!ro) { const e = new Error('Order tidak ditemukan.'); e.code = 'ORDER_NOT_FOUND'; e.status = 404; throw e; }
    if (!['In Progress', 'Confirmed'].includes(ro.status)) { const e = new Error(`Pesanan berstatus ${ro.status} tidak dapat diproses.`); e.code = 'INVALID_STATE'; e.status = 422; throw e; }
    const condMap = new Map();
    for (const c of Array.isArray(body.conditions) ? body.conditions : []) {
      const k = String(c?.equipment_id || c?.equipmentId || '');
      if (k) condMap.set(k, { condition: ['Layak Pakai', 'Perlu Servis', 'Rusak'].includes(c.condition) ? c.condition : 'Layak Pakai', note: String(c.note || '').trim().slice(0, 400) });
    }
    const itRes = await client.query(
      `SELECT roi.*, e.slug, e.total_units, e.maintenance_units, e.damaged_units
       FROM rental_order_items roi INNER JOIN equipment e ON e.id = roi.equipment_id WHERE roi.rental_order_id = $1`,
      [ro.id]
    );
    let createdMaintenance = 0;
    for (const it of itRes.rows) {
      const entry = condMap.get(String(it.slug)) || condMap.get(String(it.equipment_id)) || { condition: 'Layak Pakai', note: '' };
      await client.query('UPDATE rental_order_items SET returned_qty = qty, return_condition = $1 WHERE id = $2', [entry.condition, it.id]);
      if (entry.condition === 'Perlu Servis' || entry.condition === 'Rusak') {
        const affQty = Math.max(1, Math.min(Number(it.qty), Number(it.total_units)));
        const issue = entry.note || `Laporan pengembalian ${orderNumber}: kondisi ${entry.condition} pada ${it.name_snapshot}.`;
        await client.query(
          `INSERT INTO maintenance_records (id, equipment_id, rental_order_id, reported_by, affected_qty, issue_description, maintenance_status) VALUES ($1,$2,$3,$4,$5,$6,'Open')`,
          [uuidv4(), it.equipment_id, ro.id, actor.id, affQty, issue]
        );
        createdMaintenance++;
        if (entry.condition === 'Perlu Servis') {
          await client.query('UPDATE equipment SET maintenance_units = LEAST(total_units - damaged_units, maintenance_units + 1) WHERE id = $1', [it.equipment_id]);
        } else {
          await client.query('UPDATE equipment SET damaged_units = LEAST(total_units - maintenance_units, damaged_units + 1) WHERE id = $1', [it.equipment_id]);
        }
      }
    }
    await client.query(`UPDATE equipment_availability SET allocation_status = 'Released' WHERE rental_order_id = $1`, [ro.id]);
    await client.query(`UPDATE rental_orders SET status = 'Completed', returned_at = NOW() WHERE id = $1`, [ro.id]);
    await client.query(`UPDATE bookings SET status = 'Completed', updated_at = NOW() WHERE id = $1`, [ro.booking_id]);
    await writeAuditLog(client, actor, 'RECORD_RETURN', 'rental_orders', orderNumber, { status: ro.status }, { status: 'Completed', maintenance_created: createdMaintenance }, clientIp(req));
    return { orderNumber, status: 'Completed', returnedAt: fmtDateTime(new Date()), maintenanceCreated: createdMaintenance };
  });
  return jsonOk(res, out);
}

export async function handleSaveOrderSchedule(req, res, orderNumber) {
  const actor = await requireAuthRoles(req, res, ['admin', 'owner']);
  if (!actor || !verifyCsrfHeader(req, res, actor)) return;
  const body = await readJsonBody(req, 16384);
  const leadStaffId = String(body.leadStaffId || '').trim() || null;
  const fleetVehicle = String(body.fleetVehicle || '').trim().slice(0, 120) || null;
  const notes = String(body.notes || '').trim().slice(0, 500) || null;

  const out = await withTx(async (client) => {
    const roRes = await client.query(
      `SELECT ro.id, ro.booking_id, b.venue_address FROM rental_orders ro INNER JOIN bookings b ON b.id = ro.booking_id WHERE ro.order_number = $1 LIMIT 1`,
      [orderNumber]
    );
    const ro = roRes.rows[0];
    if (!ro) { const e = new Error('Order tidak ditemukan.'); e.code = 'ORDER_NOT_FOUND'; e.status = 404; throw e; }
    if (leadStaffId) {
      const sc = await client.query('SELECT id FROM staff WHERE id = $1 AND deleted_at IS NULL LIMIT 1', [leadStaffId]);
      if (sc.rowCount === 0) { const e = new Error('PIC kru tidak ditemukan.'); e.code = 'STAFF_NOT_FOUND'; e.status = 404; throw e; }
    }
    await client.query('UPDATE bookings SET assigned_staff_id = $1, updated_at = NOW() WHERE id = $2', [leadStaffId, ro.booking_id]);
    await client.query('DELETE FROM event_schedules WHERE rental_order_id = $1', [ro.id]);
    const entries = [
      { type: 'Loading', at: body.loadingAt },
      { type: 'Check Sound', at: body.checksoundAt },
      { type: 'Bongkaran', at: body.teardownAt },
    ];
    let count = 0;
    for (const en of entries) {
      let rawAt = String(en.at || '').trim().replace('T', ' ');
      if (!rawAt || !/^\d{4}-\d{2}-\d{2}( \d{2}:\d{2}(:\d{2})?)?$/.test(rawAt)) continue;
      if (rawAt.length === 10) rawAt += ' 08:00:00';
      else if (rawAt.length === 16) rawAt += ':00';
      await client.query(
        `INSERT INTO event_schedules (id, rental_order_id, schedule_type, scheduled_at, venue_address, lead_staff_id, fleet_vehicle, status, notes)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'Scheduled',$8)`,
        [uuidv4(), ro.id, en.type, rawAt, ro.venue_address, leadStaffId, fleetVehicle, notes]
      );
      count++;
    }
    await writeAuditLog(client, actor, 'ORDER_SCHEDULE_SAVED', 'rental_orders', orderNumber, null, { lead_staff_id: leadStaffId, fleet_vehicle: fleetVehicle, schedules_count: count }, clientIp(req));
    return { orderNumber, leadStaffId, fleetVehicle, schedulesCount: count };
  });
  return jsonOk(res, out);
}

export async function handleResolveMaintenance(req, res, recordId) {
  const actor = await requireAuthRoles(req, res, ['admin', 'staff', 'owner']);
  if (!actor || !verifyCsrfHeader(req, res, actor)) return;
  const body = await readJsonBody(req, 4096);
  const resNote = String(body.resolutionNotes || '').trim().slice(0, 300);

  const out = await withTx(async (client) => {
    const r = await client.query(
      `SELECT m.*, e.sku, e.maintenance_units, e.damaged_units FROM maintenance_records m INNER JOIN equipment e ON e.id = m.equipment_id WHERE m.id = $1 FOR UPDATE`,
      [recordId]
    );
    const mnt = r.rows[0];
    if (!mnt) { const e = new Error('Catatan perawatan tidak ditemukan.'); e.code = 'MAINTENANCE_NOT_FOUND'; e.status = 404; throw e; }
    if (mnt.maintenance_status === 'Resolved') { const e = new Error('Sudah diselesaikan sebelumnya.'); e.code = 'ALREADY_RESOLVED'; e.status = 409; throw e; }
    const newDesc = resNote ? `${mnt.issue_description} | Selesai: ${resNote}`.slice(0, 1000) : mnt.issue_description;
    await client.query(`UPDATE maintenance_records SET maintenance_status = 'Resolved', resolved_at = NOW(), issue_description = $1 WHERE id = $2`, [newDesc, recordId]);
    const qty = Math.max(1, Number(mnt.affected_qty || 1));
    const isDmg = /rusak/i.test(String(mnt.issue_description || '')) && Number(mnt.damaged_units || 0) > 0;
    if (isDmg) await client.query('UPDATE equipment SET damaged_units = GREATEST(0, damaged_units - $1) WHERE id = $2', [qty, mnt.equipment_id]);
    else await client.query('UPDATE equipment SET maintenance_units = GREATEST(0, maintenance_units - $1) WHERE id = $2', [qty, mnt.equipment_id]);
    await writeAuditLog(client, actor, 'MAINTENANCE_RESOLVED', 'maintenance_records', recordId, { status: mnt.maintenance_status }, { status: 'Resolved', sku: mnt.sku }, clientIp(req));
    return { id: recordId, maintenanceStatus: 'Resolved', resolvedAt: fmtDateTime(new Date()) };
  });
  return jsonOk(res, out);
}

export async function handleCreateInvoice(req, res) {
  const actor = await requireAuthRoles(req, res, ['admin', 'owner']);
  if (!actor || !verifyCsrfHeader(req, res, actor)) return;
  const body = await readJsonBody(req, 8192);
  const orderNumber = String(body.order_number || '').trim().toUpperCase();
  const invType = ['DP', 'Pelunasan', 'Full'].includes(body.invoice_type) ? body.invoice_type : 'DP';
  if (!orderNumber) return jsonErr(res, 'VALIDATION_ERROR', 'order_number wajib diisi.', 422);

  const out = await withTx(async (client) => {
    const roRes = await client.query(
      `SELECT ro.*, b.booking_code, b.start_date, q.dp_percentage FROM rental_orders ro INNER JOIN bookings b ON b.id = ro.booking_id LEFT JOIN quotations q ON q.id = ro.quotation_id WHERE ro.order_number = $1 FOR UPDATE`,
      [orderNumber]
    );
    const ro = roRes.rows[0];
    if (!ro) { const e = new Error(`Order ${orderNumber} tidak ditemukan.`); e.code = 'ORDER_NOT_FOUND'; e.status = 404; throw e; }
    const dup = await client.query('SELECT invoice_number, total_amount, dp_required_amount, remaining_amount, payment_status, due_date FROM invoices WHERE rental_order_id = $1 LIMIT 1', [ro.id]);
    if (dup.rowCount > 0) {
      const ex = dup.rows[0];
      return { number: ex.invoice_number, orderNumber, bookingId: ro.booking_code, totalAmount: Number(ex.total_amount), dpRequired: Number(ex.dp_required_amount), remainingAmount: Number(ex.remaining_amount), paymentStatus: ex.payment_status, dueDate: fmtDate(ex.due_date) };
    }
    const total = Number(ro.grand_total || 0);
    const dpPct = Number(ro.dp_percentage || 40);
    const dpRequired = invType === 'Full' ? total : Math.round((total * dpPct) / 100);
    const dueDate = fmtDate(ro.start_date) || addDaysIso(7);
    const invId = uuidv4();
    const invNo = await nextDocNumber(client, 'invoices', 'invoice_number', 'INV');
    await client.query(
      `INSERT INTO invoices (id, invoice_number, rental_order_id, customer_id, invoice_type, total_amount, dp_required_amount, verified_paid_amount, remaining_amount, payment_status, due_date, issued_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,0,$6,'Unpaid',$8,$9)`,
      [invId, invNo, ro.id, ro.customer_id, invType, total, dpRequired, dueDate, actor.id]
    );
    await writeAuditLog(client, actor, 'CREATE_INVOICE', 'invoices', invNo, null, { order_number: orderNumber, total_amount: total }, clientIp(req));
    return { id: invId, number: invNo, orderNumber, bookingId: ro.booking_code, totalAmount: total, dpRequired, remainingAmount: total, paymentStatus: 'Unpaid', dueDate };
  });
  return jsonOk(res, out, null, 201);
}

export async function handleUploadPaymentProof(req, res) {
  const actor = await requireAuthRoles(req, res, ['customer', 'admin', 'owner']);
  if (!actor || !verifyCsrfHeader(req, res, actor)) return;
  const { fields, files } = await parseMultipart(req);
  const file = files.proof_file;
  if (!file) return jsonErr(res, 'MISSING_PROOF_FILE', 'File bukti pembayaran (proof_file) wajib dilampirkan.', 422);
  const invoiceNumber = String(fields.invoice_number || '').trim().toUpperCase();
  if (!invoiceNumber) return jsonErr(res, 'VALIDATION_ERROR', 'invoice_number wajib diisi.', 422);

  const invRes = await query(
    `SELECT i.*, c.user_id AS owner_user_id, c.email AS owner_email FROM invoices i INNER JOIN customers c ON c.id = i.customer_id WHERE i.invoice_number = $1 LIMIT 1`,
    [invoiceNumber]
  );
  const inv = invRes.rows[0];
  if (!inv) return jsonErr(res, 'INVOICE_NOT_FOUND', `Invoice ${invoiceNumber} tidak ditemukan.`, 404);
  if (actor.role === 'customer') {
    const owns = (inv.owner_user_id && String(inv.owner_user_id).trim() === actor.id) || (inv.owner_email && inv.owner_email.toLowerCase() === actor.email.toLowerCase());
    if (!owns) return jsonErr(res, 'FORBIDDEN', 'Anda tidak memiliki izin mengunggah bukti untuk invoice pelanggan lain.', 403);
  }
  const amount = Number(fields.amount || 0);
  if (amount <= 0 || amount > Number(inv.remaining_amount) + 0.01) {
    return jsonErr(res, 'INVALID_AMOUNT', 'Nominal transfer harus lebih dari Rp 0 dan tidak melebihi sisa tagihan.', 422);
  }
  const refNo = String(fields.reference_no || '').trim().slice(0, 120);
  if (!refNo) return jsonErr(res, 'VALIDATION_ERROR', 'Nomor referensi transfer wajib diisi.', 422);
  const dup = await query('SELECT 1 FROM payments WHERE LOWER(reference_no) = $1 LIMIT 1', [refNo.toLowerCase()]);
  if (dup.rowCount > 0) return jsonErr(res, 'DUPLICATE_REFERENCE', `Nomor referensi ${refNo} sudah pernah tercatat (BR-016).`, 409);

  const out = await withTx(async (client) => {
    const stored = await saveUploadedFile(client, file, 'payment_proof', ALLOWED_PROOF_MIMES);
    const payId = uuidv4();
    const payCode = await nextDocNumber(client, 'payments', 'payment_code', 'PAY');
    const stage = ['DP', 'Pelunasan', 'Full'].includes(fields.stage) ? fields.stage : 'DP';
    const method = String(fields.method || 'Transfer Bank').trim().slice(0, 64);
    await client.query(
      `INSERT INTO payments (id, payment_code, receipt_number, invoice_id, payment_stage, amount, payment_date, payment_method, reference_no, proof_file_url, verification_status, notes)
       VALUES ($1,$2,NULL,$3,$4,$5,$6,$7,$8,$9,'Pending',$10)`,
      [payId, payCode, inv.id, stage, amount, todayIso(), method, refNo, stored.id, String(fields.notes || 'Menunggu verifikasi Admin.').slice(0, 500)]
    );
    await writeAuditLog(client, actor, 'SUBMIT_PAYMENT_PROOF', 'payments', payCode, null, { invoice_number: invoiceNumber, amount }, clientIp(req));
    return { id: payId, code: payCode, invoiceNumber, stage, amount, reference: refNo, status: 'Pending', proofUrl: `./api/v1/payments/${encodeURIComponent(payCode)}/proof` };
  });
  return jsonOk(res, out, null, 201);
}

export async function handleServePaymentProof(req, res, paymentCode) {
  const actor = await requireAuthRoles(req, res, ['customer', 'admin', 'owner']);
  if (!actor) return;
  const r = await query(
    `SELECT p.proof_file_url, c.user_id AS owner_user_id, c.email AS owner_email
     FROM payments p INNER JOIN invoices i ON i.id = p.invoice_id INNER JOIN customers c ON c.id = i.customer_id
     WHERE p.payment_code = $1 LIMIT 1`,
    [paymentCode]
  );
  const row = r.rows[0];
  if (!row || !row.proof_file_url) return jsonErr(res, 'PROOF_NOT_FOUND', 'Bukti pembayaran tidak ditemukan.', 404);
  if (actor.role === 'customer') {
    const owns = (row.owner_user_id && String(row.owner_user_id).trim() === actor.id) || (row.owner_email && row.owner_email.toLowerCase() === actor.email.toLowerCase());
    if (!owns) return jsonErr(res, 'FORBIDDEN', 'Akses ditolak.', 403);
  }
  const fRes = await query(`SELECT mime_type, filename, data FROM uploaded_files WHERE id = $1 AND bucket = 'payment_proof' LIMIT 1`, [row.proof_file_url]);
  const f = fRes.rows[0];
  if (!f) return jsonErr(res, 'PROOF_NOT_FOUND', 'Berkas bukti tidak tersedia.', 404);
  res.status(200);
  res.setHeader('Content-Type', f.mime_type);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(f.data);
}

export async function handleVerifyPayment(req, res) {
  const actor = await requireAuthRoles(req, res, ['admin', 'owner']);
  if (!actor || !verifyCsrfHeader(req, res, actor)) return;
  const ct = String(req.headers?.['content-type'] || '').toLowerCase();
  const isMultipart = ct.includes('multipart/form-data');
  let body = {};
  let proofFile = null;
  if (isMultipart) {
    const mp = await parseMultipart(req);
    body = mp.fields;
    proofFile = mp.files.proof_file || null;
  } else {
    body = await readJsonBody(req, 32768);
  }
  const existingCode = String(body.payment_code || '').trim().toUpperCase();

  const out = await withTx(async (client) => {
    if (existingCode) {
      const pRes = await client.query(`SELECT p.*, i.invoice_number, i.remaining_amount FROM payments p INNER JOIN invoices i ON i.id = p.invoice_id WHERE p.payment_code = $1 FOR UPDATE`, [existingCode]);
      const pay = pRes.rows[0];
      if (!pay) { const e = new Error(`Pembayaran ${existingCode} tidak ditemukan.`); e.code = 'PAYMENT_NOT_FOUND'; e.status = 404; throw e; }
      if (pay.verification_status === 'Verified') return { status: 200, data: { code: pay.payment_code, receiptNumber: pay.receipt_number, invoiceNumber: pay.invoice_number, status: 'Verified' } };
      if (Number(pay.amount) > Number(pay.remaining_amount) + 0.01) { const e = new Error('Nominal melebihi sisa tagihan.'); e.code = 'OVERPAYMENT_BLOCKED'; e.status = 422; throw e; }
      const rcp = await nextDocNumber(client, 'payments', 'receipt_number', 'RCP');
      await client.query(`UPDATE payments SET verification_status='Verified', receipt_number=$1, verified_by=$2, verified_at=NOW(), notes=$3 WHERE id=$4`, [rcp, actor.id, String(body.notes || pay.notes || `Terverifikasi oleh ${actor.role}`).slice(0, 500), pay.id]);
      const totals = await recalcInvoiceTotals(client, pay.invoice_id);
      await writeAuditLog(client, actor, 'VERIFY_PAYMENT', 'payments', rcp, { status: 'Pending' }, { payment_code: existingCode, amount: Number(pay.amount), invoice_status: totals.paymentStatus }, clientIp(req));
      return { status: 200, data: { code: existingCode, receiptNumber: rcp, invoiceNumber: pay.invoice_number, amount: Number(pay.amount), status: 'Verified', invoiceTotals: totals } };
    }
    const invoiceNumber = String(body.invoice_number || '').trim().toUpperCase();
    const amount = Number(body.amount || 0);
    const stage = ['DP', 'Pelunasan', 'Full'].includes(body.stage) ? body.stage : 'DP';
    const method = String(body.method || 'Transfer BCA').trim().slice(0, 64);
    const refNo = String(body.reference_no || '').trim().slice(0, 120);
    if (!invoiceNumber || !refNo || amount <= 0) { const e = new Error('invoice_number, reference_no, dan nominal (> 0) wajib diisi.'); e.code = 'VALIDATION_ERROR'; e.status = 422; throw e; }
    const invRes = await client.query('SELECT * FROM invoices WHERE invoice_number = $1 FOR UPDATE', [invoiceNumber]);
    const inv = invRes.rows[0];
    if (!inv) { const e = new Error(`Invoice ${invoiceNumber} tidak ditemukan.`); e.code = 'INVOICE_NOT_FOUND'; e.status = 404; throw e; }
    if (amount > Number(inv.remaining_amount) + 0.01) { const e = new Error('Nominal melebihi sisa tagihan.'); e.code = 'OVERPAYMENT_BLOCKED'; e.status = 422; throw e; }
    const dupRef = await client.query('SELECT 1 FROM payments WHERE LOWER(reference_no) = $1 LIMIT 1', [refNo.toLowerCase()]);
    if (dupRef.rowCount > 0) { const e = new Error(`Nomor referensi ${refNo} sudah pernah tercatat.`); e.code = 'DUPLICATE_REFERENCE'; e.status = 409; throw e; }
    let proofId = null;
    if (proofFile) {
      const saved = await saveUploadedFile(client, proofFile, 'payment_proof', ALLOWED_PROOF_MIMES);
      proofId = saved.id;
    }
    const payId = uuidv4();
    const payCode = await nextDocNumber(client, 'payments', 'payment_code', 'PAY');
    const rcp = await nextDocNumber(client, 'payments', 'receipt_number', 'RCP');
    await client.query(
      `INSERT INTO payments (id, payment_code, receipt_number, invoice_id, payment_stage, amount, payment_date, payment_method, reference_no, proof_file_url, verification_status, verified_by, verified_at, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'Verified',$11,NOW(),$12)`,
      [payId, payCode, rcp, inv.id, stage, amount, todayIso(), method, refNo, proofId, actor.id, String(body.notes || `${stage} terverifikasi oleh ${actor.role}`).slice(0, 500)]
    );
    const totals = await recalcInvoiceTotals(client, inv.id);
    await writeAuditLog(client, actor, 'VERIFY_PAYMENT', 'payments', rcp, null, { payment_code: payCode, amount, invoice_status: totals.paymentStatus }, clientIp(req));
    return { status: 201, data: { id: payId, code: payCode, receiptNumber: rcp, invoiceNumber, stage, amount, method, reference: refNo, status: 'Verified', hasProof: Boolean(proofId), proofUrl: proofId ? `./api/v1/payments/${encodeURIComponent(payCode)}/proof` : null, invoiceTotals: totals } };
  });
  return jsonOk(res, out.data, null, out.status);
}

export async function handleRejectPayment(req, res, paymentCode) {
  const actor = await requireAuthRoles(req, res, ['admin', 'owner']);
  if (!actor || !verifyCsrfHeader(req, res, actor)) return;
  const body = await readJsonBody(req, 4096);
  const reason = String(body.reason || '').trim().slice(0, 500);
  if (reason.length < 5) return jsonErr(res, 'REASON_REQUIRED', 'Alasan penolakan bukti wajib minimal 5 karakter.', 422);
  const out = await withTx(async (client) => {
    const r = await client.query('SELECT id, verification_status FROM payments WHERE payment_code = $1 FOR UPDATE', [paymentCode]);
    const pay = r.rows[0];
    if (!pay) { const e = new Error('Pembayaran tidak ditemukan.'); e.code = 'PAYMENT_NOT_FOUND'; e.status = 404; throw e; }
    if (pay.verification_status !== 'Pending') { const e = new Error('Hanya pembayaran Pending yang dapat ditolak.'); e.code = 'INVALID_STATE'; e.status = 409; throw e; }
    await client.query(`UPDATE payments SET verification_status='Rejected', verified_by=$1, verified_at=NOW(), notes=$2 WHERE id=$3`, [actor.id, reason, pay.id]);
    await writeAuditLog(client, actor, 'PAYMENT_REJECTED', 'payments', paymentCode, { status: 'Pending' }, { status: 'Rejected', reason }, clientIp(req));
    return { paymentCode, verificationStatus: 'Rejected', reason };
  });
  return jsonOk(res, out);
}

export async function handleAdminEquipmentList(req, res) {
  const actor = await requireAuthRoles(req, res, ['admin', 'owner']);
  if (!actor) return;
  const list = await fetchEquipmentList(true, false);
  return jsonOk(res, list, { total: list.length });
}

export async function handleAdminEquipmentCreate(req, res) {
  const actor = await requireAuthRoles(req, res, ['admin', 'owner']);
  if (!actor || !verifyCsrfHeader(req, res, actor)) return;
  const body = await readJsonBody(req, 32768);
  const name = String(body.name || '').trim().slice(0, 180);
  const sku = String(body.sku || '').trim().toUpperCase().slice(0, 48);
  const catSlug = String(body.category || 'sound-system').trim();
  const unitPrice = Math.max(0, Number(body.unit_price || 0));
  const totalUnits = Math.max(1, Math.min(500, Number(body.total_units || 1)));
  if (!name || !sku || unitPrice <= 0) return jsonErr(res, 'VALIDATION_ERROR', 'Nama peralatan, SKU unik, dan harga sewa (> 0) wajib diisi.', 422);

  const catRes = await query('SELECT id FROM equipment_categories WHERE slug = $1 LIMIT 1', [catSlug]);
  const catId = catRes.rows[0]?.id || 1;
  let slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'unit';
  const skuDup = await query('SELECT 1 FROM equipment WHERE sku = $1 LIMIT 1', [sku]);
  if (skuDup.rowCount > 0) return jsonErr(res, 'DUPLICATE_SKU', `SKU ${sku} sudah terdaftar.`, 409);
  const slugDup = await query('SELECT 1 FROM equipment WHERE slug = $1 LIMIT 1', [slug]);
  if (slugDup.rowCount > 0) slug = `${slug}-${uuidv4().slice(0, 5)}`;

  const eqId = uuidv4();
  const pubStatus = ['Published', 'Draft'].includes(body.publish_status) ? body.publish_status : 'Published';
  const brand = String(body.brand || 'Dhanis Production').trim().slice(0, 120);
  const model = String(body.model || 'Pro Event Series').trim().slice(0, 120);
  await query(
    `INSERT INTO equipment (id, slug, sku, category_id, name, brand, model, description, specs_json, inclusions_json, ideal_for_json, unit_price, price_unit, show_price, total_units, maintenance_units, damaged_units, buffer_units, publish_status, image_urls_json, data_origin)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,1,$14,0,0,$15,$16,$17,'Input Portal Admin Dhanis Pro')`,
    [
      eqId, slug, sku, catId, name, brand, model,
      String(body.description || 'Peralatan event profesional terkalibrasi oleh teknisi Dhanis Production.').slice(0, 1000),
      JSON.stringify([{ label: 'Brand / Seri', value: `${brand} ${model}` }, { label: 'Stok Total', value: `${totalUnits} unit tersedia` }]),
      JSON.stringify(['Pemasangan & Pengujian Teknis', 'Operator Standby']),
      JSON.stringify(['Event Skala Menengah & Besar']),
      unitPrice,
      String(body.price_unit || 'per event / hari').slice(0, 64),
      totalUnits,
      Math.max(0, Math.min(totalUnits, Number(body.buffer_units || 0))),
      pubStatus,
      JSON.stringify(['./assets/images/portfolio/portfolio-01.jpg']),
    ]
  );
  await writeAuditLog({ query }, actor, 'CREATE_EQUIPMENT', 'equipment', sku, null, { slug, name, unit_price: unitPrice }, clientIp(req));
  return jsonOk(res, { id: slug, dbId: eqId, slug, sku, name, unitPrice, totalUnits, publishStatus: pubStatus }, null, 201);
}

export async function handleAdminEquipmentPatch(req, res, equipKey) {
  const actor = await requireAuthRoles(req, res, ['admin', 'owner']);
  if (!actor || !verifyCsrfHeader(req, res, actor)) return;
  const body = await readJsonBody(req, 16384);
  const eqRes = await query('SELECT * FROM equipment WHERE (id = $1 OR slug = $1 OR sku = $1) AND deleted_at IS NULL LIMIT 1', [equipKey]);
  const eq = eqRes.rows[0];
  if (!eq) return jsonErr(res, 'EQUIPMENT_NOT_FOUND', 'Unit peralatan tidak ditemukan.', 404);

  const sets = [];
  const params = [];
  const changes = {};
  const add = (col, val, key) => {
    params.push(val);
    sets.push(`${col} = $${params.length}`);
    if (key) changes[key] = val;
  };
  if (typeof body.name === 'string' && body.name.trim()) add('name', body.name.trim().slice(0, 180), 'name');
  if (body.brand !== undefined) add('brand', String(body.brand).trim().slice(0, 120), 'brand');
  if (body.model !== undefined) add('model', String(body.model).trim().slice(0, 120), 'model');
  if (body.description !== undefined) add('description', String(body.description).trim().slice(0, 1500), 'description');
  if (typeof body.category === 'string' && body.category.trim()) {
    const cr = await query('SELECT id FROM equipment_categories WHERE slug = $1 LIMIT 1', [body.category.trim()]);
    if (cr.rowCount > 0) add('category_id', cr.rows[0].id, 'category');
  }
  if (typeof body.price_unit === 'string' && body.price_unit.trim()) add('price_unit', body.price_unit.trim().slice(0, 64), 'price_unit');
  if ('show_price' in body) {
    const sp = body.show_price ? 1 : 0;
    add('show_price', sp);
    changes.show_price = sp === 1;
  }
  if (['Published', 'Draft'].includes(body.publish_status)) add('publish_status', body.publish_status, 'publish_status');
  if (body.unit_price !== undefined && Number(body.unit_price) >= 0) add('unit_price', Number(body.unit_price), 'unit_price');
  if (body.total_units !== undefined && Number(body.total_units) >= 1) add('total_units', Math.min(500, Number(body.total_units)), 'total_units');
  if (body.maintenance_units !== undefined) add('maintenance_units', Math.max(0, Number(body.maintenance_units)), 'maintenance_units');
  if (body.damaged_units !== undefined) add('damaged_units', Math.max(0, Number(body.damaged_units)), 'damaged_units');
  if (body.buffer_units !== undefined) add('buffer_units', Math.max(0, Number(body.buffer_units)), 'buffer_units');
  if (!sets.length) return jsonErr(res, 'NO_CHANGES', 'Tidak ada field valid untuk diperbarui.', 422);

  params.push(eq.id);
  await query(`UPDATE equipment SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $${params.length}`, params);
  await writeAuditLog({ query }, actor, 'UPDATE_EQUIPMENT', 'equipment', eq.sku, { publish_status: eq.publish_status }, changes, clientIp(req));
  return jsonOk(res, { id: eq.slug, sku: eq.sku, ...changes });
}

export async function handleAdminEquipmentPhoto(req, res, equipKey) {
  const actor = await requireAuthRoles(req, res, ['admin', 'owner']);
  if (!actor || !verifyCsrfHeader(req, res, actor)) return;
  const { files } = await parseMultipart(req);
  if (!files.photo) return jsonErr(res, 'MISSING_PHOTO', 'File foto produk wajib diunggah.', 422);
  const eqRes = await query('SELECT id, slug, sku, image_urls_json FROM equipment WHERE (id = $1 OR slug = $1 OR sku = $1) AND deleted_at IS NULL LIMIT 1', [equipKey]);
  const eq = eqRes.rows[0];
  if (!eq) return jsonErr(res, 'EQUIPMENT_NOT_FOUND', 'Unit peralatan tidak ditemukan.', 404);
  const saved = await saveUploadedFile({ query }, files.photo, 'equipment', ALLOWED_IMG_MIMES);
  const existing = decodeJsonCol(eq.image_urls_json, []);
  const updated = [saved.url, ...existing.filter((u) => u !== saved.url)].slice(0, 6);
  await query('UPDATE equipment SET image_urls_json = $1, updated_at = NOW() WHERE id = $2', [JSON.stringify(updated), eq.id]);
  await writeAuditLog({ query }, actor, 'EQUIPMENT_PHOTO_UPLOADED', 'equipment', eq.sku, null, { imageUrl: saved.url }, clientIp(req));
  return jsonOk(res, { id: eq.slug, sku: eq.sku, imageUrl: saved.url, images: updated }, null, 201);
}

export async function handleAdminEquipmentDelete(req, res, equipKey) {
  const actor = await requireAuthRoles(req, res, ['admin', 'owner']);
  if (!actor || !verifyCsrfHeader(req, res, actor)) return;
  const eqRes = await query('SELECT id, slug, sku, publish_status FROM equipment WHERE (id = $1 OR slug = $1 OR sku = $1) AND deleted_at IS NULL LIMIT 1', [equipKey]);
  const eq = eqRes.rows[0];
  if (!eq) return jsonErr(res, 'EQUIPMENT_NOT_FOUND', 'Unit peralatan tidak ditemukan.', 404);
  const lk = await query(`SELECT COUNT(*)::int AS cnt FROM equipment_availability WHERE equipment_id = $1 AND allocation_status IN ('Locked', 'Dispatched')`, [eq.id]);
  if (Number(lk.rows[0]?.cnt || 0) > 0) return jsonErr(res, 'EQUIPMENT_IN_ACTIVE_ORDER', 'Unit masih terkunci pada pesanan aktif.', 409);
  await query(`UPDATE equipment SET publish_status = 'Archived', deleted_at = NOW(), updated_at = NOW() WHERE id = $1`, [eq.id]);
  await writeAuditLog({ query }, actor, 'EQUIPMENT_ARCHIVED', 'equipment', eq.sku, { publish_status: eq.publish_status }, { publish_status: 'Archived' }, clientIp(req));
  return jsonOk(res, { id: eq.slug, sku: eq.sku, archived: true });
}

export async function handleAdminCreatePortfolio(req, res) {
  const actor = await requireAuthRoles(req, res, ['admin', 'owner']);
  if (!actor || !verifyCsrfHeader(req, res, actor)) return;
  const { fields, files } = await parseMultipart(req);
  const title = String(fields.title || '').trim().slice(0, 160);
  const subtitle = String(fields.subtitle || '').trim().slice(0, 240);
  const allowedCats = ['konser', 'wedding', 'korporasi', 'komunitas', 'festival', 'lighting'];
  const category = allowedCats.includes(String(fields.category || '').toLowerCase()) ? String(fields.category).toLowerCase() : 'konser';
  const displayOrder = Math.max(1, Math.min(9999, Number(fields.displayOrder || 10)));
  if (!title || !subtitle || !files.photo) return jsonErr(res, 'VALIDATION_ERROR', 'Judul, keterangan singkat, dan foto wajib diisi.', 422);
  const saved = await saveUploadedFile({ query }, files.photo, 'cms', ALLOWED_IMG_MIMES);
  const id = uuidv4();
  await query(
    `INSERT INTO cms_portfolio_items (id, title, subtitle, category, image_url, display_order, is_active, created_by) VALUES ($1,$2,$3,$4,$5,$6,1,$7)`,
    [id, title, subtitle, category, saved.url, displayOrder, actor.id]
  );
  await writeAuditLog({ query }, actor, 'CMS_PORTFOLIO_CREATED', 'cms_portfolio_items', id, null, { title, category }, clientIp(req));
  return jsonOk(res, { id, title, subtitle, category, image: saved.url, displayOrder, isActive: true, isCms: true }, null, 201);
}

export async function handleAdminDeletePortfolio(req, res, id) {
  const actor = await requireAuthRoles(req, res, ['admin', 'owner']);
  if (!actor || !verifyCsrfHeader(req, res, actor)) return;
  const r = await query('SELECT id, title FROM cms_portfolio_items WHERE id = $1 AND deleted_at IS NULL LIMIT 1', [id]);
  if (r.rowCount === 0) return jsonErr(res, 'PORTFOLIO_NOT_FOUND', 'Item portofolio CMS tidak ditemukan.', 404);
  await query('UPDATE cms_portfolio_items SET is_active = 0, deleted_at = NOW(), updated_at = NOW() WHERE id = $1', [id]);
  await writeAuditLog({ query }, actor, 'CMS_PORTFOLIO_DELETED', 'cms_portfolio_items', id, { title: r.rows[0].title }, { deleted: true }, clientIp(req));
  return jsonOk(res, { id, deleted: true });
}

export async function handleOwnerUsersList(req, res) {
  const actor = await requireAuthRoles(req, res, ['owner']);
  if (!actor) return;
  const r = await query(
    `SELECT u.id, u.email, u.phone, u.is_active, u.last_login_at, u.created_at,
            r.code AS role_code, r.name AS role_name,
            COALESCE(s.full_name, c.full_name, u.email) AS full_name,
            COALESCE(s.job_function, c.organization_name, r.name) AS unit_label
     FROM users u INNER JOIN roles r ON r.id = u.role_id
     LEFT JOIN staff s ON s.user_id = u.id AND s.deleted_at IS NULL
     LEFT JOIN customers c ON c.user_id = u.id AND c.deleted_at IS NULL
     WHERE u.deleted_at IS NULL
     ORDER BY r.id ASC, u.created_at ASC`
  );
  const rows = r.rows.map((u) => ({
    id: String(u.id).trim(),
    email: u.email,
    phone: u.phone || '',
    name: u.full_name,
    role: u.role_code,
    roleName: u.role_name,
    unit: u.unit_label,
    active: Number(u.is_active) === 1,
    lastLoginAt: fmtDateTime(u.last_login_at),
  }));
  return jsonOk(res, rows, { total: rows.length });
}

export async function handleOwnerCreateUser(req, res) {
  const actor = await requireAuthRoles(req, res, ['owner']);
  if (!actor || !verifyCsrfHeader(req, res, actor)) return;
  const body = await readJsonBody(req, 8192);
  const fullName = String(body.fullName || '').trim().slice(0, 140);
  const email = String(body.email || '').trim().toLowerCase();
  const phone = String(body.phone || '').trim().slice(0, 32);
  const roleCode = String(body.role || 'staff').trim().toLowerCase();
  const password = String(body.password || '');
  const jobFunction = String(body.jobFunction || '').trim().slice(0, 80);
  if (!fullName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !['admin', 'staff', 'owner'].includes(roleCode) || password.length < 8) {
    return jsonErr(res, 'VALIDATION_ERROR', 'Lengkapi nama, email valid, peran (admin/staff/owner), dan password minimal 8 karakter.', 422);
  }
  const dup = await query('SELECT 1 FROM users WHERE LOWER(email) = $1 LIMIT 1', [email]);
  if (dup.rowCount > 0) return jsonErr(res, 'EMAIL_ALREADY_EXISTS', 'Alamat email sudah terdaftar.', 409);
  const rRes = await query('SELECT id, name FROM roles WHERE code = $1 LIMIT 1', [roleCode]);
  const roleRow = rRes.rows[0];
  const uid = uuidv4();
  const sid = uuidv4();
  const hash = await bcrypt.hash(password, 10);
  const defaultJob = roleCode === 'owner' ? 'Owner / Direktur' : roleCode === 'admin' ? 'Admin Operasional' : 'Teknisi & Gudang';
  await withTx(async (client) => {
    await client.query(`INSERT INTO users (id, email, phone, password_hash, role_id, is_active) VALUES ($1,$2,$3,$4,$5,1)`, [uid, email, phone || null, hash, roleRow.id]);
    await client.query(`INSERT INTO staff (id, user_id, full_name, job_function, phone, is_active) VALUES ($1,$2,$3,$4,$5,1)`, [sid, uid, fullName, jobFunction || defaultJob, phone || null]);
    await writeAuditLog(client, actor, 'OWNER_CREATE_USER', 'users', email, null, { role: roleCode, name: fullName }, clientIp(req));
  });
  return jsonOk(res, { id: uid, staffId: sid, email, name: fullName, role: roleCode, roleName: roleRow.name, unit: jobFunction || defaultJob, active: true }, null, 201);
}

export async function handleOwnerUserPatch(req, res, userId) {
  const actor = await requireAuthRoles(req, res, ['owner']);
  if (!actor || !verifyCsrfHeader(req, res, actor)) return;
  const body = await readJsonBody(req, 4096);
  if (!('is_active' in body)) return jsonErr(res, 'VALIDATION_ERROR', 'Field is_active wajib diisi.', 422);
  const newActive = body.is_active ? 1 : 0;
  if (userId === actor.id && newActive === 0) {
    return jsonErr(res, 'CANNOT_DEACTIVATE_SELF', 'Akun Owner yang sedang aktif tidak dapat dinonaktifkan sendiri.', 422);
  }
  const r = await query('SELECT id, email, is_active FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1', [userId]);
  const target = r.rows[0];
  if (!target) return jsonErr(res, 'USER_NOT_FOUND', 'Pengguna tidak ditemukan.', 404);
  await query('UPDATE users SET is_active = $1, updated_at = NOW() WHERE id = $2', [newActive, userId]);
  await writeAuditLog({ query }, actor, 'UPDATE_USER_STATUS', 'users', target.email, { is_active: Number(target.is_active) }, { is_active: newActive }, clientIp(req));
  return jsonOk(res, { id: target.id, email: target.email, active: newActive === 1 });
}

export async function handleOwnerResetPassword(req, res, targetUserId) {
  const actor = await requireAuthRoles(req, res, ['owner']);
  if (!actor || !verifyCsrfHeader(req, res, actor)) return;
  const body = await readJsonBody(req, 4096);
  const newPassword = String(body.newPassword || '');
  if (newPassword.length < 8) return jsonErr(res, 'VALIDATION_ERROR', 'Password baru wajib minimal 8 karakter.', 422);
  const r = await query('SELECT id, email FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1', [targetUserId]);
  const target = r.rows[0];
  if (!target) return jsonErr(res, 'USER_NOT_FOUND', 'Akun pengguna tidak ditemukan.', 404);
  const hash = await bcrypt.hash(newPassword, 10);
  await query('UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2', [hash, targetUserId]);
  await writeAuditLog({ query }, actor, 'OWNER_RESET_PASSWORD', 'users', target.email, null, { reset_by: actor.email }, clientIp(req));
  return jsonOk(res, { id: targetUserId, email: target.email, reset: true });
}

export async function handleOwnerAuditLogs(req, res) {
  const actor = await requireAuthRoles(req, res, ['owner', 'admin']);
  if (!actor) return;
  const r = await query(
    `SELECT a.id, a.actor_role, a.action, a.entity_type, a.entity_id, a.new_values_json, a.ip_address, a.created_at,
            COALESCE(s.full_name, c.full_name, u.email, a.actor_role) AS actor_name
     FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_user_id LEFT JOIN staff s ON s.user_id = u.id LEFT JOIN customers c ON c.user_id = u.id
     ORDER BY a.id DESC LIMIT 80`
  );
  const rows = r.rows.map((a) => ({
    id: Number(a.id),
    at: fmtDateTime(a.created_at),
    actor: a.actor_name,
    role: a.actor_role,
    action: a.action,
    entityType: a.entity_type,
    entityId: a.entity_id,
    detail: `${a.entity_type || ''} ${a.entity_id || ''} ${a.new_values_json || ''}`.trim(),
  }));
  return jsonOk(res, rows, { total: rows.length });
}
