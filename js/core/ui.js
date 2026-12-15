import { COMPANY_INFO, LEGAL_DOCS, TECHNICAL_GUIDES } from '../data.js';
import { esc, rp, todayISO, assetPath } from './utils.js';
import { state, calcItemsSubtotal, getInvoiceMetrics } from './state.js';

let lastTriggerEl = null;
let releaseFocusTrap = null;
let drawerCloseTimer = null;
let modalCloseTimer = null;
let activeLightboxItems = [];
let activeLightboxIndex = 0;

const DEFAULT_PRELOADER_CAPTION =
  typeof document !== 'undefined' && document.documentElement?.dataset?.portal === 'internal'
    ? 'PORTAL INTERNAL · DHANIS PRODUCTION'
    : 'DHANIS PRODUCTION · YOGYAKARTA';
const activeLoaderTokens = new Map();
let nextLoaderTokenId = 1;
let preloaderExitTimer = null;
let initialPreloaderDone = false;

function isPreloaderDisabled() {
  return typeof window !== 'undefined' && Boolean(window.location?.search?.includes('nopreloader=1'));
}

function prefersReducedMotion() {
  return typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function getPreloaderParts() {
  return {
    el: document.getElementById('app-preloader'),
    captionEl: document.getElementById('app-preloader-caption')
  };
}

function hasShownActiveLoader() {
  for (const entry of activeLoaderTokens.values()) {
    if (entry.shown) return entry;
  }
  return null;
}

function getLatestShownLoader() {
  let latest = null;
  for (const entry of activeLoaderTokens.values()) {
    if (entry.shown) latest = entry;
  }
  return latest;
}

export function dismissInitialPreloader() {
  if (initialPreloaderDone) return;
  initialPreloaderDone = true;
  const { el, captionEl } = getPreloaderParts();
  if (!el) return;

  if (isPreloaderDisabled() || el.hidden) {
    document.documentElement.classList.remove('is-preloading');
    if (window.__dhanisPreloaderFailsafe) {
      window.clearTimeout(window.__dhanisPreloaderFailsafe);
      window.__dhanisPreloaderFailsafe = null;
    }
    if (!hasShownActiveLoader()) {
      el.hidden = true;
      el.setAttribute('aria-hidden', 'true');
      el.classList.remove('is-exiting', 'is-active', 'is-route-loader');
    }
    return;
  }

  if (el.dataset.dismissing === '1') return;
  el.dataset.dismissing = '1';

  const reduced = prefersReducedMotion();
  const minDisplay = reduced ? 180 : 880;
  const startedAt = Number(window.__dhanisPreloaderStart || Date.now());
  const elapsed = Math.max(0, Date.now() - startedAt);
  const waitMs = Math.max(0, minDisplay - elapsed);
  const exitMs = reduced ? 180 : 420;

  window.setTimeout(() => {
    if (window.__dhanisPreloaderFailsafe) {
      window.clearTimeout(window.__dhanisPreloaderFailsafe);
      window.__dhanisPreloaderFailsafe = null;
    }
    delete el.dataset.dismissing;
    document.documentElement.classList.remove('is-preloading');

    const latestShown = getLatestShownLoader();
    if (latestShown) {
      el.classList.add('is-active', 'is-route-loader');
      el.hidden = false;
      el.removeAttribute('aria-hidden');
      if (captionEl) captionEl.textContent = latestShown.caption;
      return;
    }

    void el.offsetWidth;
    el.classList.remove('is-active');
    el.classList.add('is-exiting');
    preloaderExitTimer = window.setTimeout(() => {
      preloaderExitTimer = null;
      if (hasShownActiveLoader() || document.documentElement.classList.contains('is-preloading')) return;
      el.hidden = true;
      el.setAttribute('aria-hidden', 'true');
      el.classList.remove('is-exiting', 'is-route-loader');
      if (captionEl) captionEl.textContent = DEFAULT_PRELOADER_CAPTION;
    }, exitMs);
  }, waitMs);
}

export function showAppLoader(caption = 'MEMUAT HALAMAN', opts = {}) {
  const { mode = 'action', delayMs = 0, minShowMs = 300, maxShowMs = 7000 } = opts;
  const { el, captionEl } = getPreloaderParts();
  if (!el || isPreloaderDisabled()) return () => {};
  if (mode === 'route' && prefersReducedMotion()) return () => {};

  const tokenId = nextLoaderTokenId++;
  const safeCaption = String(caption || DEFAULT_PRELOADER_CAPTION).trim().toUpperCase();
  const entry = {
    id: tokenId,
    caption: safeCaption || DEFAULT_PRELOADER_CAPTION,
    mode,
    minShowMs,
    shown: false,
    shownAt: 0,
    delayTimer: null,
    failsafeTimer: null,
    released: false
  };
  activeLoaderTokens.set(tokenId, entry);

  const activate = () => {
    if (entry.released) return;
    entry.shown = true;
    entry.shownAt = Date.now();
    if (preloaderExitTimer) {
      window.clearTimeout(preloaderExitTimer);
      preloaderExitTimer = null;
    }
    delete el.dataset.dismissing;
    el.classList.remove('is-exiting');
    el.classList.add('is-active', 'is-route-loader');
    el.hidden = false;
    el.removeAttribute('aria-hidden');
    el.setAttribute('aria-label', entry.caption);
    if (captionEl) captionEl.textContent = entry.caption;
    document.documentElement.classList.add('is-loading-overlay');
  };

  if (delayMs > 0) {
    entry.delayTimer = window.setTimeout(activate, delayMs);
  } else {
    activate();
  }

  const release = () => {
    if (entry.released) return;
    entry.released = true;
    if (entry.delayTimer) {
      window.clearTimeout(entry.delayTimer);
      entry.delayTimer = null;
    }
    if (entry.failsafeTimer) {
      window.clearTimeout(entry.failsafeTimer);
      entry.failsafeTimer = null;
    }
    activeLoaderTokens.delete(tokenId);

    const remainingShown = getLatestShownLoader();
    if (remainingShown) {
      if (captionEl) captionEl.textContent = remainingShown.caption;
      el.setAttribute('aria-label', remainingShown.caption);
      return;
    }

    if (!entry.shown) return;

    const reduced = prefersReducedMotion();
    const waitHideMs = reduced ? 0 : Math.max(0, Number(entry.minShowMs || 0) - (Date.now() - entry.shownAt));
    const exitMs = reduced ? 140 : 240;

    const finishHide = () => {
      if (hasShownActiveLoader() || document.documentElement.classList.contains('is-preloading')) return;
      el.classList.remove('is-active');
      el.classList.add('is-exiting');
      document.documentElement.classList.remove('is-loading-overlay');
      if (preloaderExitTimer) {
        window.clearTimeout(preloaderExitTimer);
      }
      preloaderExitTimer = window.setTimeout(() => {
        preloaderExitTimer = null;
        if (hasShownActiveLoader() || document.documentElement.classList.contains('is-preloading')) return;
        el.hidden = true;
        el.setAttribute('aria-hidden', 'true');
        el.classList.remove('is-exiting', 'is-route-loader');
        el.setAttribute('aria-label', 'Memuat Dhanis Production');
        if (captionEl) captionEl.textContent = DEFAULT_PRELOADER_CAPTION;
      }, exitMs);
    };

    if (waitHideMs === 0) {
      finishHide();
    } else {
      window.setTimeout(finishHide, waitHideMs);
    }
  };

  entry.failsafeTimer = window.setTimeout(release, maxShowMs);
  return release;
}

export async function withAppLoader(caption, asyncFn, opts = {}) {
  const release = showAppLoader(caption, opts);
  try {
    return await asyncFn();
  } finally {
    release();
  }
}

export function renderBrandLoader(label = 'Memuat data...', variant = 'inline') {
  const safeVariant = variant === 'panel' ? 'panel' : 'inline';
  const bars = Array.from({ length: 14 }, (_, i) => `<span class="brand-loader-wave-bar bar-${i + 1}"></span>`).join('');
  return `
    <div class="brand-loader brand-loader--${safeVariant}" role="status" aria-live="polite">
      <span class="brand-loader-logo-box" aria-hidden="true">
        <img src="${esc(assetPath('assets/images/logo/dhanis-production-logo.png'))}" alt="" class="brand-loader-logo-img" width="72" height="24" decoding="async">
      </span>
      <div class="brand-loader-body">
        <div class="brand-loader-wave" aria-hidden="true">${bars}</div>
        <span class="brand-loader-text">${esc(label)}</span>
      </div>
    </div>`;
}

export function pulseSwap(el) {
  if (!el || prefersReducedMotion()) return;
  el.classList.remove('content-swap');
  void el.offsetWidth;
  el.classList.add('content-swap');
}

export function showToast(msg) {
  const region = document.getElementById('toast-region');
  if (!region) return;
  const el = document.createElement('div');
  el.className = 'toast-item';
  el.textContent = '';
  region.appendChild(el);
  window.requestAnimationFrame(() => {
    el.textContent = msg;
  });
  if (prefersReducedMotion()) {
    window.setTimeout(() => el.remove(), 3400);
    return;
  }
  window.setTimeout(() => {
    el.classList.add('is-leaving');
  }, 3350);
  window.setTimeout(() => el.remove(), 3520);
}

export function trapFocus(container, onClose) {
  const selector = 'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';
  function onKeydown(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key !== 'Tab') return;
    const focusable = Array.from(container.querySelectorAll(selector)).filter((el) => el.offsetParent !== null);
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }
  container.addEventListener('keydown', onKeydown);
  return () => container.removeEventListener('keydown', onKeydown);
}

