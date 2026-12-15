import { calculateAvailability } from '../../js/ai-agent.js';
import { esc, formatSafeMarkdown, rp, statusBadge, assetPath, todayISO } from '../../js/core/utils.js';
import { state, calcItemsSubtotal, getInvoiceMetrics } from '../../js/core/state.js';
import { renderWorkspaceNotice, renderBrandLoader } from '../../js/core/ui.js';

function normalizeWaNumber(raw) {
  const digits = String(raw || '').replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return '62' + digits.slice(1);
  if (digits.startsWith('8')) return '62' + digits;
  return digits;
}

export function buildAdminWaUrl(kind, data) {
  const phone = normalizeWaNumber(data?.whatsapp || '');
  if (!phone) return '';
  let text = '';
  if (kind === 'booking') {
    text = `Halo ${data.customerName || 'Kak'}, kami dari Tim Dhanis Production terkait permintaan sewa ${data.id || ''} (${data.eventName || data.eventType || 'acara'}) tanggal ${data.startDate || ''}. Apakah ada detail tambahan yang ingin disesuaikan?`;
  } else if (kind === 'quotation') {
    text = `Halo ${data.customerName || 'Kak'}, kami telah menerbitkan penawaran resmi ${data.number || ''} (v${data.version || 1}) untuk booking ${data.bookingId || ''} senilai ${rp(data.grandTotal || 0)}, berlaku hingga ${data.validUntil || '-'}. Mohon konfirmasi jika sudah sesuai agar jadwal dapat kami kunci.`;
  } else if (kind === 'invoice') {
    text = `Halo ${data.customerName || 'Kak'}, mengingatkan tagihan resmi ${data.number || ''} (Order ${data.orderNumber || ''}) dengan sisa pembayaran ${rp(data.remaining ?? data.remainingAmount ?? 0)}, jatuh tempo ${data.dueDate || '-'}. Terima kasih atas kerja samanya.`;
  }
  return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
}

function getMonthGrid(ym) {
  const match = /^(\d{4})-(\d{2})$/.exec(String(ym || ''));
  const now = new Date();
  const year = match ? Number(match[1]) : now.getFullYear();
  const month = match ? Number(match[2]) : now.getMonth() + 1;
  const firstDay = new Date(year, month - 1, 1);
  const daysInMonth = new Date(year, month, 0).getDate();
  const mondayOffset = (firstDay.getDay() + 6) % 7;
  const pad = (n) => String(n).padStart(2, '0');
  const monthLabel = firstDay.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
  const cells = [];
  for (let i = 0; i < mondayOffset; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) {
    const iso = `${year}-${pad(month)}-${pad(d)}`;
    const dow = new Date(year, month - 1, d).getDay();
    cells.push({ day: d, iso, isWeekend: dow === 0 || dow === 6 });
  }
  return { year, month, monthLabel, cells };
}

function renderMonthlyCalendarHtml() {
  const grid = getMonthGrid(state.calendarMonth);
  const today = todayISO();
  const selected = state.calendarSelectedDate || today;
  const pool = Array.isArray(state.calendarBookings) && state.calendarBookings.length > 0 ? state.calendarBookings : state.bookings.map((b) => ({
    bookingCode: b.id,
    eventName: b.eventName || b.eventType,
    customerName: b.customerName,
    venue: b.venue,
    startDate: b.startDate,
    endDate: b.endDate || b.startDate,
    status: b.status,
    items: b.items || []
  }));
  const dayEvents = (iso) => pool.filter((b) => b.startDate <= iso && (b.endDate || b.startDate) >= iso);
  const selectedEvents = dayEvents(selected);

  const flagshipKeywords = [
    { label: 'Line Array', match: (e) => /line\s*array/i.test(e.name || e.id) },
    { label: 'Genset', match: (e) => /genset/i.test(e.name || e.id) },
    { label: 'LED Videotron', match: (e) => /led|videotron/i.test(e.name || e.id) },
    { label: 'Rigging', match: (e) => /rigging|panggung/i.test(e.name || e.id) }
  ];
  const stockSummary = flagshipKeywords.map((fk) => {
    const matchedEq = state.equipment.filter(fk.match);
    const total = matchedEq.reduce((s, e) => s + Math.max(0, Number(e.totalUnits || 0) - Number(e.maintenanceUnits || 0) - Number(e.damagedUnits || 0) - Number(e.bufferUnits || 0)), 0);
    const eqIds = new Set(matchedEq.flatMap((e) => [e.id, e.slug, e.dbId].filter(Boolean)));
    const booked = selectedEvents.reduce((s, ev) => {
      return s + (ev.items || []).filter((it) => eqIds.has(it.equipmentId)).reduce((qs, it) => qs + Number(it.qty || 1), 0);
    }, 0);
    const avail = Math.max(0, total - booked);
    return { label: fk.label, total, booked, avail, hasConflict: matchedEq.length > 0 && booked >= total && booked > 0 };
  });

  return `
    <div class="card">
      <div class="admin-calendar-header">
        <button type="button" class="btn btn-secondary" data-cal-step="-1" aria-label="Bulan sebelumnya">&laquo; Prev</button>
        <h2 style="margin:0;text-transform:capitalize;">${esc(grid.monthLabel)}</h2>
        <button type="button" class="btn btn-secondary" data-cal-step="1" aria-label="Bulan berikutnya">Next &raquo;</button>
      </div>
      <div class="admin-calendar-grid" role="grid" aria-label="Kalender jadwal event bulanan">
        ${['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].map((w, idx) => `<div class="admin-cal-weekday${idx >= 5 ? ' is-weekend' : ''}">${w}</div>`).join('')}
        ${grid.cells
          .map((c) => {
            if (!c) return '<div class="admin-cal-cell is-empty" aria-hidden="true"></div>';
            const evs = dayEvents(c.iso);
            const classes = [
              'admin-cal-cell',
              c.isWeekend ? 'is-weekend' : '',
              c.iso === today ? 'is-today' : '',
              c.iso === selected ? 'is-selected' : '',
              evs.length > 0 ? 'has-events' : ''
            ].filter(Boolean).join(' ');
            return `
              <button type="button" class="${classes}" data-cal-day="${esc(c.iso)}" aria-pressed="${c.iso === selected}">
                <span class="admin-cal-day-num mono">${c.day}</span>
                ${evs.length > 0 ? `<span class="badge ${evs.length >= 2 ? 'badge-warning' : 'badge-info'} admin-cal-badge">${evs.length} event</span>` : ''}
              </button>`;
          })
          .join('')}
      </div>
      <div class="admin-cal-day-detail">
        <div>
          <h3 style="margin:0 0 8px;">Agenda Tanggal <span class="mono">${esc(selected)}</span> (${selectedEvents.length} event)</h3>
          ${
            selectedEvents.length === 0
              ? '<p style="margin:0;color:var(--color-text-secondary);font-size:0.88rem;">Tidak ada event terjadwal pada tanggal ini.</p>'
              : `<ul class="spec-list">${selectedEvents.map((ev) => `<li class="spec-row"><span><strong class="mono">${esc(ev.bookingCode)}</strong> ${esc(ev.eventName)}<br><span style="font-size:0.8rem;color:var(--color-text-secondary);">${esc(ev.customerName)} · ${esc(ev.venue)}</span></span><span>${statusBadge(ev.status)}</span></li>`).join('')}</ul>`
          }
        </div>
        <div>
          <h3 style="margin:0 0 8px;">Ketersediaan Unit Utama (${esc(selected)})</h3>
          <div class="grid-2" style="gap:8px;">
            ${stockSummary
              .map(
                (st) => `
              <div style="padding:10px;border:1px solid var(--color-border);border-radius:6px;background:var(--color-surface);">
                <div style="font-weight:700;font-size:0.86rem;">${esc(st.label)}</div>
                <div class="mono" style="font-size:0.8rem;margin-top:4px;">Terpakai: ${st.booked} / ${st.total} siap</div>
                <span class="badge ${st.hasConflict ? 'badge-error' : st.avail > 0 ? 'badge-success' : 'badge-neutral'}" style="margin-top:6px;">${st.hasConflict ? 'Bentrok / Penuh' : `${st.avail} tersedia`}</span>
              </div>`
              )
              .join('')}
          </div>
        </div>
      </div>
    </div>
  `;
}

