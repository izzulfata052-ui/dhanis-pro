import { esc, rp, statusBadge } from '../../js/core/utils.js';
import { state, getInvoiceMetrics } from '../../js/core/state.js';
import { renderWorkspaceNotice } from '../../js/core/ui.js';

export function renderOwnerDashboard() {
  const totalOrders = state.bookings.length;
  const totalBilled = state.invoices.reduce((s, i) => s + getInvoiceMetrics(i).total, 0);
  const totalVerified = state.invoices.reduce((s, i) => s + getInvoiceMetrics(i).verifiedPaid, 0);
  const totalUnpaid = Math.max(0, totalBilled - totalVerified);
  const totalUnits = state.equipment.reduce((s, e) => s + Number(e.totalUnits || 0), 0);
  const mntUnits = state.equipment.reduce((s, e) => s + Number(e.maintenanceUnits || 0) + Number(e.damagedUnits || 0), 0);

  const catCounts = {};
  for (const b of state.bookings) {
    for (const it of b.items || []) {
      const eq = state.equipment.find((e) => e.id === it.equipmentId || e.sku === it.sku);
      if (eq) catCounts[eq.categoryLabel] = (catCounts[eq.categoryLabel] || 0) + Number(it.qty || 1);
    }
  }
  const catEntries = Object.entries(catCounts).sort((a, b) => b[1] - a[1]);
  const maxVal = Math.max(1, ...catEntries.map((c) => c[1]));

  return `
    ${renderWorkspaceNotice()}
    <div class="page-header">
      <div>
        <h1>Executive Dashboard (Owner)</h1>
        <p class="page-desc">Ringkasan kinerja usaha, pemasukan terverifikasi, kondisi armada unit, dan riwayat aktivitas tim.</p>
      </div>
      <div class="page-actions">
        <button type="button" class="btn btn-primary" data-nav="owner-reports">Buka Laporan &amp; Ekspor CSV</button>
      </div>
    </div>

    <div class="grid-metrics">
      <div class="card">
        <div class="spec-key">Total Permintaan &amp; Pesanan</div>
        <div style="font-size:1.6rem;font-weight:800;font-variant-numeric:tabular-nums;margin:6px 0;">${totalOrders}</div>
        <div class="form-hint">Sumber: data pesanan sistem</div>
      </div>
      <div class="card">
        <div class="spec-key">Pemasukan Terverifikasi</div>
        <div style="font-size:1.35rem;font-weight:800;font-variant-numeric:tabular-nums;margin:6px 0;color:var(--color-success);">${rp(totalVerified)}</div>
        <div class="form-hint">Hanya status Verified</div>
      </div>
      <div class="card">
        <div class="spec-key">Tagihan Belum Lunas</div>
        <div style="font-size:1.35rem;font-weight:800;font-variant-numeric:tabular-nums;margin:6px 0;color:var(--color-warning);">${rp(totalUnpaid)}</div>
        <div class="form-hint">Sumber: selisih invoice</div>
      </div>
      <div class="card">
        <div class="spec-key">Kesehatan Inventaris</div>
        <div style="font-size:1.6rem;font-weight:800;font-variant-numeric:tabular-nums;margin:6px 0;">${totalUnits - mntUnits} / ${totalUnits}</div>
        <div class="form-hint">${mntUnits} unit maintenance/rusak</div>
      </div>
    </div>

    <div class="grid-2">
      <div class="card">
        <h2>Kategori Peralatan Paling Sering Diminta</h2>
        <p class="form-hint" style="margin-bottom:14px;">Berdasarkan jumlah unit diminta pada seluruh booking aktif di database.</p>
        ${
          catEntries.length === 0
            ? '<p style="color:var(--color-text-secondary);font-size:0.88rem;">Belum ada data permintaan peralatan.</p>'
            : catEntries
                .map(
                  ([label, count]) => `
                <div class="bar-chart-row">
                  <span>${esc(label)}</span>
                  <div class="bar-track"><div class="bar-fill" style="width:${Math.round((count / maxVal) * 100)}%;"></div></div>
                  <span class="mono" style="font-weight:700;text-align:right;">${count}</span>
                </div>`
                )
                .join('')
        }
      </div>

      <div class="card">
        <h2>Jejak Audit Terbaru (Audit Logs)</h2>
        <ul class="spec-list">
          ${
            state.auditLogs.length === 0
              ? '<li class="spec-row"><span>Belum ada catatan audit.</span></li>'
              : state.auditLogs
                  .slice(0, 8)
                  .map(
                    (a) => `<li class="spec-row"><span><strong>${esc(a.action)}</strong> <span class="badge badge-neutral" style="margin-left:4px;">${esc(a.role || a.actor)}</span><br><span style="font-size:0.8rem;color:var(--color-text-secondary);">${esc(a.detail)}</span></span><span class="mono" style="font-size:0.75rem;">${esc(String(a.at || '').slice(0, 16))}</span></li>`
                  )
                  .join('')
          }
        </ul>
      </div>
    </div>
  `;
}