export function setFieldError(errorEl, message, fields = []) {
  fields.forEach((f) => {
    if (!f) return;
    f.setAttribute('aria-invalid', 'true');
    if (errorEl?.id) f.setAttribute('aria-describedby', errorEl.id);
  });
  if (errorEl) {
    errorEl.setAttribute('role', 'alert');
    errorEl.textContent = message;
    errorEl.hidden = false;
  }
  const firstBad = fields.find(Boolean);
  if (firstBad && typeof firstBad.focus === 'function') firstBad.focus();
}

export function clearFieldErrors(form, errorEl) {
  form?.querySelectorAll('[aria-invalid="true"]').forEach((el) => {
    el.removeAttribute('aria-invalid');
    el.removeAttribute('aria-describedby');
  });
  if (errorEl) {
    errorEl.hidden = true;
    errorEl.textContent = '';
  }
}

export function closeDrawer(immediate = false) {
  const backdrop = document.getElementById('drawer-backdrop');
  if (!backdrop || backdrop.hidden) return;
  if (drawerCloseTimer) {
    clearTimeout(drawerCloseTimer);
    drawerCloseTimer = null;
  }
  const trigger = document.getElementById('mobile-menu-btn');
  if (trigger) {
    trigger.setAttribute('aria-expanded', 'false');
    trigger.setAttribute('aria-label', 'Buka menu navigasi');
  }
  document.body.style.overflow = '';
  if (releaseFocusTrap) {
    releaseFocusTrap();
    releaseFocusTrap = null;
  }
  if (!immediate && lastTriggerEl && typeof lastTriggerEl.focus === 'function') {
    lastTriggerEl.focus();
  }
  if (immediate || prefersReducedMotion()) {
    backdrop.classList.remove('is-closing');
    backdrop.hidden = true;
    return;
  }
  if (!backdrop.classList.contains('is-closing')) {
    backdrop.classList.add('is-closing');
  }
  drawerCloseTimer = window.setTimeout(() => {
    drawerCloseTimer = null;
    backdrop.classList.remove('is-closing');
    backdrop.hidden = true;
  }, 140);
}