export function renderAdminDashboard() {
  const submitted = state.bookings.filter((b) => b.status === 'Submitted').length;
  const approved = state.bookings.filter((b) => b.status === 'Approved').length;
  const unpaidInvs = state.invoices.filter((i) => getInvoiceMetrics(i).remaining > 0.01).length;
  const mntCount = state.maintenanceRecords.filter((m) => m.status !== 'Resolved').length;

  return `
    ${renderWorkspaceNotice()}
    <div class="page-header">
      <div>
        <h1>Dashboard Administrator</h1>
        <p class="page-desc">Antrean permintaan masuk, penawaran harga, penagihan, dan ketersediaan alat.</p>
      </div>
      <div class="page-actions">
        <button type="button" class="btn btn-secondary" data-nav="admin-ai">Buka AI Workspace</button>
        <button type="button" class="btn btn-primary" data-nav="admin-bookings">Proses Permintaan Masuk</button>
      </div>
    </div>

    <div class="grid-metrics">
      <div class="card">
        <div class="spec-key">Permintaan Baru (Submitted)</div>
        <div style="font-size:1.75rem;font-weight:800;font-variant-numeric:tabular-nums;margin:6px 0;">${submitted}</div>
        <button type="button" class="btn btn-ghost" style="padding:8px 12px;" data-nav="admin-bookings">Tinjau antrean</button>
      </div>
      <div class="card">
        <div class="spec-key">Penawaran Disetujui (Siap Konfirmasi)</div>
        <div style="font-size:1.75rem;font-weight:800;font-variant-numeric:tabular-nums;margin:6px 0;">${approved}</div>
        <button type="button" class="btn btn-ghost" style="padding:8px 12px;" data-nav="admin-bookings">Konfirmasi &amp; kunci stok</button>
      </div>
      <div class="card">
        <div class="spec-key">Invoice Menunggu Pelunasan / DP</div>
        <div style="font-size:1.75rem;font-weight:800;font-variant-numeric:tabular-nums;margin:6px 0;">${unpaidInvs}</div>
        <button type="button" class="btn btn-ghost" style="padding:8px 12px;" data-nav="admin-payments">Kelola pembayaran</button>
      </div>
      <div class="card">
        <div class="spec-key">Unit Dalam Perawatan</div>
        <div style="font-size:1.75rem;font-weight:800;font-variant-numeric:tabular-nums;margin:6px 0;">${mntCount}</div>
        <button type="button" class="btn btn-ghost" style="padding:8px 12px;" data-nav="admin-inventory">Lihat inventaris</button>
      </div>
    </div>

    <h2>Permintaan &amp; Pesanan Terbaru</h2>
    <div class="table-wrap">
      <table class="data-table responsive-cards">
        <thead><tr><th>Kode</th><th>Pelanggan &amp; Acara</th><th>Jadwal</th><th>Item</th><th>Status</th><th>Aksi Cepat</th></tr></thead>
        <tbody>
          ${
            state.bookings.length === 0
              ? '<tr><td colspan="6" style="text-align:center;color:var(--color-text-secondary);">Belum ada data permintaan di database.</td></tr>'
              : state.bookings
                  .slice(0, 10)
                  .map(
                    (b) => `<tr>
                    <td data-label="Kode" class="mono">${esc(b.id)}</td>
                    <td data-label="Acara"><strong>${esc(b.eventName || b.eventType)}</strong><br><span style="color:var(--color-text-secondary);font-size:0.82rem;">${esc(b.customerName)}</span></td>
                    <td data-label="Jadwal" class="mono">${esc(b.startDate)}${b.endDate && b.endDate !== b.startDate ? ` s/d ${esc(b.endDate)}` : ''}</td>
                    <td data-label="Item" class="mono">${(b.items || []).length} item</td>
                    <td data-label="Status">${statusBadge(b.status)}</td>
                    <td data-label="Aksi"><button type="button" class="btn btn-secondary" data-nav="admin-bookings">Kelola</button></td>
                  </tr>`
                  )
                  .join('')
          }
        </tbody>
      </table>
    </div>
  `;
}

