import { INITIAL_EQUIPMENT } from '../data.js';
import { hasLocalPhpApi, getBasePrefix } from './utils.js';
import {
  state,
  applyAuthenticatedUser,
  clearAuthenticatedUser,
  persistCustomerSession
} from './state.js';
import { withAppLoader } from './ui.js';

export async function apiJson(path, { method = 'GET', body = null, csrf = false } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== null) headers['Content-Type'] = 'application/json';
  if (csrf && state.csrfToken) headers['X-CSRF-Token'] = state.csrfToken;

  const res = await fetch(`${getBasePrefix()}/api/v1${path}`, {
    method,
    credentials: 'same-origin',
    headers,
    body: body !== null ? JSON.stringify(body) : undefined
  });
  const payload = await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, data: payload?.data ?? null, meta: payload?.meta ?? null, error: payload?.error ?? null };
}

export async function apiFormData(path, formData) {
  const headers = { Accept: 'application/json' };
  if (state.csrfToken) headers['X-CSRF-Token'] = state.csrfToken;

  const res = await fetch(`${getBasePrefix()}/api/v1${path}`, {
    method: 'POST',
    credentials: 'same-origin',
    headers,
    body: formData
  });
  const payload = await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, data: payload?.data ?? null, meta: payload?.meta ?? null, error: payload?.error ?? null };
}

function mergeEquipmentRows(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return;
  const existingMeta = new Map(INITIAL_EQUIPMENT.map((e) => [e.id, e]));
  state.equipment = rows.map((row) => {
    const base = existingMeta.get(row.slug || row.id) || {};
    const imgs = Array.isArray(row.images) && row.images.length > 0 ? row.images : base.gallery?.map((g) => g.src) || [];
    return {
      ...base,
      id: row.slug || row.id,
      dbId: row.dbId || row.id,
      slug: row.slug || row.id,
      sku: row.sku,
      category: row.category || base.category || 'sound-system',
      categoryCode: row.categoryCode || base.categoryCode || 'EQP',
      categoryLabel: row.categoryLabel || base.categoryLabel || 'Peralatan Event',
      name: row.name,
      brand: row.brand || base.brand || 'Dhanis Production',
      model: row.model || base.model || '-',
      shortDesc: row.shortDesc || base.shortDesc || '',
      specs: Array.isArray(row.specs) && row.specs.length > 0 ? row.specs : base.specs || [],
      inclusions: Array.isArray(row.inclusions) && row.inclusions.length > 0 ? row.inclusions : base.inclusions || [],
      idealFor: Array.isArray(row.idealFor) && row.idealFor.length > 0 ? row.idealFor : base.idealFor || [],
      image: base.image || imgs[0] || './assets/images/portfolio/portfolio-01.jpg',
      imageAlt: base.imageAlt || row.name,
      gallery: base.gallery && base.gallery.length > 0
        ? base.gallery
        : imgs.map((src) => ({ src, caption: row.name })),
      unitPrice: Number(row.unitPrice ?? base.unitPrice ?? 0),
      priceUnit: row.priceUnit || base.priceUnit || 'per event / hari',
      showPrice: row.showPrice !== undefined ? Boolean(row.showPrice) : true,
      totalUnits: Number(row.totalUnits ?? base.totalUnits ?? 1),
      maintenanceUnits: Number(row.maintenanceUnits ?? base.maintenanceUnits ?? 0),
      damagedUnits: Number(row.damagedUnits ?? base.damagedUnits ?? 0),
      bufferUnits: Number(row.bufferUnits ?? base.bufferUnits ?? 0),
      publishStatus: row.publishStatus || 'Published',
      dataOrigin: row.dataOrigin || base.dataOrigin || 'MariaDB dhanis_pro'
    };
  });
}

function normalizeRentalOrders(list) {
  if (!Array.isArray(list)) return [];
  return list.map((ro) => {
    const prepArr = Array.isArray(ro.prepChecked) ? ro.prepChecked : [];
    const prepMap = {};
    prepArr.forEach((id) => {
      prepMap[id] = true;
    });
    return {
      ...ro,
      number: ro.orderNumber || ro.number,
      orderNumber: ro.orderNumber || ro.number,
      prepCheckedList: prepArr,
      prepChecked: prepMap,
      conditionChecks: ro.returnConditions || {}
    };
  });
}

export async function syncCatalogFromLocalApi(onUpdated) {
  if (!hasLocalPhpApi()) return;
  try {
    const res = await apiJson('/products');
    if (res.ok && Array.isArray(res.data) && res.data.length > 0) {
      mergeEquipmentRows(res.data);
      if (typeof onUpdated === 'function') onUpdated();
    }
  } catch {
    // Keep verified public baseline catalog cleanly when offline.
  }
}