export function closeModal(immediate = false) {
  const backdrop = document.getElementById('modal-backdrop');
  if (!backdrop || backdrop.hidden) return;
  if (modalCloseTimer) {
    clearTimeout(modalCloseTimer);
    modalCloseTimer = null;
  }
  document.body.style.overflow = '';
  if (releaseFocusTrap) {
    releaseFocusTrap();
    releaseFocusTrap = null;
  }
  if (!immediate && lastTriggerEl && typeof lastTriggerEl.focus === 'function') {
    lastTriggerEl.focus();
  }
  if (immediate || prefersReducedMotion()) {
    backdrop.classList.remove('is-closing');
    backdrop.hidden = true;
    return;
  }
  if (!backdrop.classList.contains('is-closing')) {
    backdrop.classList.add('is-closing');
  }
  modalCloseTimer = window.setTimeout(() => {
    modalCloseTimer = null;
    backdrop.classList.remove('is-closing');
    backdrop.hidden = true;
  }, 140);
}

export function openModal(title, htmlContent) {
  closeDrawer(true);
  if (modalCloseTimer) {
    clearTimeout(modalCloseTimer);
    modalCloseTimer = null;
  }
  if (releaseFocusTrap) {
    releaseFocusTrap();
    releaseFocusTrap = null;
  }
  lastTriggerEl = document.activeElement;
  document.getElementById('modal-title').textContent = title;
  document.getElementById('modal-body').innerHTML = htmlContent;
  const backdrop = document.getElementById('modal-backdrop');
  const modal = document.getElementById('app-modal');
  backdrop.classList.remove('is-closing');
  backdrop.hidden = false;
  document.body.style.overflow = 'hidden';
  releaseFocusTrap = trapFocus(modal, closeModal);
  document.getElementById('modal-close-btn').focus();
}

export function openDrawer() {
  closeModal(true);
  if (drawerCloseTimer) {
    clearTimeout(drawerCloseTimer);
    drawerCloseTimer = null;
  }
  if (releaseFocusTrap) {
    releaseFocusTrap();
    releaseFocusTrap = null;
  }
  lastTriggerEl = document.activeElement;
  const backdrop = document.getElementById('drawer-backdrop');
  const drawer = document.getElementById('mobile-drawer');
  if (!backdrop || !drawer) return;
  backdrop.classList.remove('is-closing');
  backdrop.hidden = false;
  const trigger = document.getElementById('mobile-menu-btn');
  if (trigger) {
    trigger.setAttribute('aria-expanded', 'true');
    trigger.setAttribute('aria-label', 'Tutup menu navigasi');
  }
  document.body.style.overflow = 'hidden';
  releaseFocusTrap = trapFocus(drawer, closeDrawer);
  const firstFocus = drawer.querySelector('[aria-current="page"]') || drawer.querySelector('.nav-drawer-item, button, a');
  if (firstFocus && typeof firstFocus.focus === 'function') firstFocus.focus();
}