export function renderAdminBookings() {
  const list =
    state.bookingFilter === 'all'
      ? state.bookings
      : state.bookings.filter((b) => b.status === state.bookingFilter);
  const pg = state.workspaceMeta?.pagination || {
    page: state.workspacePage || 1,
    limit: state.workspaceLimit || 25,
    bookingsTotal: state.bookings.length,
    bookingsPages: 1
  };

  return `
    <div class="page-header">
      <div>
        <h1>Manajemen Permintaan &amp; Booking</h1>
        <p class="page-desc">Alur proses sewa: Masuk -> Penawaran Dikirim -> Disetujui Klien -> Jadwal Terkunci -> Berjalan -> Selesai.</p>
      </div>
      <div class="page-actions" style="display:flex;gap:8px;flex-wrap:wrap;">
        <button type="button" class="btn btn-primary" id="open-manual-booking-btn">+ Booking Manual (WA)</button>
        <button type="button" class="btn btn-secondary" id="toggle-booking-view">${state.bookingViewMode === 'list' ? 'Tampilan Kalender' : 'Tampilan Daftar'}</button>
      </div>
    </div>

    <form id="admin-booking-search-form" class="admin-toolbar" novalidate>
      <div class="form-group" style="margin:0;flex:2;min-width:200px;">
        <label for="admin-bk-search" class="sr-only">Cari booking, klien, atau venue</label>
        <input id="admin-bk-search" type="search" class="form-control" placeholder="Cari kode BK, nama klien, acara, venue..." value="${esc(state.workspaceQuery || '')}">
      </div>
      <div class="form-group" style="margin:0;min-width:140px;">
        <label for="admin-bk-from" class="sr-only">Dari tanggal</label>
        <input id="admin-bk-from" type="date" class="form-control" value="${esc(state.workspaceDateFrom || '')}" title="Dari tanggal acara">
      </div>
      <div class="form-group" style="margin:0;min-width:140px;">
        <label for="admin-bk-to" class="sr-only">Sampai tanggal</label>
        <input id="admin-bk-to" type="date" class="form-control" value="${esc(state.workspaceDateTo || '')}" title="Sampai tanggal acara">
      </div>
      <button type="submit" class="btn btn-primary">Filter</button>
      ${state.workspaceQuery || state.workspaceDateFrom || state.workspaceDateTo ? '<button type="button" id="admin-bk-reset-btn" class="btn btn-secondary">Reset</button>' : ''}
    </form>

    <div class="tabs-bar" role="group" aria-label="Filter status booking">
      ${['all', 'Submitted', 'Reviewing', 'Quotation Sent', 'Approved', 'Confirmed', 'In Progress', 'Completed', 'Rejected', 'Cancelled']
        .map(
          (st) => `<button type="button" class="tab-btn" aria-pressed="${state.bookingFilter === st}" data-bk-filter="${st}">${st === 'all' ? 'Semua' : st}</button>`
        )
        .join('')}
    </div>

    ${
      state.bookingViewMode === 'calendar'
        ? renderMonthlyCalendarHtml()
        : `<div style="display:grid;gap:16px;">
            ${
              list.length === 0
                ? `<div class="state-box"><p>Tidak ada permintaan pada status atau filter ini.</p></div>`
                : list
                    .map((b) => {
                      const activeQt = state.quotations.find((q) => q.bookingId === b.id && q.status !== 'Superseded')
                        || state.quotations.find((q) => q.bookingId === b.id);
                      const hasRo = state.rentalOrders.find((r) => r.bookingId === b.id);
                      const hasInv = state.invoices.find((i) => i.bookingId === b.id);
                      const items = b.items || [];
                      const isLocked = ['Confirmed', 'In Progress', 'Completed', 'Cancelled', 'Rejected'].includes(b.status);
                      const isFinal = ['Completed', 'Cancelled', 'Rejected'].includes(b.status);
                      const waUrl = buildAdminWaUrl('booking', b);
                      return `
                  <article class="card">
                    <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:10px;">
                      <div>
                        <span class="mono" style="font-weight:700;">${esc(b.id)}</span> | <span style="font-size:0.82rem;color:var(--color-text-secondary);">Sumber: ${esc(b.source)}</span>
                        ${b.assignedStaffName ? ` | <span class="badge badge-neutral">PIC: ${esc(b.assignedStaffName)}</span>` : ''}
                        <h2 style="margin:4px 0;font-size:1.15rem;">${esc(b.eventName || b.eventType)}</h2>
                        <div style="font-size:0.85rem;color:var(--color-text-secondary);">${esc(b.customerName)} (${esc(b.whatsapp)}) | <span class="mono">${esc(b.startDate)}${b.endDate && b.endDate !== b.startDate ? ` s/d ${esc(b.endDate)}` : ''}</span> | ${esc(b.venue)}</div>
                      </div>
                      <div>${statusBadge(b.status)}</div>
                    </div>
                    ${b.rejectionReason ? `<div class="alert alert-error" style="margin:0 0 10px;"><strong>Alasan ${esc(b.status)}:</strong> ${esc(b.rejectionReason)}</div>` : ''}
                    <p style="font-size:0.875rem;">Item (${items.length}): ${
                      items.length > 0
                        ? items
                            .map((it) => {
                              const eq = state.equipment.find((e) => e.id === it.equipmentId || e.sku === it.sku);
                              return `${esc(it.sku || eq?.sku || it.equipmentId)} x${it.qty}${it.duration > 1 ? ` (${it.duration} hr)` : ''}`;
                            })
                            .join(', ')
                        : 'Belum ada item'
                    } | Estimasi Item: <strong class="mono">${rp(calcItemsSubtotal(items))}</strong></p>
                    <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:12px;">
                      ${!activeQt && ['Submitted', 'Reviewing', 'Under Review'].includes(b.status) ? `<button type="button" class="btn btn-primary" data-create-qt="${esc(b.id)}">Buat &amp; Kirim Quotation</button>` : ''}
                      ${activeQt ? `<button type="button" class="btn btn-secondary" data-preview-doc="quotation:${esc(activeQt.number)}">Preview ${esc(activeQt.number)} (v${activeQt.version || 1})</button>` : ''}
                      ${activeQt && !isLocked && ['Sent', 'Draft'].includes(activeQt.status) ? `<button type="button" class="btn btn-secondary" data-revise-qt="${esc(b.id)}">Revisi Quotation</button>` : ''}
                      ${activeQt && activeQt.status === 'Sent' && b.status === 'Quotation Sent' ? `<button type="button" class="btn btn-secondary" data-approve-qt="${esc(activeQt.number)}">Tandai Disetujui Klien</button>` : ''}
                      ${b.status === 'Approved' && !hasRo ? `<button type="button" class="btn btn-primary" data-confirm-ro="${esc(b.id)}">Konfirmasi Pesanan &amp; Kunci Stok</button>` : ''}
                      ${hasRo && !hasInv ? `<button type="button" class="btn btn-primary" data-issue-inv="${esc(hasRo.orderNumber)}">Terbitkan Invoice</button>` : ''}
                      ${hasInv ? `<button type="button" class="btn btn-secondary" data-preview-doc="invoice:${esc(hasInv.number)}">Lihat ${esc(hasInv.number)}</button>` : ''}
                      ${hasRo ? `<button type="button" class="btn btn-secondary" data-schedule-order="${esc(hasRo.orderNumber)}">Atur Kru &amp; Jadwal</button>` : ''}
                      ${hasRo ? `<button type="button" class="btn btn-secondary" data-packing-list="${esc(hasRo.orderNumber)}">Surat Jalan</button>` : ''}
                      ${!isLocked ? `<button type="button" class="btn btn-secondary" data-edit-booking="${esc(b.id)}">Ubah</button>` : ''}
                      ${waUrl ? `<a class="btn btn-secondary" href="${esc(waUrl)}" target="_blank" rel="noopener noreferrer">Chat WA</a>` : ''}
                      ${!isFinal ? `<button type="button" class="btn btn-danger" data-cancel-booking="${esc(b.id)}">Tolak / Batal</button>` : ''}
                      <button type="button" class="btn btn-ghost" data-open-ai-bk="${esc(b.id)}">AI</button>
                    </div>
                  </article>`;
                    })
                    .join('')
            }
          </div>
          <div class="admin-pagination">
            <span class="mono" style="font-size:0.82rem;color:var(--color-text-secondary);">Total ${pg.bookingsTotal} booking · Halaman ${pg.page} dari ${pg.bookingsPages}</span>
            <div style="display:flex;gap:8px;">
              <button type="button" class="btn btn-secondary" data-bk-page="${Math.max(1, pg.page - 1)}" ${pg.page <= 1 ? 'disabled' : ''}>&laquo; Sebelumnya</button>
              <button type="button" class="btn btn-secondary" data-bk-page="${Math.min(pg.bookingsPages, pg.page + 1)}" ${pg.page >= pg.bookingsPages ? 'disabled' : ''}>Berikutnya &raquo;</button>
            </div>
          </div>`
    }
  `;
}