export async function hydrateInternalWorkspace(onUpdated) {
  if (!hasLocalPhpApi() || !state.authenticated || !['admin', 'staff', 'owner'].includes(state.role)) {
    return false;
  }
  state.workspaceLoading = true;
  state.workspaceError = '';
  try {
    const res = await apiJson('/internal/workspace');
    state.workspaceLoading = false;
    if (!res.ok || !res.data) {
      state.workspaceError = res.error?.message || `Gagal memuat data operasional dari server (HTTP ${res.status}).`;
      if (typeof onUpdated === 'function') onUpdated();
      return false;
    }
    const d = res.data;
    mergeEquipmentRows(d.equipment);
    state.bookings = Array.isArray(d.bookings) ? d.bookings : [];
    state.quotations = Array.isArray(d.quotations) ? d.quotations : [];
    state.rentalOrders = normalizeRentalOrders(d.rentalOrders);
    state.invoices = Array.isArray(d.invoices) ? d.invoices : [];
    state.payments = Array.isArray(d.payments) ? d.payments : [];
    state.maintenanceRecords = Array.isArray(d.maintenanceRecords) ? d.maintenanceRecords : [];
    state.customers = Array.isArray(d.customers) ? d.customers : [];
    state.auditLogs = Array.isArray(d.auditLogs) ? d.auditLogs : [];
    state.users = Array.isArray(d.users) ? d.users : [];
    if (!state.aiInternalBookingId && state.bookings.length > 0) {
      state.aiInternalBookingId = state.bookings[0].id;
    }
    state.workspaceLoaded = true;
    state.workspaceError = '';
    if (typeof onUpdated === 'function') onUpdated();
    return true;
  } catch {
    state.workspaceLoading = false;
    state.workspaceError = 'Koneksi ke server MariaDB terputus. Periksa jaringan lalu muat ulang data.';
    if (typeof onUpdated === 'function') onUpdated();
    return false;
  }
}

export async function syncCustomerPortalData(onUpdated) {
  if (!hasLocalPhpApi() || !state.authenticated) return false;
  try {
    const res = await apiJson('/auth/my-bookings');
    if (!res.ok || !Array.isArray(res.data)) return false;
    const dbBookings = res.data;
    const dbCodes = new Set(dbBookings.map((b) => b.id));
    const localOnly = state.customerBookings.filter((b) => !dbCodes.has(b.id) && !b.syncedToDb);
    state.customerBookings = [...dbBookings, ...localOnly];
    state.quotations = Array.isArray(res.meta?.quotations) ? res.meta.quotations : [];
    state.rentalOrders = normalizeRentalOrders(res.meta?.rental_orders || []);
    state.invoices = Array.isArray(res.meta?.invoices) ? res.meta.invoices : [];
    state.payments = Array.isArray(res.meta?.payments) ? res.meta.payments : [];
    persistCustomerSession();
    if (typeof onUpdated === 'function') onUpdated();
    return true;
  } catch {
    return false;
  }
}

export async function refreshActiveRoleData(onUpdated) {
  if (!state.authenticated) return;
  if (['admin', 'staff', 'owner'].includes(state.role)) {
    await hydrateInternalWorkspace(onUpdated);
  } else {
    await syncCustomerPortalData(onUpdated);
  }
}

export async function hydrateServerSession(requestedHash, { navigate, renderApp, defaultRouteForRole, portal = 'all', onWrongPortal = null }) {
  if (!hasLocalPhpApi()) {
    state.authHydrated = true;
    if (requestedHash) navigate(requestedHash, null, false);
    else renderApp();
    return;
  }
  let portalMismatchRole = null;
  try {
    const res = await apiJson('/auth/me');
    if (res.ok && res.data) {
      state.csrfToken = res.data.csrf_token || '';
      if (res.data.authenticated && res.data.user) {
        const userRole = String(res.data.user.role || 'customer');
        const isInternalUser = ['admin', 'staff', 'owner'].includes(userRole);
        const matchesPortal =
          portal === 'all' ||
          (portal === 'customer' && userRole === 'customer') ||
          (portal === 'internal' && isInternalUser);
        if (matchesPortal) {
          applyAuthenticatedUser(res.data.user, state.csrfToken);
          if (isInternalUser) {
            await hydrateInternalWorkspace(null);
          } else {
            await syncCustomerPortalData(null);
          }
        } else {
          // Keep client portal state isolated without clobbering the other portal's server cookie.
          clearAuthenticatedUser();
          portalMismatchRole = userRole;
        }
      }
    }
  } catch {
    // Keep guest view cleanly on network failure.
  }
  state.authHydrated = true;
  if (portalMismatchRole && typeof onWrongPortal === 'function') {
    onWrongPortal(portalMismatchRole);
  }
  if (requestedHash) {
    navigate(requestedHash, null, false);
  } else if (state.authenticated && state.role !== 'customer' && (state.route === 'home' || state.route === 'login')) {
    navigate(defaultRouteForRole(state.role), null, true);
  } else if (state.authenticated && portal === 'internal' && state.route === 'login') {
    navigate(defaultRouteForRole(state.role), null, true);
  } else {
    renderApp();
  }
}

