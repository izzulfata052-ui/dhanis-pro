import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const API_BASE = process.env.DHANIS_API_BASE || 'http://localhost/dhanis-pro/api/v1';
const LOCAL_PASS = process.env.DHANIS_TEST_PASS || 'DhanisLocal#2026';
const MYSQL_EXE = 'C:\\xampp\\mysql\\bin\\mysql.exe';

// Minimal valid 1x1 PNG binary (magic bytes verified by finfo_file)
const SAMPLE_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

class ApiSession {
  constructor() {
    this.cookie = '';
    this.csrf = '';
  }

  captureCookie(res) {
    const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    for (const sc of setCookies) {
      const m = sc.match(/DHANIS_SESSID=([^;]+)/);
      if (m) this.cookie = `DHANIS_SESSID=${m[1]}`;
    }
  }

  async req(route, { method = 'GET', body = null, csrf = false, formData = null } = {}) {
    const headers = { Accept: 'application/json' };
    if (this.cookie) headers.Cookie = this.cookie;
    if (csrf && this.csrf) headers['X-CSRF-Token'] = this.csrf;
    let payloadBody;
    if (formData) {
      payloadBody = formData;
    } else if (body !== null) {
      headers['Content-Type'] = 'application/json';
      payloadBody = JSON.stringify(body);
    }
    const res = await fetch(`${API_BASE}${route}`, { method, headers, body: payloadBody });
    this.captureCookie(res);
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    const parsed = ct.includes('application/json') ? await res.json().catch(() => null) : null;
    if (parsed?.data?.csrf_token) this.csrf = parsed.data.csrf_token;
    return { status: res.status, ok: res.ok, headers: res.headers, json: parsed, res };
  }

  async login(email, password = LOCAL_PASS) {
    const r = await this.req('/auth/login', { method: 'POST', body: { email, password } });
    assert.equal(r.status, 200, `Login failed for ${email}: ${JSON.stringify(r.json)}`);
    assert.ok(this.cookie.includes('DHANIS_SESSID='), 'Missing HttpOnly session cookie');
    assert.ok(this.csrf.length >= 32, 'Missing CSRF token');
    return r.json.data;
  }

  async logout() {
    if (!this.cookie) return;
    await this.req('/auth/logout', { method: 'POST', csrf: true });
    this.cookie = '';
    this.csrf = '';
  }
}

function runMysql(sql) {
  execFileSync(MYSQL_EXE, ['-u', 'root', 'dhanis_pro', '-e', sql], { stdio: 'pipe' });
}