export function renderAdminCatalog() {
  return `
    <div class="page-header">
      <div>
        <h1>Manajemen Katalog Produk</h1>
        <p class="page-desc">Atur status tayang, tarif sewa harian, dan kapasitas stok alat untuk katalog pelanggan serta rekomendasi Dhanis AI.</p>
      </div>
      <div class="page-actions">
        <button type="button" class="btn btn-primary" id="open-add-equip-btn">+ Tambah Peralatan</button>
      </div>
    </div>
    <div class="table-wrap">
      <table class="data-table responsive-cards">
        <thead><tr><th>Foto &amp; SKU</th><th>Nama Peralatan</th><th>Kategori</th><th>Harga Indikatif</th><th>Stok Total</th><th>Status</th><th>Aksi</th></tr></thead>
        <tbody>
          ${state.equipment
            .map((e) => {
              const thumb = e.gallery?.[0]?.src || e.image || 'assets/images/portfolio/portfolio-01.jpg';
              return `<tr>
              <td data-label="SKU"><div style="display:flex;align-items:center;gap:8px;"><img src="${esc(assetPath(thumb))}" alt="${esc(e.name)}" class="admin-thumb" width="48" height="36" loading="lazy"><span class="mono">${esc(e.sku)}</span></div></td>
              <td data-label="Nama"><strong>${esc(e.name)}</strong><br><span style="font-size:0.8rem;color:var(--color-text-secondary);">${esc(e.brand)}${e.showPrice === false ? ' · Harga tersembunyi' : ''}</span></td>
              <td data-label="Kategori">${esc(e.categoryLabel)}</td>
              <td data-label="Harga" class="mono">${rp(e.unitPrice)}</td>
              <td data-label="Stok" class="mono">${e.totalUnits} unit</td>
              <td data-label="Status">${statusBadge(e.publishStatus)}</td>
              <td data-label="Aksi" style="display:flex;gap:6px;flex-wrap:wrap;">
                <button type="button" class="btn btn-primary" data-edit-equipment="${esc(e.id)}">Edit &amp; Foto</button>
                <button type="button" class="btn btn-secondary" data-toggle-pub="${esc(e.id)}">${e.publishStatus === 'Published' ? 'Draft' : 'Publish'}</button>
                <button type="button" class="btn btn-danger" data-archive-equipment="${esc(e.id)}">Arsipkan</button>
              </td>
            </tr>`;
            })
            .join('')}
        </tbody>
      </table>
    </div>
  `;
}