export function renderOwnerReports() {
  return `
    <div class="page-header">
      <div>
        <h1>Laporan Transaksi &amp; Operasional</h1>
        <p class="page-desc">Rekap tagihan dan pembayaran terverifikasi dalam format CSV.</p>
      </div>
      <div class="page-actions">
        <button type="button" class="btn btn-primary" id="export-csv-btn">Unduh Laporan CSV</button>
      </div>
    </div>
    <div class="table-wrap">
      <table class="data-table responsive-cards">
        <thead><tr><th>Invoice</th><th>Order</th><th>Acara</th><th>Total Tagihan</th><th>Terverifikasi</th><th>Sisa</th><th>Status</th></tr></thead>
        <tbody>
          ${
            state.invoices.length === 0
              ? '<tr><td colspan="7" style="text-align:center;color:var(--color-text-secondary);">Belum ada data invoice untuk laporan.</td></tr>'
              : state.invoices
                  .map((inv) => {
                    const m = getInvoiceMetrics(inv);
                    return `<tr>
                      <td data-label="Invoice" class="mono">${esc(inv.number)}</td>
                      <td data-label="Order" class="mono">${esc(inv.orderNumber)}</td>
                      <td data-label="Acara">${esc(inv.eventName || inv.bookingId)}</td>
                      <td data-label="Total" class="mono">${rp(m.total)}</td>
                      <td data-label="Terverifikasi" class="mono">${rp(m.verifiedPaid)}</td>
                      <td data-label="Sisa" class="mono">${rp(m.remaining)}</td>
                      <td data-label="Status">${statusBadge(m.paymentStatus)}</td>
                    </tr>`;
                  })
                  .join('')
          }
        </tbody>
      </table>
    </div>
  `;
}

export function renderOwnerUsers() {
  return `
    <div class="page-header">
      <div>
        <h1>Manajemen Pengguna &amp; Hak Akses (RBAC)</h1>
        <p class="page-desc">Daftar akun internal aktif. Hanya Owner yang dapat menambah akun tim, reset kata sandi, atau menonaktifkan akses staf dan admin.</p>
      </div>
      <div class="page-actions">
        <button type="button" class="btn btn-primary" id="open-owner-create-user-btn">+ Tambah Akun Tim</button>
      </div>
    </div>
    <div class="table-wrap">
      <table class="data-table responsive-cards">
        <thead><tr><th>Nama</th><th>Email</th><th>Role</th><th>Login Terakhir</th><th>Status</th><th>Aksi</th></tr></thead>
        <tbody>
          ${
            state.users.length === 0
              ? '<tr><td colspan="6" style="text-align:center;color:var(--color-text-secondary);">Belum ada data akun pengguna.</td></tr>'
              : state.users
                  .map(
                    (u) => `<tr>
                    <td data-label="Nama"><strong>${esc(u.name)}</strong><br><span style="font-size:0.78rem;color:var(--color-text-secondary);">${esc(u.unit || '')}</span></td>
                    <td data-label="Email" class="mono">${esc(u.email)}</td>
                    <td data-label="Role"><span class="badge badge-neutral mono">${esc(String(u.role || '').toUpperCase())}</span></td>
                    <td data-label="Login" class="mono" style="font-size:0.78rem;">${esc(u.lastLoginAt || '-')}</td>
                    <td data-label="Status">${u.active ? statusBadge('Aktif') : statusBadge('Nonaktif')}</td>
                    <td data-label="Aksi" style="display:flex;gap:6px;flex-wrap:wrap;">${
                      u.id === state.authUser?.id
                        ? '<span class="form-hint">Akun Owner Aktif</span>'
                        : `<button type="button" class="btn btn-secondary" data-owner-reset-pw="${esc(u.id)}" data-owner-reset-email="${esc(u.email)}">Reset Password</button>
                           <button type="button" class="btn btn-secondary" data-toggle-user="${esc(u.id)}" data-user-next-active="${u.active ? '0' : '1'}">${u.active ? 'Nonaktifkan' : 'Aktifkan'}</button>`
                    }</td>
                  </tr>`
                  )
                  .join('')
          }
        </tbody>
      </table>
    </div>
  `;
}