export function toggleDrawer() {
  const backdrop = document.getElementById('drawer-backdrop');
  if (!backdrop) return;
  if (backdrop.hidden || backdrop.classList.contains('is-closing')) openDrawer();
  else closeDrawer();
}

function buildLightboxBody(items, idx) {
  const cur = items[idx] || items[0];
  if (!cur) return '';
  const hasMulti = items.length > 1;
  return `
    <figure class="lightbox-figure">
      <img src="${esc(cur.src)}" alt="${esc(cur.alt || cur.title || cur.caption || 'Dokumentasi Dhanis Production')}" class="lightbox-img" width="960" height="720" decoding="async">
      <figcaption>
        <div style="font-weight:700;margin-bottom:4px;">${esc(cur.title || cur.caption || 'Dokumentasi Dhanis Production')}</div>
        ${cur.subtitle ? `<p style="font-size:0.88rem;color:var(--color-text-secondary);margin:0;">${esc(cur.subtitle)}</p>` : ''}
      </figcaption>
      ${
        hasMulti
          ? `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;padding-top:8px;border-top:1px solid var(--color-border);">
              <button type="button" class="btn btn-secondary" data-lightbox-step="-1">Foto Sebelumnya</button>
              <span class="mono" style="font-size:0.82rem;">${idx + 1} / ${items.length}</span>
              <button type="button" class="btn btn-secondary" data-lightbox-step="1">Foto Berikutnya</button>
            </div>`
          : ''
      }
    </figure>
  `;
}

export function openLightbox(items, startIndex = 0, modalHeading = 'Pratinjau Dokumentasi') {
  if (!items || items.length === 0) return;
  activeLightboxItems = items;
  activeLightboxIndex = ((startIndex % items.length) + items.length) % items.length;
  openModal(modalHeading, buildLightboxBody(activeLightboxItems, activeLightboxIndex));
}

export function stepLightbox(delta) {
  if (activeLightboxItems.length <= 1) return;
  activeLightboxIndex = (activeLightboxIndex + Number(delta) + activeLightboxItems.length) % activeLightboxItems.length;
  document.getElementById('modal-body').innerHTML = buildLightboxBody(activeLightboxItems, activeLightboxIndex);
}

export function openGuideModal(guideId) {
  const guide = TECHNICAL_GUIDES.find((g) => g.id === guideId);
  if (!guide) return;
  const highlightsHtml =
    Array.isArray(guide.highlights) && guide.highlights.length > 0
      ? `
        <div style="padding:12px 14px;border:1px solid var(--color-border);border-radius:var(--radius-md);background:var(--color-surface-subtle);">
          <div style="font-size:0.84rem;font-weight:700;margin-bottom:6px;color:var(--color-text-primary);">Poin Praktis Lapangan</div>
          <ul style="margin:0;padding-left:18px;display:grid;gap:6px;font-size:0.9rem;color:var(--color-text-secondary);">
            ${guide.highlights.map((h) => `<li>${esc(h)}</li>`).join('')}
          </ul>
        </div>`
      : '';
  openModal(
    guide.title,
    `
      <div style="display:grid;gap:14px;">
        <img src="${esc(guide.image)}" alt="${esc(guide.title)}" class="lightbox-img" width="960" height="600" decoding="async" style="max-height:42dvh;">
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
          ${guide.categoryLabel ? `<span class="badge badge-neutral">${esc(guide.categoryLabel)}</span>` : ''}
          <span class="badge badge-neutral">Panduan Teknis Dhanis Production</span>
        </div>
        <p style="margin:0;line-height:1.65;">${esc(guide.summary)}</p>
        ${highlightsHtml}
        <div style="display:flex;flex-wrap:wrap;gap:8px;padding-top:8px;border-top:1px solid var(--color-border);">
          <button type="button" class="btn btn-primary" data-guide-ask-ai="${esc(guide.id)}">Tanyakan Topik Ini ke Dhanis AI</button>
          <a class="btn btn-secondary" href="${esc(COMPANY_INFO.whatsappUrl)}" target="_blank" rel="noopener noreferrer">Konsultasi WhatsApp</a>
        </div>
      </div>
    `
  );
}