export function renderAdminInventory() {
  const avail = calculateAvailability(
    state.equipment,
    state.bookings,
    state.rentalOrders,
    state.availCheckEquipId,
    state.availCheckDate,
    state.availCheckDate
  );

  return `
    <div class="page-header">
      <div>
        <h1>Inventaris &amp; Cek Ketersediaan Tanggal</h1>
        <p class="page-desc">Rumus stok siap pakai: Total Unit dikurangi Maintenance, Rusak, Cadangan, dan Unit Terjadwal pada tanggal acara.</p>
      </div>
    </div>

    <div class="card" style="margin-bottom:24px;">
      <h2>Cek Ketersediaan Unit per Tanggal</h2>
      <div class="grid-3" style="align-items:end;">
        <div class="form-group" style="margin-bottom:0;">
          <label for="avail-equip" class="form-label">Pilih Peralatan</label>
          <select id="avail-equip" class="form-control">
            ${state.equipment.map((e) => `<option value="${esc(e.id)}" ${state.availCheckEquipId === e.id ? 'selected' : ''}>[${esc(e.sku)}] ${esc(e.name)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group" style="margin-bottom:0;">
          <label for="avail-date" class="form-label">Tanggal Acara</label>
          <input id="avail-date" type="date" class="form-control" value="${esc(state.availCheckDate)}">
        </div>
        <div class="card" style="padding:12px;background:var(--color-surface-subtle);">
          ${
            avail
              ? `<div style="font-size:0.82rem;color:var(--color-text-secondary);">Ketersediaan pada <strong class="mono">${esc(state.availCheckDate)}</strong></div>
                 <div class="mono" style="font-size:1.3rem;font-weight:800;">${avail.available} unit siap sewa</div>
                 <div style="font-size:0.78rem;color:var(--color-text-secondary);">Total ${avail.totalUnits} | Terkunci ${avail.bookedQty} | Servis ${avail.maintenanceUnits} | Buffer ${avail.bufferUnits}</div>`
              : ''
          }
        </div>
      </div>
    </div>

    <div class="table-wrap" style="margin-bottom:24px;">
      <table class="data-table responsive-cards">
        <thead><tr><th>SKU</th><th>Peralatan</th><th>Total</th><th>Buffer</th><th>Maintenance</th><th>Rusak</th><th>Siap (${esc(state.availCheckDate)})</th></tr></thead>
        <tbody>
          ${state.equipment
            .map((e) => {
              const av = calculateAvailability(state.equipment, state.bookings, state.rentalOrders, e.id, state.availCheckDate, state.availCheckDate);
              return `<tr>
                <td data-label="SKU" class="mono">${esc(e.sku)}</td>
                <td data-label="Peralatan">${esc(e.name)}</td>
                <td data-label="Total" class="mono">${e.totalUnits}</td>
                <td data-label="Buffer" class="mono">${e.bufferUnits}</td>
                <td data-label="Maintenance" class="mono">${e.maintenanceUnits}</td>
                <td data-label="Rusak" class="mono">${e.damagedUnits}</td>
                <td data-label="Siap Sewa">${av && av.available > 0 ? `<span class="badge badge-success mono">${av.available} tersedia</span>` : `<span class="badge badge-error mono">0 penuh</span>`}</td>
              </tr>`;
            })
            .join('')}
        </tbody>
      </table>
    </div>

    <h2>Catatan Perawatan &amp; Kerusakan (Maintenance Records)</h2>
    <div class="table-wrap">
      <table class="data-table responsive-cards">
        <thead><tr><th>SKU / Peralatan</th><th>Order</th><th>Qty</th><th>Kendala</th><th>Status</th><th>Tanggal</th><th>Aksi</th></tr></thead>
        <tbody>
          ${
            state.maintenanceRecords.length === 0
              ? '<tr><td colspan="7" style="text-align:center;color:var(--color-text-secondary);">Tidak ada catatan perawatan aktif.</td></tr>'
              : state.maintenanceRecords
                  .map((m) => `<tr>
                    <td data-label="Peralatan"><span class="mono">${esc(m.sku || '')}</span> ${esc(m.equipmentName || m.equipmentId)}</td>
                    <td data-label="Order" class="mono">${esc(m.orderNumber || '-')}</td>
                    <td data-label="Qty" class="mono">${m.qty}</td>
                    <td data-label="Kendala">${esc(m.issue)}</td>
                    <td data-label="Status">${statusBadge(m.status)}</td>
                    <td data-label="Tanggal" class="mono">${esc(String(m.startedAt || '').slice(0, 10))}</td>
                    <td data-label="Aksi">${m.status !== 'Resolved' ? `<button type="button" class="btn btn-primary" data-resolve-maint="${esc(m.id)}">Selesai Servis</button>` : `<span class="mono" style="font-size:0.78rem;">${esc(String(m.resolvedAt || '').slice(0, 10))}</span>`}</td>
                  </tr>`)
                  .join('')
          }
        </tbody>
      </table>
    </div>
  `;
}

export function renderAdminQuotations() {
  return `
    <div class="page-header">
      <div>
        <h1>Quotation &amp; Daftar Peralatan</h1>
        <p class="page-desc">Penawaran harga bermasa berlaku yang belum mengunci stok sampai disetujui klien dan dikonfirmasi menjadi pesanan resmi.</p>
      </div>
    </div>
    <div class="table-wrap">
      <table class="data-table responsive-cards">
        <thead><tr><th>No. Quotation</th><th>Booking</th><th>Berlaku Sampai</th><th>Total Penawaran</th><th>DP (%)</th><th>Status</th><th>Aksi</th></tr></thead>
        <tbody>
          ${
            state.quotations.length === 0
              ? '<tr><td colspan="7" style="text-align:center;color:var(--color-text-secondary);">Belum ada Quotation diterbitkan.</td></tr>'
              : state.quotations
                  .map((q) => {
                    const waUrl = buildAdminWaUrl('quotation', q);
                    return `<tr>
                    <td data-label="No. Quotation" class="mono">${esc(q.number)} <span class="badge badge-neutral">v${q.version || 1}</span></td>
                    <td data-label="Booking"><strong>${esc(q.bookingId)}</strong><br><span style="font-size:0.8rem;color:var(--color-text-secondary);">${esc(q.eventName || '')} (${esc(q.customerName || '-')})</span></td>
                    <td data-label="Berlaku" class="mono">${esc(q.validUntil)}</td>
                    <td data-label="Total" class="mono">${rp(q.grandTotal)}</td>
                    <td data-label="DP" class="mono">${q.dpPercent}%</td>
                    <td data-label="Status">${statusBadge(q.status)}</td>
                    <td data-label="Aksi" style="display:flex;gap:6px;flex-wrap:wrap;">
                      <button type="button" class="btn btn-secondary" data-preview-doc="quotation:${esc(q.number)}">Preview PDF</button>
                      ${waUrl ? `<a class="btn btn-secondary" href="${esc(waUrl)}" target="_blank" rel="noopener noreferrer">Kirim WA</a>` : ''}
                      ${q.status === 'Sent' ? `<button type="button" class="btn btn-secondary" data-revise-qt="${esc(q.bookingId)}">Revisi</button>` : ''}
                      ${q.status === 'Sent' ? `<button type="button" class="btn btn-primary" data-approve-qt="${esc(q.number)}">Setujui</button>` : ''}
                    </td>
                  </tr>`;
                  })
                  .join('')
          }
        </tbody>
      </table>
    </div>
  `;
}

export function renderAdminInvoices() {
  return `
    <div class="page-header">
      <div>
        <h1>Invoice / Nota Tagihan Resmi</h1>
        <p class="page-desc">Tagihan resmi yang diterbitkan untuk pesanan terkonfirmasi dan dipisahkan dari bukti pembayaran (Receipt).</p>
      </div>
    </div>
    <div class="table-wrap">
      <table class="data-table responsive-cards">
        <thead><tr><th>No. Invoice</th><th>Rental Order</th><th>Total Tagihan</th><th>Terverifikasi</th><th>Sisa</th><th>Status</th><th>Aksi</th></tr></thead>
        <tbody>
          ${
            state.invoices.length === 0
              ? '<tr><td colspan="7" style="text-align:center;color:var(--color-text-secondary);">Belum ada Invoice diterbitkan.</td></tr>'
              : state.invoices
                  .map((inv) => {
                    const m = getInvoiceMetrics(inv);
                    const waUrl = m.remaining > 0.01 ? buildAdminWaUrl('invoice', { ...inv, remaining: m.remaining }) : '';
                    return `<tr>
                      <td data-label="Invoice" class="mono">${esc(inv.number)}</td>
                      <td data-label="Order" class="mono">${esc(inv.orderNumber)}<br><span style="font-size:0.78rem;color:var(--color-text-secondary);">${esc(inv.customerName || '')}</span></td>
                      <td data-label="Total" class="mono">${rp(m.total)}</td>
                      <td data-label="Terverifikasi" class="mono">${rp(m.verifiedPaid)}</td>
                      <td data-label="Sisa" class="mono"><strong>${rp(m.remaining)}</strong></td>
                      <td data-label="Status">${statusBadge(m.paymentStatus)}</td>
                      <td data-label="Aksi" style="display:flex;gap:6px;flex-wrap:wrap;">
                        <button type="button" class="btn btn-secondary" data-preview-doc="invoice:${esc(inv.number)}">Preview PDF</button>
                        ${waUrl ? `<a class="btn btn-secondary" href="${esc(waUrl)}" target="_blank" rel="noopener noreferrer">Tagih WA</a>` : ''}
                        <button type="button" class="btn btn-primary" data-nav="admin-payments">Pembayaran</button>
                      </td>
                    </tr>`;
                  })
                  .join('')
          }
        </tbody>
      </table>
    </div>
  `;
}

export function renderAdminPayments() {
  const totalBilled = state.invoices.reduce((s, i) => s + getInvoiceMetrics(i).total, 0);
  const totalVerified = state.invoices.reduce((s, i) => s + getInvoiceMetrics(i).verifiedPaid, 0);
  const totalRemaining = Math.max(0, totalBilled - totalVerified);
  const canRecord = state.role === 'admin' || state.role === 'owner';

  return `
    <div class="page-header">
      <div>
        <h1>Manajemen Pembayaran (DP &amp; Pelunasan)</h1>
        <p class="page-desc">Verifikasi bukti transfer pelanggan dan pencatatan DP 30% sampai 50% hingga pelunasan H-0 setelah check sound.</p>
      </div>
      ${canRecord ? `<div class="page-actions"><button type="button" class="btn btn-primary" id="open-add-payment-btn">+ Catat Pembayaran</button></div>` : ''}
    </div>

    <div class="grid-3" style="margin-bottom:24px;">
      <div class="card"><div class="spec-key">Total Tagihan Invoice</div><div class="mono" style="font-size:1.4rem;font-weight:800;margin-top:4px;">${rp(totalBilled)}</div></div>
      <div class="card"><div class="spec-key">Total Pembayaran Terverifikasi</div><div class="mono" style="font-size:1.4rem;font-weight:800;margin-top:4px;color:var(--color-success);">${rp(totalVerified)}</div></div>
      <div class="card"><div class="spec-key">Sisa Belum Lunas</div><div class="mono" style="font-size:1.4rem;font-weight:800;margin-top:4px;color:var(--color-warning);">${rp(totalRemaining)}</div></div>
    </div>

    <div class="table-wrap">
      <table class="data-table responsive-cards">
        <thead><tr><th>Kode</th><th>Invoice</th><th>Tahap</th><th>Nominal</th><th>Tanggal &amp; Referensi</th><th>Status</th><th>Bukti &amp; Aksi</th></tr></thead>
        <tbody>
          ${
            state.payments.length === 0
              ? '<tr><td colspan="7" style="text-align:center;color:var(--color-text-secondary);">Belum ada riwayat pembayaran.</td></tr>'
              : state.payments
                  .map(
                    (p) => `<tr>
                    <td data-label="Kode" class="mono">${esc(p.code)}</td>
                    <td data-label="Invoice" class="mono">${esc(p.invoiceNumber)}</td>
                    <td data-label="Tahap">${esc(p.stage)}</td>
                    <td data-label="Nominal" class="mono"><strong>${rp(p.amount)}</strong></td>
                    <td data-label="Metode">${esc(p.date)} | ${esc(p.method)}<br><span class="mono" style="font-size:0.75rem;color:var(--color-text-secondary);">${esc(p.reference)}</span></td>
                    <td data-label="Status">${statusBadge(p.status)}${p.status === 'Rejected' && p.note ? `<div style="font-size:0.75rem;color:var(--color-error);margin-top:4px;">${esc(p.note)}</div>` : ''}</td>
                    <td data-label="Aksi" style="display:flex;gap:6px;flex-wrap:wrap;">
                      ${p.proofUrl ? `<a class="btn btn-secondary" href="${esc(assetPath(p.proofUrl))}" target="_blank" rel="noopener noreferrer">Lihat Bukti</a>` : ''}
                      ${
                        p.status === 'Pending' && canRecord
                          ? `<button type="button" class="btn btn-primary" data-verify-pay-code="${esc(p.code)}">Verifikasi &amp; Receipt</button>
                             <button type="button" class="btn btn-danger" data-reject-pay-code="${esc(p.code)}">Tolak Bukti</button>`
                          : p.receiptNumber
                          ? `<button type="button" class="btn btn-secondary" data-preview-doc="receipt:${esc(p.receiptNumber)}">Kuitansi (${esc(p.receiptNumber)})</button>`
                          : ''
                      }
                    </td>
                  </tr>`
                  )
                  .join('')
          }
        </tbody>
      </table>
    </div>
  `;
}

export function renderAdminCustomers() {
  return `
    <div class="page-header">
      <div>
        <h1>Data Pelanggan</h1>
        <p class="page-desc">Daftar kontak pemohon dan panitia untuk keperluan verifikasi jadwal serta pengiriman alat.</p>
      </div>
    </div>
    <div class="table-wrap">
      <table class="data-table responsive-cards">
        <thead><tr><th>Nama Pelanggan</th><th>Instansi / Panitia</th><th>WhatsApp</th><th>Email</th><th>Total Permintaan</th></tr></thead>
        <tbody>
          ${
            state.customers.length === 0
              ? '<tr><td colspan="5" style="text-align:center;color:var(--color-text-secondary);">Belum ada data pelanggan.</td></tr>'
              : state.customers
                  .map(
                    (c) => `<tr>
                    <td data-label="Nama"><strong>${esc(c.name)}</strong></td>
                    <td data-label="Instansi">${esc(c.organization || '-')}</td>
                    <td data-label="WhatsApp" class="mono">${esc(c.whatsapp)}</td>
                    <td data-label="Email" class="mono">${esc(c.email || '-')}</td>
                    <td data-label="Permintaan" class="mono">${c.bookingCount} transaksi</td>
                  </tr>`
                  )
                  .join('')
          }
        </tbody>
      </table>
    </div>
  `;
}

export function renderAdminCms() {
  const items = Array.isArray(state.cmsPortfolio) ? state.cmsPortfolio : [];
  return `
    <div class="page-header">
      <div>
        <h1>Portofolio &amp; Konten Publik (CMS)</h1>
        <p class="page-desc">Unggah dokumentasi acara terbaru. Foto yang disimpan langsung tayang pada halaman Beranda dan Portofolio website publik (<a href="../#portfolio" target="_blank" rel="noopener noreferrer">buka pratinjau</a>).</p>
      </div>
    </div>

    <div class="card" style="margin-bottom:24px;">
      <h2>Tambah Dokumentasi Event Baru</h2>
      <form id="admin-cms-form" novalidate>
        <div class="grid-3">
          <div class="form-group">
            <label for="cms-title" class="form-label">Judul Dokumentasi *</label>
            <input id="cms-title" class="form-control" placeholder="Contoh: Festival Musik Malioboro 2026" required>
          </div>
          <div class="form-group">
            <label for="cms-category" class="form-label">Kategori Acara</label>
            <select id="cms-category" class="form-control">
              <option value="konser">Konser &amp; Festival</option>
              <option value="wedding">Wedding &amp; Resepsi</option>
              <option value="korporasi">Korporasi &amp; Seminar</option>
              <option value="komunitas">Pengajian &amp; Komunitas</option>
              <option value="lighting">Lighting &amp; Rigging</option>
            </select>
          </div>
          <div class="form-group">
            <label for="cms-order" class="form-label">Urutan Tampil</label>
            <input id="cms-order" type="number" min="1" max="999" class="form-control mono" value="10">
          </div>
        </div>
        <div class="form-group">
          <label for="cms-subtitle" class="form-label">Keterangan Singkat / Lokasi *</label>
          <input id="cms-subtitle" class="form-control" placeholder="Contoh: Line Array 20.000 Watt + LED P3.91 · Stadion Kridosono" required>
        </div>
        <div class="form-group">
          <label for="cms-photo" class="form-label">Foto Dokumentasi (JPG / PNG / WebP, maks 5 MB) *</label>
          <input id="cms-photo" type="file" accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" class="form-control" required>
        </div>
        <div id="cms-form-error" class="form-error" hidden></div>
        <button type="submit" class="btn btn-primary">Unggah &amp; Terbitkan ke Website Publik</button>
      </form>
    </div>

    <h2>Daftar Dokumentasi CMS Aktif (${items.length})</h2>
    <div class="table-wrap">
      <table class="data-table responsive-cards">
        <thead><tr><th>Foto</th><th>Judul &amp; Keterangan</th><th>Kategori</th><th>Urutan</th><th>Aksi</th></tr></thead>
        <tbody>
          ${
            items.length === 0
              ? '<tr><td colspan="5" style="text-align:center;color:var(--color-text-secondary);">Belum ada dokumentasi tambahan di CMS. Website publik saat ini menampilkan koleksi dasar.</td></tr>'
              : items
                  .map(
                    (it) => `<tr>
                    <td data-label="Foto"><img src="${esc(assetPath(it.image))}" alt="${esc(it.title)}" class="admin-thumb" width="72" height="54" loading="lazy"></td>
                    <td data-label="Judul"><strong>${esc(it.title)}</strong><br><span style="font-size:0.82rem;color:var(--color-text-secondary);">${esc(it.subtitle)}</span></td>
                    <td data-label="Kategori"><span class="badge badge-neutral">${esc(it.category)}</span></td>
                    <td data-label="Urutan" class="mono">${esc(it.displayOrder)}</td>
                    <td data-label="Aksi"><button type="button" class="btn btn-danger" data-delete-cms="${esc(it.id)}">Hapus</button></td>
                  </tr>`
                  )
                  .join('')
          }
        </tbody>
      </table>
    </div>
  `;
}

export function renderAdminAI() {
  return `
    <div class="page-header">
      <div>
        <h1>Dhanis AI Workspace (Internal Staf &amp; Admin)</h1>
        <p class="page-desc">Ringkas permintaan masuk, periksa bentrok jadwal unit, susun draf alat, dan cari prosedur gudang.</p>
      </div>
    </div>

    <div class="ai-layout">
      <div class="chat-window">
        <div class="chat-messages" id="internal-chat-messages" aria-live="polite">
          ${state.aiInternalMessages
            .map(
              (m, idx) => `
            <div class="chat-msg ${m.sender === 'user' ? 'chat-msg-user' : 'chat-msg-ai'}" data-int-msg-idx="${idx}">
              <div style="font-size:0.75rem;font-weight:700;margin-bottom:4px;opacity:0.85;">${m.sender === 'user' ? 'Admin' : 'Dhanis AI Internal'}</div>
              <div class="chat-msg-content">${m.sender === 'user' ? `<div style="white-space:pre-line;">${esc(m.text)}</div>` : formatSafeMarkdown(m.text)}${m.streaming ? '<span class="chat-stream-cursor" aria-hidden="true"></span>' : ''}</div>
              ${
                m.actionBookingId
                  ? `<div style="margin-top:10px;"><button type="button" class="btn btn-primary" data-nav="admin-bookings">Buka ${esc(m.actionBookingId)} di Manajemen Booking</button></div>`
                  : ''
              }
              ${
                m.sources && m.sources.length > 0
                  ? `<div class="source-chip-list">${m.sources.map((s) => `<span class="badge badge-neutral">Sumber: ${esc(s.title)}</span>`).join('')}</div>`
                  : ''
              }
            </div>`
            )
            .join('')}
        </div>
        <div class="chat-status-bar" style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          ${
            state.aiInternalLoading
              ? renderBrandLoader(state.aiInternalState || 'Memeriksa jadwal & menyiapkan jawaban...', 'inline')
              : `<span>Status: ${esc(state.aiInternalState === 'Idle' ? 'Siap Membantu Tim' : state.aiInternalState)}</span>`
          }
          <button type="button" id="reset-internal-ai-btn" class="btn btn-secondary" style="min-height:44px;padding:6px 10px;font-size:0.76rem;" ${state.aiInternalLoading ? 'disabled' : ''}>Reset Topik</button>
        </div>
        <form id="internal-ai-form" class="chat-composer">
          <label for="internal-ai-input" class="sr-only">Perintah AI Internal</label>
          <input id="internal-ai-input" type="text" class="form-control" placeholder="Contoh: Ringkas permintaan, Cek ketersediaan tanggal, atau Cari SOP gudang..." ${state.aiInternalLoading ? 'disabled' : ''}>
          <button type="submit" class="btn btn-primary" ${state.aiInternalLoading ? 'disabled' : ''}>${state.aiInternalLoading ? 'Memproses...' : 'Kirim'}</button>
        </form>
      </div>

      <div class="card">
        <h2 style="font-size:1.05rem;">Konteks Permintaan Aktif</h2>
        <div class="form-group">
          <label for="internal-bk-select" class="form-label">Pilih Nomor Booking</label>
          <select id="internal-bk-select" class="form-control">
            ${state.bookings.map((b) => `<option value="${esc(b.id)}" ${state.aiInternalBookingId === b.id ? 'selected' : ''}>${esc(b.id)} | ${esc(b.eventName || b.eventType)}</option>`).join('')}
          </select>
        </div>
        <div style="display:grid;gap:8px;">
          <button type="button" class="btn btn-secondary" data-int-suggest="Ringkas permintaan dan buat draf daftar alat">Ringkas Permintaan &amp; Draf Alat</button>
          <button type="button" class="btn btn-secondary" data-int-suggest="Cek ketersediaan stok pada tanggal acara">Cek Ketersediaan Tanggal</button>
          <button type="button" class="btn btn-secondary" data-int-suggest="Cari SOP internal persiapan gudang dan penguncian stok">Cari SOP Internal Gudang</button>
        </div>
      </div>
    </div>
  `;
}