export async function performServerLogout({ showToast, navigate, postLogoutRoute = 'login' }) {
  if (hasLocalPhpApi()) {
    try {
      await withAppLoader(
        'MENGAKHIRI SESI',
        () => apiJson('/auth/logout', { method: 'POST', csrf: true }),
        { mode: 'action', minShowMs: 280 }
      );
    } catch {
      // Clear local UI state cleanly even if network drops.
    }
  }
  clearAuthenticatedUser();
  showToast('Anda telah keluar dari sesi Dhanis Pro.');
  navigate(postLogoutRoute);
}

/**
 * Streams real-time SSE chunks from POST /api/v1/ai/stream (Gemini Interactions API).
 */
export async function apiStreamAi({ scope = 'customer', message, bookingCode = '', onStatus, onDelta, onDone }) {
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'text/event-stream'
  };
  if (scope === 'internal' && state.csrfToken) {
    headers['X-CSRF-Token'] = state.csrfToken;
  }

  const res = await fetch(`${getBasePrefix()}/api/v1/ai/stream`, {
    method: 'POST',
    credentials: 'same-origin',
    headers,
    body: JSON.stringify({
      scope,
      message,
      booking_code: bookingCode || undefined
    })
  });

  if (!res.ok) {
    const errPayload = await res.json().catch(() => null);
    throw new Error(errPayload?.error?.message || `HTTP ${res.status}`);
  }

  const ctype = (res.headers.get('content-type') || '').toLowerCase();
  if (!ctype.includes('text/event-stream') || !res.body) {
    const payload = await res.json().catch(() => null);
    if (payload?.data && typeof onDone === 'function') onDone(payload.data);
    return payload?.data ?? null;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let finalData = null;

  const dispatchBlock = (block) => {
    const lines = block.split('\n');
    let eventName = 'message';
    const dataLines = [];
    for (const ln of lines) {
      if (ln.startsWith('event:')) eventName = ln.slice(6).trim();
      else if (ln.startsWith('data:')) dataLines.push(ln.slice(5).trimStart());
    }
    if (dataLines.length === 0) return;
    let parsed = null;
    try {
      parsed = JSON.parse(dataLines.join('\n'));
    } catch {
      return;
    }
    if (eventName === 'status' && typeof onStatus === 'function') onStatus(parsed);
    else if (eventName === 'delta' && typeof onDelta === 'function') onDelta(parsed);
    else if (eventName === 'done') {
      finalData = parsed;
      if (typeof onDone === 'function') onDone(parsed);
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
    let sepIdx = buffer.indexOf('\n\n');
    while (sepIdx !== -1) {
      const block = buffer.slice(0, sepIdx).trim();
      buffer = buffer.slice(sepIdx + 2);
      if (block) dispatchBlock(block);
      sepIdx = buffer.indexOf('\n\n');
    }
  }
  if (buffer.trim()) dispatchBlock(buffer.trim());
  return finalData;
}

export function apiCreateQuotation(payload) {
  return apiJson('/quotations', { method: 'POST', body: payload, csrf: true });
}

export function apiApproveQuotation(quotationNumber) {
  return apiJson(`/quotations/${encodeURIComponent(quotationNumber)}/approve`, { method: 'POST', body: {}, csrf: true });
}

export function apiCreateRentalOrder(bookingCode) {
  return apiJson('/rental-orders', { method: 'POST', body: { booking_code: bookingCode }, csrf: true });
}

export function apiCreateInvoice(orderNumber, invoiceType = 'DP') {
  return apiJson('/invoices', { method: 'POST', body: { order_number: orderNumber, invoice_type: invoiceType }, csrf: true });
}

export function apiUploadPaymentProof(formData) {
  return apiFormData('/payments/proof', formData);
}

export function apiVerifyPayment(payload) {
  if (payload instanceof FormData) {
    return apiFormData('/payments', payload);
  }
  return apiJson('/payments', { method: 'POST', body: payload, csrf: true });
}

export function apiUpdatePrepChecklist(orderNumber, checkedIds) {
  return apiJson(`/rental-orders/${encodeURIComponent(orderNumber)}/prep`, {
    method: 'PATCH',
    body: { checked_ids: checkedIds },
    csrf: true
  });
}

export function apiDispatchOrder(orderNumber, checkedIds) {
  return apiJson(`/rental-orders/${encodeURIComponent(orderNumber)}/dispatch`, {
    method: 'POST',
    body: { checked_ids: checkedIds },
    csrf: true
  });
}

export function apiReturnOrder(orderNumber, conditions) {
  return apiJson(`/rental-orders/${encodeURIComponent(orderNumber)}/return`, {
    method: 'POST',
    body: { conditions },
    csrf: true
  });
}

export function apiCreateEquipment(payload) {
  return apiJson('/admin/equipment', { method: 'POST', body: payload, csrf: true });
}

export function apiPatchEquipment(equipKey, payload) {
  return apiJson(`/admin/equipment/${encodeURIComponent(equipKey)}`, { method: 'PATCH', body: payload, csrf: true });
}

export function apiPatchOwnerUser(userId, isActive) {
  return apiJson(`/owner/users/${encodeURIComponent(userId)}`, { method: 'PATCH', body: { is_active: Boolean(isActive) }, csrf: true });
}