export function openDocumentPreview(kind, id) {
  const bookingPool = state.bookings.length > 0 ? state.bookings : state.customerBookings;
  let docTitle = '';
  let docNo = id;
  let bk = null;
  let items = [];
  let sub = 0;
  let addFee = 0;
  let discount = 0;
  let dpPct = 40;
  let extraMeta = '';
  let paid = 0;
  let stampLabel = '';

  if (kind === 'quotation') {
    const qt = state.quotations.find((q) => q.number === id);
    if (!qt) return;
    bk = bookingPool.find((b) => b.id === qt.bookingId);
    items = Array.isArray(qt.items) && qt.items.length > 0 ? qt.items : bk?.items || [];
    docTitle = 'PENAWARAN HARGA (QUOTATION)';
    sub = Number(qt.subtotal || calcItemsSubtotal(items));
    const feesList = Array.isArray(qt.additionalFees) ? qt.additionalFees : [];
    addFee = feesList.reduce((s, f) => s + Number(f.amount || 0), 0);
    discount = Number(qt.discount || 0);
    dpPct = Number(qt.dpPercent || 40);
    stampLabel = qt.status;
    extraMeta = `Berlaku hingga: ${qt.validUntil} | Catatan: Penawaran belum mengunci stok sebelum konfirmasi Admin.`;
  } else {
    let targetPay = null;
    let inv = state.invoices.find((i) => i.number === id);
    if (!inv && kind === 'receipt') {
      targetPay = state.payments.find((p) => p.receiptNumber === id || p.code === id) || null;
      if (targetPay) {
        inv = state.invoices.find((i) => i.number === targetPay.invoiceNumber);
      }
    }
    if (!inv) return;
    bk = bookingPool.find((b) => b.id === inv.bookingId);
    const ro = state.rentalOrders.find((r) => r.orderNumber === inv.orderNumber || r.number === inv.orderNumber);
    items = ro?.items?.length ? ro.items : bk?.items || [];
    const m = getInvoiceMetrics(inv);
    sub = m.itemSub;
    addFee = m.addFee;
    discount = m.discount;
    dpPct = m.total > 0 ? Math.round((m.dpRequired / m.total) * 100) : 40;
    paid = m.verifiedPaid;
    if (kind === 'invoice') {
      docTitle = 'INVOICE / FAKTUR TAGIHAN';
      stampLabel = m.paymentStatus;
      extraMeta = `Jatuh tempo pelunasan: ${inv.dueDate} (setelah check sound H-0) | Status: ${m.paymentStatus}`;
    } else {
      const latestPay = targetPay || state.payments.find((p) => p.invoiceNumber === inv.number && p.status === 'Verified');
      docTitle = 'KUITANSI PEMBAYARAN (RECEIPT)';
      docNo = latestPay?.receiptNumber || `RCP-${inv.number}`;
      stampLabel = 'TERVERIFIKASI';
      extraMeta = latestPay
        ? `Pembayaran terverifikasi (${latestPay.stage}, ${rp(latestPay.amount)}) via ${latestPay.method} Ref: ${latestPay.reference}`
        : 'Pembayaran terverifikasi';
    }
  }

  const total = Math.max(0, sub + addFee - discount);
  const dpAmt = Math.round((total * dpPct) / 100);
  const remaining = Math.max(0, total - paid);

  const html = `
    <div class="doc-paper">
      <div class="doc-paper-header">
        <div style="display:flex;gap:12px;align-items:flex-start;">
          <img src="${esc(assetPath('assets/images/logo/dhanis-production-logo.png'))}" alt="Logo Dhanis Production" width="84" height="28" style="background:#111210;padding:4px 8px;border-radius:4px;">
          <div>
            <strong class="mono" style="font-size:1rem;">DHANIS PRODUCTION</strong><br>
            <span style="font-size:0.8rem;">${esc(COMPANY_INFO.address)}</span><br>
            <span style="font-size:0.8rem;">${esc(COMPANY_INFO.phone)} | ${esc(COMPANY_INFO.email)}</span>
          </div>
        </div>
        <div style="text-align:right;">
          <strong style="font-size:0.96rem;">${docTitle}</strong><br>
          <span class="mono" style="font-weight:700;">${esc(docNo)}</span><br>
          <span class="badge badge-info" style="margin-top:4px;">${esc(stampLabel)}</span>
        </div>
      </div>
      <p style="font-size:0.85rem;margin-bottom:12px;">
        <strong>Pelanggan:</strong> ${bk ? `${esc(bk.customerName)} (${esc(bk.organization || 'Individu')})` : '-'}<br>
        <strong>Acara &amp; Jadwal:</strong> ${bk ? `${esc(bk.eventName || bk.eventType)} | ${esc(bk.startDate)}${bk.endDate && bk.endDate !== bk.startDate ? ` s/d ${esc(bk.endDate)}` : ''} | ${esc(bk.venue)}` : '-'}<br>
        <strong>Keterangan:</strong> ${esc(extraMeta)}
      </p>
      <table class="data-table" style="margin-bottom:14px;border:1px solid #CBD5E1;">
        <thead><tr><th>SKU</th><th>Perlengkapan</th><th>Qty</th><th>Durasi</th><th>Harga</th><th>Subtotal</th></tr></thead>
        <tbody>
          ${items
            .map((it) => {
              const eq = state.equipment.find((e) => e.id === it.equipmentId || e.sku === it.sku);
              const sku = it.sku || eq?.sku || '-';
              const name = it.name || eq?.name || it.equipmentId;
              const price = Number(it.unitPrice ?? eq?.unitPrice ?? 0);
              const qty = Number(it.qty || 1);
              const dur = Number(it.duration || 1);
              return `<tr>
                <td class="mono">${esc(sku)}</td>
                <td>${esc(name)}</td>
                <td class="mono">${qty}</td>
                <td class="mono">${dur} hr</td>
                <td class="mono">${rp(price)}</td>
                <td class="mono">${rp(price * qty * dur)}</td>
              </tr>`;
            })
            .join('')}
        </tbody>
      </table>
      <ul class="spec-list">
        <li class="spec-row"><span>Subtotal Peralatan</span><span class="mono">${rp(sub)}</span></li>
        <li class="spec-row"><span>Biaya Tambahan</span><span class="mono">${rp(addFee)}</span></li>
        <li class="spec-row"><span>Diskon Disetujui</span><span class="mono">- ${rp(discount)}</span></li>
        <li class="spec-row"><strong>Total Tagihan</strong><strong class="mono">${rp(total)}</strong></li>
        <li class="spec-row"><span>Ketentuan DP (${dpPct}%)</span><span class="mono">${rp(dpAmt)}</span></li>
        ${kind !== 'quotation' ? `<li class="spec-row"><span>Total Terverifikasi</span><span class="mono">${rp(paid)}</span></li><li class="spec-row"><strong>Sisa Pembayaran</strong><strong class="mono">${rp(remaining)}</strong></li>` : ''}
      </ul>
    </div>
    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px;" class="no-print">
      <button type="button" class="btn btn-primary" id="print-doc-btn">Cetak / Simpan PDF</button>
    </div>
  `;
  openModal(`${docTitle} (${docNo})`, html);
}