async function main() {
  console.log('=== Dhanis Pro Full MariaDB + RBAC + SSE E2E Test Suite ===');
  const cleanupBookingCodes = [];
  const cleanupEquipmentSkus = [];
  const cleanupProofFiles = [];
  const cleanupEmails = [];
  const cleanupCmsIds = [];
  const cleanupAssetFiles = [];
  let createdOrderNumber = null;

  try {
    // Ensure clean rate-limit state for localhost before testing
    runMysql('DELETE FROM api_rate_limits;');

    // 1. Health & Public Catalog
    const pub = new ApiSession();
    const health = await pub.req('/health');
    assert.equal(health.status, 200);
    assert.equal(health.json.data.status, 'ok');
    assert.ok(health.json.data.published_products >= 9);

    const unauthWs = await pub.req('/internal/workspace');
    assert.equal(unauthWs.status, 401, 'Unauthenticated internal workspace must return 401');

    // Portal login isolation checks
    const adminOnCustomerPortal = await pub.req('/auth/login', {
      method: 'POST',
      body: { email: 'admin@dhanispro.local', password: LOCAL_PASS, portal: 'customer' }
    });
    assert.equal(adminOnCustomerPortal.status, 403, 'Admin login must be rejected on public customer portal');
    assert.equal(adminOnCustomerPortal.json?.error?.code, 'PORTAL_ROLE_MISMATCH');

    const custOnInternalPortal = await pub.req('/auth/login', {
      method: 'POST',
      body: { email: 'customer@dhanispro.local', password: LOCAL_PASS, portal: 'internal' }
    });
    assert.equal(custOnInternalPortal.status, 403, 'Customer login must be rejected on internal /admin/ portal');
    assert.equal(custOnInternalPortal.json?.error?.code, 'PORTAL_ROLE_MISMATCH');

    console.log('[PASS] Health check, unauthenticated 401 guard & portal login isolation verified');

    // 2. Customer creates a multi-day booking
    const cust = new ApiSession();
    await cust.login('customer@dhanispro.local');
    const custForbid = await cust.req('/internal/workspace');
    assert.equal(custForbid.status, 403, 'Customer must be forbidden from /internal/workspace');

    const bkCreate = await cust.req('/bookings', {
      method: 'POST',
      body: {
        customer_name: 'Nadia Kusuma QA',
        organization: 'Panitia QA Multi-Hari',
        whatsapp: '081200001111',
        event_type: 'Wedding',
        event_name: 'QA Multi-Day Wedding Event',
        start_date: '2026-12-27',
        end_date: '2026-12-29',
        event_time: '09:00 - 21:00 WIB',
        venue_address: 'Pendopo QA Bantul, DIY',
        venue_type: 'Outdoor',
        guests: 400,
        power_watt: 3500,
        notes: 'Pengujian E2E otomatis multi-hari',
        source: 'WebForm',
        items: [
          { equipment_id: 'SS-PS-10K', qty: 1, duration: 3 },
          { equipment_id: 'LT-BEAM-PAR', qty: 1, duration: 3 }
        ]
      }
    });
    assert.equal(bkCreate.status, 201, `Booking create failed: ${JSON.stringify(bkCreate.json)}`);
    const bkCode = bkCreate.json.data.booking_code;
    cleanupBookingCodes.push(bkCode);
    assert.equal(bkCreate.json.data.start_date, '2026-12-27');
    assert.equal(bkCreate.json.data.end_date, '2026-12-29');
    assert.equal(bkCreate.json.data.item_count, 2);
    console.log(`[PASS] Multi-day booking created (${bkCode}, 2026-12-27..2026-12-29, 2 items)`);

    // 3. Admin verifies GET /bookings returns real booking_items (Phase 1 fix) & creates Quotation
    const admin = new ApiSession();
    await admin.login('admin@dhanispro.local');

    const bkList = await admin.req('/bookings');
    assert.equal(bkList.status, 200);
    const foundBk = bkList.json.data.find((b) => b.booking_code === bkCode);
    assert.ok(foundBk, 'Created booking must appear in GET /bookings');
    assert.equal(foundBk.items.length, 2, 'GET /bookings must hydrate booking_items');

    // CSRF guard test
    const noCsrfQt = await admin.req('/quotations', {
      method: 'POST',
      csrf: false,
      body: { booking_code: bkCode }
    });
    assert.equal(noCsrfQt.status, 403, 'Missing CSRF token must return 403');

    const qtCreate = await admin.req('/quotations', {
      method: 'POST',
      csrf: true,
      body: {
        booking_code: bkCode,
        fee_label: 'Transport QA Bantul',
        fee_amount: 300000,
        discount: 200000,
        discount_reason: 'Diskon Uji QA',
        dp_percent: 40,
        valid_until: '2026-12-25'
      }
    });
    assert.equal(qtCreate.status, 201, `Quotation create failed: ${JSON.stringify(qtCreate.json)}`);
    const qtNo = qtCreate.json.data.number;
    assert.equal(qtCreate.json.data.status, 'Sent');
    // (2,500,000*3 + 3,500,000*3) + 300,000 - 200,000 = 18,100,000
    assert.equal(qtCreate.json.data.grandTotal, 18100000);
    console.log(`[PASS] Quotation created (${qtNo}, total Rp 18.100.000) + CSRF guard verified`);

    // 4. Customer approves Quotation
    const myBk = await cust.req('/auth/my-bookings');
    assert.equal(myBk.status, 200);
    assert.ok(myBk.json.meta.quotations.some((q) => q.number === qtNo));

    const qtApp = await cust.req(`/quotations/${encodeURIComponent(qtNo)}/approve`, {
      method: 'POST',
      csrf: true,
      body: {}
    });
    assert.equal(qtApp.status, 200);
    assert.equal(qtApp.json.data.status, 'Approved');
    console.log(`[PASS] Customer approved Quotation (${qtNo})`);

    // 5. Admin confirms Rental Order & locks availability (BR-005)
    const avBefore = await pub.req('/inventory/availability?sku=LT-BEAM-PAR&start_date=2026-12-28&end_date=2026-12-28');
    assert.equal(avBefore.status, 200);
    const beforeUnits = avBefore.json.data.available_units;
    assert.ok(beforeUnits >= 1, `Need at least 1 LT-BEAM-PAR available before test (got ${beforeUnits})`);

    const roCreate = await admin.req('/rental-orders', {
      method: 'POST',
      csrf: true,
      body: { booking_code: bkCode }
    });
    assert.equal(roCreate.status, 201, `RO create failed: ${JSON.stringify(roCreate.json)}`);
    const roNo = roCreate.json.data.orderNumber;
    createdOrderNumber = roNo;
    assert.equal(roCreate.json.data.lockedItems, 2);

    // Check deterministic availability dropped by 1 for LT-BEAM-PAR on 2026-12-28
    const avAfter = await pub.req('/inventory/availability?sku=LT-BEAM-PAR&start_date=2026-12-28&end_date=2026-12-28');
    assert.equal(avAfter.status, 200);
    assert.equal(avAfter.json.data.available_units, beforeUnits - 1);

    // Overbooking conflict check (409 INSUFFICIENT_STOCK): request more units than available on same date
    const conflictBk = await cust.req('/bookings', {
      method: 'POST',
      body: {
        customer_name: 'Nadia Conflict Test',
        whatsapp: '081200001111',
        event_type: 'Konser',
        event_name: 'QA Stock Conflict Check',
        start_date: '2026-12-28',
        end_date: '2026-12-28',
        venue_address: 'Bantul',
        items: [{ equipment_id: 'LT-BEAM-PAR', qty: avAfter.json.data.available_units + 1, duration: 1 }]
      }
    });
    const conflictCode = conflictBk.json.data.booking_code;
    cleanupBookingCodes.push(conflictCode);
    const conflictQt = await admin.req('/quotations', { method: 'POST', csrf: true, body: { booking_code: conflictCode } });
    await admin.req(`/quotations/${encodeURIComponent(conflictQt.json.data.number)}/approve`, { method: 'POST', csrf: true, body: {} });
    const conflictRo = await admin.req('/rental-orders', { method: 'POST', csrf: true, body: { booking_code: conflictCode } });
    assert.equal(conflictRo.status, 409, 'Overbooking must return 409 INSUFFICIENT_STOCK');
    assert.equal(conflictRo.json.error.code, 'INSUFFICIENT_STOCK');
    console.log(`[PASS] Rental Order (${roNo}) locked stock & BR-005 overbooking blocked (409)`);

    // 6. Admin issues Invoice
    const invCreate = await admin.req('/invoices', {
      method: 'POST',
      csrf: true,
      body: { order_number: roNo, invoice_type: 'DP' }
    });
    assert.equal(invCreate.status, 201);
    const invNo = invCreate.json.data.number;
    assert.equal(invCreate.json.data.totalAmount, 18100000);
    console.log(`[PASS] Invoice issued (${invNo})`);

    // 7. Customer uploads payment proof (reject spoofed .php, accept valid PNG)
    const badFd = new FormData();
    badFd.append('invoice_number', invNo);
    badFd.append('stage', 'DP');
    badFd.append('amount', '7240000');
    badFd.append('method', 'Transfer Bank BCA');
    badFd.append('reference_no', `QA-BAD-${Date.now()}`);
    badFd.append('proof_file', new Blob(['<?php echo 1; ?>'], { type: 'image/png' }), 'evil.php');
    const badUpload = await cust.req('/payments/proof', { method: 'POST', csrf: true, formData: badFd });
    assert.equal(badUpload.status, 422, 'PHP file masquerading as PNG must be rejected (422)');

    const goodFd = new FormData();
    const dpRef = `QA-DP-${Date.now()}`;
    goodFd.append('invoice_number', invNo);
    goodFd.append('stage', 'DP');
    goodFd.append('amount', '7240000');
    goodFd.append('method', 'Transfer Bank BCA');
    goodFd.append('reference_no', dpRef);
    goodFd.append('proof_file', new Blob([Buffer.from(SAMPLE_PNG_BASE64, 'base64')], { type: 'image/png' }), 'bukti-dp.png');
    const goodUpload = await cust.req('/payments/proof', { method: 'POST', csrf: true, formData: goodFd });
    assert.equal(goodUpload.status, 201, `Valid PNG proof upload failed: ${JSON.stringify(goodUpload.json)}`);
    const payCode = goodUpload.json.data.code;

    // Customer & Admin can both stream proof via authenticated endpoint
    const proofRes = await admin.req(`/payments/${encodeURIComponent(payCode)}/proof`);
    assert.equal(proofRes.status, 200);
    assert.ok((proofRes.headers.get('content-type') || '').includes('image/png'));
    console.log(`[PASS] Payment proof upload validated (rejected .php 422, accepted PNG ${payCode})`);

    // 8. Admin verifies pending payment -> Receipt + Partially Paid, then pays remainder -> Paid
    const ver1 = await admin.req('/payments', { method: 'POST', csrf: true, body: { payment_code: payCode } });
    assert.equal(ver1.status, 200);
    assert.equal(ver1.json.data.status, 'Verified');
    assert.ok(ver1.json.data.receiptNumber.startsWith('RCP-'));
    assert.equal(ver1.json.data.invoiceTotals.paymentStatus, 'Partially Paid');

    const ver2 = await admin.req('/payments', {
      method: 'POST',
      csrf: true,
      body: {
        invoice_number: invNo,
        stage: 'Pelunasan',
        amount: 10860000,
        method: 'Transfer Bank Mandiri',
        reference_no: `QA-FINAL-${Date.now()}`
      }
    });
    assert.equal(ver2.status, 201);
    assert.equal(ver2.json.data.invoiceTotals.paymentStatus, 'Paid');
    assert.equal(ver2.json.data.invoiceTotals.remainingAmount, 0);
    console.log(`[PASS] Payment verification & Receipts issued (Partially Paid -> Paid)`);

    // 9. Staff checks RBAC scrubbing, persists prep checklist, dispatches, and records return + maintenance
    const staff = new ApiSession();
    await staff.login('staff@dhanispro.local');
    const staffWs = await staff.req('/internal/workspace');
    assert.equal(staffWs.status, 200);
    assert.equal(staffWs.json.data.invoices.length, 0, 'Staff workspace must hide invoices');
    assert.equal(staffWs.json.data.payments.length, 0, 'Staff workspace must hide payments');
    assert.equal(staffWs.json.data.equipment[0].unitPrice, 0, 'Staff workspace must scrub equipment prices');

    const prepRes = await staff.req(`/rental-orders/${encodeURIComponent(roNo)}/prep`, {
      method: 'PATCH',
      csrf: true,
      body: { checked_ids: ['point-source-sound', 'stage-lighting-rig'] }
    });
    assert.equal(prepRes.status, 200);

    const dispRes = await staff.req(`/rental-orders/${encodeURIComponent(roNo)}/dispatch`, {
      method: 'POST',
      csrf: true,
      body: { checked_ids: ['point-source-sound', 'stage-lighting-rig'] }
    });
    assert.equal(dispRes.status, 200);
    assert.equal(dispRes.json.data.status, 'In Progress');

    const retRes = await staff.req(`/rental-orders/${encodeURIComponent(roNo)}/return`, {
      method: 'POST',
      csrf: true,
      body: {
        conditions: [
          { equipment_id: 'point-source-sound', condition: 'Layak Pakai' },
          { equipment_id: 'stage-lighting-rig', condition: 'Perlu Servis', note: 'QA test maintenance record' }
        ]
      }
    });
    assert.equal(retRes.status, 200);
    assert.equal(retRes.json.data.status, 'Completed');
    assert.equal(retRes.json.data.maintenanceCreated, 1);
    console.log('[PASS] Staff RBAC scrubbing + Prep -> Dispatch -> Return & Maintenance (BR-021)');

    // 10. Admin Catalog CRUD
    const qaSku = `QA-EQ-${Date.now().toString().slice(-4)}`;
    const eqCreate = await admin.req('/admin/equipment', {
      method: 'POST',
      csrf: true,
      body: { sku: qaSku, name: 'QA Test Monitor Speaker', category: 'sound-system', unit_price: 450000, total_units: 2 }
    });
    assert.equal(eqCreate.status, 201);
    cleanupEquipmentSkus.push(qaSku);
    const eqPatch = await admin.req(`/admin/equipment/${encodeURIComponent(qaSku)}`, {
      method: 'PATCH',
      csrf: true,
      body: { publish_status: 'Draft' }
    });
    assert.equal(eqPatch.status, 200);
    assert.equal(eqPatch.json.data.publish_status, 'Draft');
    console.log(`[PASS] Admin catalog create & patch (${qaSku})`);

    // 11. Owner Users & Audit Logs
    const owner = new ApiSession();
    const ownerLogin = await owner.login('owner@dhanispro.local');
    const usersRes = await owner.req('/owner/users');
    assert.equal(usersRes.status, 200);
    assert.ok(usersRes.json.data.length >= 4);
    const selfDisable = await owner.req(`/owner/users/${encodeURIComponent(ownerLogin.user.id)}`, {
      method: 'PATCH',
      csrf: true,
      body: { is_active: false }
    });
    assert.equal(selfDisable.status, 422, 'Owner must not be allowed to disable self');
    const staffUser = usersRes.json.data.find((u) => u.email === 'staff@dhanispro.local');
    const disableStaff = await owner.req(`/owner/users/${encodeURIComponent(staffUser.id)}`, {
      method: 'PATCH',
      csrf: true,
      body: { is_active: false }
    });
    assert.equal(disableStaff.status, 200);
    assert.equal(disableStaff.json.data.active, false);
    const reenableStaff = await owner.req(`/owner/users/${encodeURIComponent(staffUser.id)}`, {
      method: 'PATCH',
      csrf: true,
      body: { is_active: true }
    });
    assert.equal(reenableStaff.status, 200);
    assert.equal(reenableStaff.json.data.active, true);
    const auditRes = await owner.req('/owner/audit-logs');
    assert.equal(auditRes.status, 200);
    assert.ok(auditRes.json.data.length > 0);
    console.log('[PASS] Owner user management & audit logs verified');

    // 11B. P0 + P1 Full Verification Suite
    // (a) Manual booking -> Edit -> Quotation v1 -> Quotation v2 (v1 becomes Superseded) -> Approve -> RO -> Schedule -> Invoice -> Proof -> Reject proof -> Cancel booking + Release stock locks
    const manRes = await admin.req('/admin/bookings', {
      method: 'POST',
      csrf: true,
      body: {
        source: 'WhatsApp',
        customerName: 'Klien Manual QA',
        whatsapp: '081988887777',
        organization: 'EO QA Manual',
        eventName: 'QA P0 Manual Event',
        eventType: 'Konser / Festival',
        eventStart: '2026-12-22',
        eventEnd: '2026-12-22',
        venue: 'Lapangan QA Bantul',
        guests: 250,
        items: [{ equipmentId: 'SS-PS-10K', qty: 1 }]
      }
    });
    assert.equal(manRes.status, 201, `Manual booking failed: ${JSON.stringify(manRes.json)}`);
    const manCode = manRes.json.data.bookingCode;
    cleanupBookingCodes.push(manCode);

    const editRes = await admin.req(`/admin/bookings/${encodeURIComponent(manCode)}`, {
      method: 'PATCH',
      csrf: true,
      body: {
        eventName: 'QA P0 Manual Event Revised',
        eventStart: '2026-12-23',
        eventEnd: '2026-12-23',
        venue: 'Gedung QA Sleman',
        items: [{ equipmentId: 'SS-PS-10K', qty: 1 }]
      }
    });
    assert.equal(editRes.status, 200, `Edit booking failed: ${JSON.stringify(editRes.json)}`);

    const qv1 = await admin.req('/quotations', {
      method: 'POST',
      csrf: true,
      body: { booking_code: manCode, fee_amount: 100000 }
    });
    assert.equal(qv1.status, 201);
    const qv2 = await admin.req('/quotations', {
      method: 'POST',
      csrf: true,
      body: { booking_code: manCode, fee_amount: 200000 }
    });
    assert.equal(qv2.status, 201);
    assert.equal(qv2.json.data.version, 2);
    assert.equal(qv2.json.data.supersededCount, 1);

    await admin.req(`/quotations/${encodeURIComponent(qv2.json.data.number)}/approve`, { method: 'POST', csrf: true, body: {} });
    const manRo = await admin.req('/rental-orders', { method: 'POST', csrf: true, body: { booking_code: manCode } });
    assert.equal(manRo.status, 201);
    const manRoNo = manRo.json.data.orderNumber;

    // P1.1 Workspace search + pagination + staffList
    const wsSearch = await admin.req(`/internal/workspace?q=${encodeURIComponent(manCode)}&page=1&limit=10`);
    assert.equal(wsSearch.status, 200);
    assert.ok(wsSearch.json.meta?.pagination?.bookingsTotal >= 1);
    assert.ok(Array.isArray(wsSearch.json.data.staffList) && wsSearch.json.data.staffList.length >= 1);
    assert.ok(Array.isArray(wsSearch.json.data.calendarBookings));

    // P1.2 Order Schedule (Crew & Fleet)
    const leadStaffId = wsSearch.json.data.staffList[0].id;
    const schedRes = await admin.req(`/rental-orders/${encodeURIComponent(manRoNo)}/schedule`, {
      method: 'POST',
      csrf: true,
      body: {
        leadStaffId,
        fleetVehicle: 'Gran Max Box QA-999',
        loadingAt: '2026-12-23T06:00',
        checksoundAt: '2026-12-23T09:00',
        teardownAt: '2026-12-23T22:00',
        notes: 'Uji jadwal QA'
      }
    });
    assert.equal(schedRes.status, 200);
    assert.equal(schedRes.json.data.schedulesCount, 3);

    // Reject payment proof
    const manInv = await admin.req('/invoices', { method: 'POST', csrf: true, body: { order_number: manRoNo, invoice_type: 'DP' } });
    assert.equal(manInv.status, 201);
    const rejFd = new FormData();
    rejFd.append('invoice_number', manInv.json.data.number);
    rejFd.append('stage', 'DP');
    rejFd.append('amount', '500000');
    rejFd.append('method', 'Transfer Bank BCA');
    rejFd.append('reference_no', `QA-REJ-${Date.now()}`);
    rejFd.append('proof_file', new Blob([Buffer.from(SAMPLE_PNG_BASE64, 'base64')], { type: 'image/png' }), 'rej.png');
    const rejUp = await admin.req('/payments/proof', { method: 'POST', csrf: true, formData: rejFd });
    assert.equal(rejUp.status, 201);
    const rejPay = await admin.req(`/payments/${encodeURIComponent(rejUp.json.data.code)}/reject`, {
      method: 'POST',
      csrf: true,
      body: { reason: 'Nominal transfer tidak sesuai invoice QA' }
    });
    assert.equal(rejPay.status, 200);
    assert.equal(rejPay.json.data.verificationStatus, 'Rejected');

    // Cancel booking & auto-release stock lock
    const cancelRes = await admin.req(`/admin/bookings/${encodeURIComponent(manCode)}/cancel`, {
      method: 'POST',
      csrf: true,
      body: { action: 'cancel', reason: 'Klien membatalkan jadwal dalam pengujian QA' }
    });
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.json.data.status, 'Cancelled');
    assert.ok(cancelRes.json.data.releasedLocks >= 1);

    // Resolve maintenance created in step 9
    const mntListWs = await admin.req('/internal/workspace?limit=10');
    const openMnt = mntListWs.json.data.maintenanceRecords.find((m) => m.orderNumber === roNo && m.status !== 'Resolved');
    assert.ok(openMnt, 'Expected open maintenance record from step 9 return');
    const resMnt = await admin.req(`/maintenance/${encodeURIComponent(openMnt.id)}/resolve`, {
      method: 'POST',
      csrf: true,
      body: { resolutionNotes: 'Diperbaiki selama QA' }
    });
    assert.equal(resMnt.status, 200);
    assert.equal(resMnt.json.data.maintenanceStatus, 'Resolved');

    // Equipment full PATCH + photo upload + soft-delete archive
    const eqPatch2 = await admin.req(`/admin/equipment/${encodeURIComponent(qaSku)}`, {
      method: 'PATCH',
      csrf: true,
      body: { name: 'QA Monitor Renamed', brand: 'QA Brand', show_price: false }
    });
    assert.equal(eqPatch2.status, 200);
    assert.equal(eqPatch2.json.data.show_price, false);
    const eqPhotoFd = new FormData();
    eqPhotoFd.append('photo', new Blob([Buffer.from(SAMPLE_PNG_BASE64, 'base64')], { type: 'image/png' }), 'eq.png');
    const eqPhotoRes = await admin.req(`/admin/equipment/${encodeURIComponent(qaSku)}/photo`, {
      method: 'POST',
      csrf: true,
      formData: eqPhotoFd
    });
    assert.equal(eqPhotoRes.status, 201);
    cleanupAssetFiles.push(path.join(ROOT, eqPhotoRes.json.data.imageUrl));
    const eqDel = await admin.req(`/admin/equipment/${encodeURIComponent(qaSku)}`, { method: 'DELETE', csrf: true });
    assert.equal(eqDel.status, 200);
    assert.equal(eqDel.json.data.archived, true);

    // Owner create temp user -> change password -> reset password -> disable -> active session gets 401 ACCOUNT_DISABLED
    const tempEmail = `qa_temp_${Date.now()}@dhanispro.local`;
    cleanupEmails.push(tempEmail);
    const createUserRes = await owner.req('/owner/users', {
      method: 'POST',
      csrf: true,
      body: {
        fullName: 'QA Temp Staff',
        email: tempEmail,
        phone: '081233334444',
        role: 'staff',
        jobFunction: 'Teknisi QA',
        password: 'TempPassword#1'
      }
    });
    assert.equal(createUserRes.status, 201);
    const tempUserId = createUserRes.json.data.id;
    const tempSess = new ApiSession();
    await tempSess.login(tempEmail, 'TempPassword#1');
    const chPw = await tempSess.req('/auth/change-password', {
      method: 'POST',
      csrf: true,
      body: { currentPassword: 'TempPassword#1', newPassword: 'TempPassword#2' }
    });
    assert.equal(chPw.status, 200);
    const rstPw = await owner.req(`/owner/users/${encodeURIComponent(tempUserId)}/reset-password`, {
      method: 'POST',
      csrf: true,
      body: { newPassword: 'TempPassword#3' }
    });
    assert.equal(rstPw.status, 200);
    await owner.req(`/owner/users/${encodeURIComponent(tempUserId)}`, {
      method: 'PATCH',
      csrf: true,
      body: { is_active: false }
    });
    const killedRes = await tempSess.req('/internal/workspace');
    assert.equal(killedRes.status, 401, 'Disabled user active session must immediately return 401');
    assert.equal(killedRes.json?.error?.code, 'ACCOUNT_DISABLED');

    // P1.5 CMS Portfolio upload -> Public GET /portfolio -> Delete
    const cmsFd = new FormData();
    cmsFd.append('title', 'QA Portfolio Event');
    cmsFd.append('subtitle', 'Pengujian CMS P1');
    cmsFd.append('category', 'konser');
    cmsFd.append('photo', new Blob([Buffer.from(SAMPLE_PNG_BASE64, 'base64')], { type: 'image/png' }), 'cms.png');
    const cmsCreate = await admin.req('/admin/portfolio', { method: 'POST', csrf: true, formData: cmsFd });
    assert.equal(cmsCreate.status, 201);
    const cmsId = cmsCreate.json.data.id;
    cleanupCmsIds.push(cmsId);
    cleanupAssetFiles.push(path.join(ROOT, cmsCreate.json.data.image));
    const pubPf = await pub.req('/portfolio');
    assert.equal(pubPf.status, 200);
    assert.ok(pubPf.json.data.some((p) => p.id === cmsId), 'CMS item must appear in public GET /portfolio');
    const cmsDel = await admin.req(`/admin/portfolio/${encodeURIComponent(cmsId)}`, { method: 'DELETE', csrf: true });
    assert.equal(cmsDel.status, 200);
    const pubPfAfter = await pub.req('/portfolio');
    assert.ok(!pubPfAfter.json.data.some((p) => p.id === cmsId), 'Deleted CMS item must not appear publicly');
    console.log('[PASS] P0 + P1 full suite verified (manual/edit/revise/reject/cancel/resolve/photo/archive/users/realtime-401/schedule/search/CMS)');

    // 12. Gemini AI Chat + SSE Streaming + Reset
    const aiChat = await pub.req('/ai/chat', {
      method: 'POST',
      body: { scope: 'customer', message: 'Saya butuh sound system untuk pengajian 500 orang di Bantul.' }
    });
    assert.equal(aiChat.status, 200);
    assert.ok(aiChat.json.data.reply.length > 20);

    const streamRes = await fetch(`${API_BASE}/ai/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify({ scope: 'customer', message: 'Rekomendasi paket wedding outdoor 300 tamu dengan lighting dan genset.' })
    });
    assert.equal(streamRes.status, 200);
    assert.ok((streamRes.headers.get('content-type') || '').includes('text/event-stream'));
    const sseBody = await streamRes.text();
    assert.ok(sseBody.includes('event: delta'), 'SSE stream must emit event: delta');
    assert.ok(sseBody.includes('event: done'), 'SSE stream must emit event: done');
    const aiReset = await pub.req('/ai/reset', { method: 'POST', body: { scope: 'customer' } });
    assert.equal(aiReset.status, 200);
    console.log(`[PASS] Gemini AI chat (${aiChat.json.data.provider}/${aiChat.json.data.model}) + SSE stream verified`);

    // 13. IP Rate Limiting (8 failed logins -> 9th blocked with 429 + Retry-After)
    const rl = new ApiSession();
    for (let i = 1; i <= 8; i += 1) {
      const f = await rl.req('/auth/login', {
        method: 'POST',
        body: { email: 'nonexistent@dhanispro.local', password: 'WrongPassword#99' }
      });
      assert.equal(f.status, 401, `Attempt ${i} should return 401`);
    }
    const blocked = await rl.req('/auth/login', {
      method: 'POST',
      body: { email: 'nonexistent@dhanispro.local', password: 'WrongPassword#99' }
    });
    assert.equal(blocked.status, 429, '9th failed login must trigger 429 RATE_LIMIT_EXCEEDED');
    assert.ok(Number(blocked.headers.get('retry-after')) >= 1, '429 must include Retry-After header');
    console.log('[PASS] Persistent MariaDB IP Rate Limiter verified (429 + Retry-After)');

    await cust.logout();
    await admin.logout();
    await staff.logout();
    await owner.logout();
  } finally {
    // Cleanup QA artifacts cleanly so local DB & storage remain pristine
    try {
      if (cleanupBookingCodes.length > 0) {
        const inList = cleanupBookingCodes.map((c) => `'${c.replace(/'/g, '')}'`).join(',');
        // Grab proof paths to unlink from disk
        const proofOut = execFileSync(
          MYSQL_EXE,
          [
            '-u', 'root', '-N', 'dhanis_pro', '-e',
            `SELECT p.proof_file_url FROM payments p INNER JOIN invoices i ON i.id = p.invoice_id INNER JOIN rental_orders ro ON ro.id = i.rental_order_id INNER JOIN bookings b ON b.id = ro.booking_id WHERE b.booking_code IN (${inList}) AND p.proof_file_url IS NOT NULL;`
          ],
          { encoding: 'utf8' }
        );
        for (const rel of proofOut.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)) {
          cleanupProofFiles.push(path.join(ROOT, rel));
        }
        runMysql(`
          DELETE m FROM maintenance_records m INNER JOIN rental_orders ro ON ro.id = m.rental_order_id INNER JOIN bookings b ON b.id = ro.booking_id WHERE b.booking_code IN (${inList});
          DELETE es FROM event_schedules es INNER JOIN rental_orders ro ON ro.id = es.rental_order_id INNER JOIN bookings b ON b.id = ro.booking_id WHERE b.booking_code IN (${inList});
          DELETE p FROM payments p INNER JOIN invoices i ON i.id = p.invoice_id INNER JOIN rental_orders ro ON ro.id = i.rental_order_id INNER JOIN bookings b ON b.id = ro.booking_id WHERE b.booking_code IN (${inList});
          DELETE i FROM invoices i INNER JOIN rental_orders ro ON ro.id = i.rental_order_id INNER JOIN bookings b ON b.id = ro.booking_id WHERE b.booking_code IN (${inList});
          DELETE ea FROM equipment_availability ea INNER JOIN rental_orders ro ON ro.id = ea.rental_order_id INNER JOIN bookings b ON b.id = ro.booking_id WHERE b.booking_code IN (${inList});
          DELETE roi FROM rental_order_items roi INNER JOIN rental_orders ro ON ro.id = roi.rental_order_id INNER JOIN bookings b ON b.id = ro.booking_id WHERE b.booking_code IN (${inList});
          DELETE ro FROM rental_orders ro INNER JOIN bookings b ON b.id = ro.booking_id WHERE b.booking_code IN (${inList});
          DELETE q FROM quotations q INNER JOIN bookings b ON b.id = q.booking_id WHERE b.booking_code IN (${inList});
          DELETE FROM bookings WHERE booking_code IN (${inList});
          UPDATE equipment SET maintenance_units = 0 WHERE sku = 'LT-BEAM-PAR';
        `);
      }
      if (cleanupEquipmentSkus.length > 0) {
        const skuList = cleanupEquipmentSkus.map((s) => `'${s.replace(/'/g, '')}'`).join(',');
        runMysql(`DELETE FROM equipment WHERE sku IN (${skuList});`);
      }
      if (createdOrderNumber) {
        runMysql(`DELETE FROM audit_logs WHERE entity_id = '${createdOrderNumber.replace(/'/g, '')}';`);
      }
      if (cleanupEmails.length > 0) {
        const emList = cleanupEmails.map((e) => `'${e.replace(/'/g, '')}'`).join(',');
        runMysql(`
          DELETE s FROM staff s INNER JOIN users u ON u.id = s.user_id WHERE u.email IN (${emList});
          DELETE FROM users WHERE email IN (${emList});
        `);
      }
      if (cleanupCmsIds.length > 0) {
        const idList = cleanupCmsIds.map((i) => `'${i.replace(/'/g, '')}'`).join(',');
        runMysql(`DELETE FROM cms_portfolio_items WHERE id IN (${idList});`);
      }
      runMysql(`DELETE FROM customers WHERE whatsapp_number = '081988887777' AND user_id IS NULL;`);
      runMysql('DELETE FROM api_rate_limits;');
      for (const fp of [...cleanupProofFiles, ...cleanupAssetFiles]) {
        if (fs.existsSync(fp)) fs.unlinkSync(fp);
      }
      console.log('[CLEANUP] Temporary QA records, rate limits, and uploaded proof PNG removed cleanly.');
    } catch (cleanErr) {
      console.error('[WARN] Cleanup partial error:', cleanErr.message);
    }
  }
}

main().catch((err) => {
  console.error('[FAIL]', err);
  process.exit(1);
});