export function openPackingListPreview(orderNumber) {
  const ro = state.rentalOrders.find((r) => r.orderNumber === orderNumber || r.number === orderNumber);
  if (!ro) return;
  const schedules = (state.eventSchedules || []).filter((s) => s.orderNumber === ro.orderNumber);
  const leadStaff = schedules.find((s) => s.leadStaffName)?.leadStaffName || '-';
  const fleetVehicle = schedules.find((s) => s.fleetVehicle)?.fleetVehicle || '-';
  const schedSummary = schedules.length
    ? schedules.map((s) => `${s.scheduleType}: ${String(s.scheduledAt || '').slice(0, 16)}`).join(' · ')
    : 'Belum dijadwalkan';
  const items = Array.isArray(ro.items) ? ro.items : [];
  const html = `
    <div class="doc-paper">
      <div class="doc-paper-header">
        <div style="display:flex;gap:12px;align-items:flex-start;">
          <img src="${esc(assetPath('assets/images/logo/dhanis-production-logo.png'))}" alt="Logo Dhanis Production" width="84" height="28" style="background:#111210;padding:4px 8px;border-radius:4px;">
          <div>
            <strong class="mono" style="font-size:1rem;">DHANIS PRODUCTION</strong><br>
            <span style="font-size:0.8rem;">${esc(COMPANY_INFO.address)}</span><br>
            <span style="font-size:0.8rem;">${esc(COMPANY_INFO.phone)}</span>
          </div>
        </div>
        <div style="text-align:right;">
          <strong style="font-size:0.96rem;">SURAT JALAN / PACKING LIST</strong><br>
          <span class="mono" style="font-weight:700;">${esc(ro.orderNumber)}</span><br>
          <span class="badge badge-neutral" style="margin-top:4px;">DOKUMEN GUDANG (TANPA HARGA)</span>
        </div>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;font-size:0.84rem;margin-bottom:12px;padding:10px 12px;border:1px solid #CBD5E1;border-radius:6px;">
        <div><strong>Booking:</strong> <span class="mono">${esc(ro.bookingId || '-')}</span><br><strong>Klien:</strong> ${esc(ro.customerName || '-')} (${esc(ro.whatsapp || '-')})</div>
        <div><strong>Acara:</strong> ${esc(ro.eventName || ro.eventType || '-')}<br><strong>Tanggal:</strong> ${esc(ro.startDate || '-')}${ro.endDate && ro.endDate !== ro.startDate ? ` s/d ${esc(ro.endDate)}` : ''}</div>
        <div><strong>Venue:</strong> ${esc(ro.venue || '-')} (${esc(ro.venueType || 'Outdoor')})<br><strong>PIC Kru:</strong> ${esc(leadStaff)} · <strong>Armada:</strong> ${esc(fleetVehicle)}</div>
      </div>
      <p style="font-size:0.82rem;margin:0 0 12px;"><strong>Jadwal Lapangan:</strong> ${esc(schedSummary)}</p>
      <table class="data-table" style="margin-bottom:16px;border:1px solid #CBD5E1;">
        <thead><tr><th>No</th><th>SKU</th><th>Nama Peralatan</th><th>Qty</th><th>Cek Muat</th><th>Cek Kembali</th></tr></thead>
        <tbody>
          ${items
            .map(
              (it, idx) => `<tr>
                <td class="mono">${idx + 1}</td>
                <td class="mono">${esc(it.sku || '-')}</td>
                <td>${esc(it.name || it.equipmentId)}</td>
                <td class="mono">${Number(it.qty || 1)} unit</td>
                <td class="mono" style="text-align:center;">[ ${ro.prepChecked?.[it.equipmentId] || ro.prepChecked?.[it.dbEquipmentId] ? 'X' : ' '} ]</td>
                <td class="mono" style="text-align:center;">[ ${it.returnedQty > 0 ? 'X' : ' '} ]</td>
              </tr>`
            )
            .join('')}
        </tbody>
      </table>
      <div class="packing-sign-grid">
        <div class="packing-sign-box"><strong>Koordinator Gudang</strong><div class="packing-sign-line"></div><span>Nama &amp; Tanggal</span></div>
        <div class="packing-sign-box"><strong>Driver / PIC Lapangan</strong><div class="packing-sign-line"></div><span>${esc(leadStaff !== '-' ? leadStaff : 'Nama & Tanggal')}</span></div>
        <div class="packing-sign-box"><strong>Penerima di Venue</strong><div class="packing-sign-line"></div><span>Nama &amp; No. HP</span></div>
      </div>
    </div>
    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px;" class="no-print">
      <button type="button" class="btn btn-primary" id="print-doc-btn">Cetak / Simpan PDF</button>
    </div>
  `;
  openModal(`Surat Jalan & Packing List (${ro.orderNumber})`, html);
}

export function openCreateQuotationModal(bookingCode, options = {}) {
  const bk = state.bookings.find((b) => b.id === bookingCode);
  if (!bk) return;
  const isRevision = Boolean(options.isRevision);
  const prevQt = state.quotations.find((q) => q.bookingId === bookingCode && ['Sent', 'Draft'].includes(q.status))
    || state.quotations.find((q) => q.bookingId === bookingCode);
  const prevFee = Array.isArray(prevQt?.additionalFees) && prevQt.additionalFees[0] ? prevQt.additionalFees[0] : null;
  const sub = calcItemsSubtotal(bk.items);
  const validDefault = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
  openModal(
    `${isRevision ? 'Revisi Quotation' : 'Buat & Kirim Quotation'} (${bk.id})`,
    `<form id="create-quotation-form" data-bk-code="${esc(bk.id)}" novalidate>
      <div class="alert ${isRevision ? 'alert-warning' : 'alert-info'}" style="margin-bottom:12px;">
        <strong>${esc(bk.eventName || bk.eventType)}</strong> (${esc(bk.customerName)}) | Subtotal Item: <strong class="mono">${rp(sub)}</strong>
        ${isRevision && prevQt ? `<div style="margin-top:4px;font-size:0.84rem;">Revisi baru (v${Number(prevQt.version || 1) + 1}) akan menggantikan penawaran ${esc(prevQt.number)} menjadi berstatus <strong>Superseded</strong>.</div>` : ''}
      </div>
      <div class="grid-2">
        <div class="form-group">
          <label for="qt-fee-label" class="form-label">Keterangan Biaya Tambahan</label>
          <input id="qt-fee-label" class="form-control" value="${esc(prevFee?.label || 'Transportasi & Instalasi Area DIY')}">
        </div>
        <div class="form-group">
          <label for="qt-fee-amount" class="form-label">Nominal Biaya Tambahan (Rp)</label>
          <input id="qt-fee-amount" type="number" min="0" class="form-control mono" value="${esc(prevFee?.amount ?? 250000)}">
        </div>
      </div>
      <div class="grid-2">
        <div class="form-group">
          <label for="qt-discount" class="form-label">Diskon Disetujui (Rp)</label>
          <input id="qt-discount" type="number" min="0" class="form-control mono" value="${esc(prevQt?.discount ?? 0)}">
        </div>
        <div class="form-group">
          <label for="qt-discount-reason" class="form-label">Alasan Diskon (Wajib bila > 0)</label>
          <input id="qt-discount-reason" class="form-control" value="${esc(prevQt?.discountReason || '')}" placeholder="Contoh: Paket bundling event kampus">
        </div>
      </div>
      <div class="grid-2">
        <div class="form-group">
          <label for="qt-dp" class="form-label">Ketentuan DP (%)</label>
          <input id="qt-dp" type="number" min="30" max="100" class="form-control mono" value="${esc(prevQt?.dpPercent ?? 40)}">
        </div>
        <div class="form-group">
          <label for="qt-valid-until" class="form-label">Berlaku Hingga</label>
          <input id="qt-valid-until" type="date" min="${todayISO()}" class="form-control" value="${esc(validDefault)}">
        </div>
      </div>
      <div class="form-group">
        <label for="qt-terms" class="form-label">Syarat &amp; Ketentuan</label>
        <textarea id="qt-terms" class="form-control">${esc(prevQt?.terms || 'Harga mencakup instalasi, pengujian audio/visual, operator standby, dan pembongkaran pasca acara. DP diperlukan untuk penguncian jadwal.')}</textarea>
      </div>
      <div id="qt-form-error" class="form-error" hidden></div>
      <button type="submit" class="btn btn-primary" style="width:100%;margin-top:8px;">${isRevision ? 'Simpan Revisi Quotation' : 'Simpan ke MariaDB & Kirim Quotation'}</button>
    </form>`
  );
}

export function openUploadProofModal(invoiceNumber) {
  const inv = state.invoices.find((i) => i.number === invoiceNumber);
  if (!inv) return;
  const m = getInvoiceMetrics(inv);
  openModal(
    `Unggah Bukti Pembayaran (${inv.number})`,
    `<form id="upload-proof-form" data-inv-no="${esc(inv.number)}" novalidate>
      <div class="alert alert-info" style="margin-bottom:12px;">
        Sisa tagihan: <strong class="mono">${rp(m.remaining)}</strong> (DP minimal: <span class="mono">${rp(m.dpRequired)}</span>). Format file yang diterima: JPG, PNG, WebP, atau PDF maks 5 MB.
      </div>
      <div class="grid-2">
        <div class="form-group">
          <label for="up-stage" class="form-label">Tahap Pembayaran</label>
          <select id="up-stage" class="form-control">
            <option value="DP">DP (30% - 50%)</option>
            <option value="Pelunasan">Pelunasan H-0</option>
            <option value="Full">Lunas Sekaligus</option>
          </select>
        </div>
        <div class="form-group">
          <label for="up-amount" class="form-label">Nominal Transfer (Rp) *</label>
          <input id="up-amount" type="number" min="1" max="${Math.round(m.remaining)}" class="form-control mono" value="${Math.min(Math.round(m.dpRequired || m.remaining), Math.round(m.remaining))}" required>
        </div>
      </div>
      <div class="grid-2">
        <div class="form-group">
          <label for="up-method" class="form-label">Metode Pembayaran</label>
          <select id="up-method" class="form-control">
            <option>Transfer Bank BCA</option>
            <option>Transfer Bank Mandiri</option>
            <option>QRIS Resmi</option>
          </select>
        </div>
        <div class="form-group">
          <label for="up-ref" class="form-label">Nomor Referensi Transfer *</label>
          <input id="up-ref" class="form-control mono" placeholder="Contoh: TRF-20261203-0192" required>
        </div>
      </div>
      <div class="form-group">
        <label for="up-file" class="form-label">File Bukti Transfer (JPG / PNG / WebP / PDF, maks 5 MB) *</label>
        <input id="up-file" type="file" accept=".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf" class="form-control" required>
      </div>
      <div id="up-proof-error" class="form-error" hidden></div>
      <button type="submit" class="btn btn-primary" style="width:100%;margin-top:8px;">Kirim Bukti Pembayaran ke Admin</button>
    </form>`
  );
}

export function openLegalModal(kind) {
  const doc = LEGAL_DOCS[kind];
  if (!doc) return;
  const sectionsHtml = doc.sections
    .map(
      (sec) => `
      <div>
        <h3>${esc(sec.heading)}</h3>
        <ul>
          ${sec.items.map((item) => `<li>${esc(item)}</li>`).join('')}
        </ul>
      </div>`
    )
    .join('');

  openModal(
    doc.title,
    `<div class="legal-prose">
      <div class="badge badge-neutral" style="width:fit-content;">${esc(doc.updated)}</div>
      ${sectionsHtml}
      <div style="display:flex;flex-wrap:wrap;gap:8px;padding-top:10px;border-top:1px solid var(--color-border);">
        <a class="btn btn-primary" href="${esc(COMPANY_INFO.whatsappUrl)}" target="_blank" rel="noopener noreferrer">Tanya Admin via WhatsApp</a>
        <a class="btn btn-secondary" href="mailto:${esc(COMPANY_INFO.email)}">Kirim Email Resmi</a>
      </div>
    </div>`
  );
}

export function renderWorkspaceNotice() {
  if (state.workspaceLoading) {
    return `<div class="workspace-banner">${renderBrandLoader('Memuat data operasional terbaru dari database MariaDB...', 'panel')}</div>`;
  }
  if (state.workspaceError) {
    return `<div class="alert alert-error workspace-banner" role="alert"><span>${esc(state.workspaceError)}</span><button type="button" id="retry-workspace-btn" class="btn btn-secondary">Muat Ulang Data</button></div>`;
  }
  return '';
}
