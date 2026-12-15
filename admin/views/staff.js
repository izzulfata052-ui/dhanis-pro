import { esc, statusBadge } from '../../js/core/utils.js';
import { state } from '../../js/core/state.js';
import { renderWorkspaceNotice } from '../../js/core/ui.js';

function renderOrderScheduleMeta(orderNumber) {
  const scheds = (state.eventSchedules || []).filter((s) => s.orderNumber === orderNumber);
  if (scheds.length === 0) return '<p style="font-size:0.82rem;color:var(--color-text-secondary);margin:8px 0 0;">PIC &amp; armada belum ditentukan Admin.</p>';
  const lead = scheds.find((s) => s.leadStaffName)?.leadStaffName || '-';
  const fleet = scheds.find((s) => s.fleetVehicle)?.fleetVehicle || '-';
  const chips = scheds.map((s) => `<span class="badge badge-neutral mono">${esc(s.scheduleType)}: ${esc(String(s.scheduledAt || '').slice(0, 16))}</span>`).join(' ');
  return `<div style="font-size:0.84rem;margin:8px 0 0;"><strong>PIC Kru:</strong> ${esc(lead)} · <strong>Armada:</strong> ${esc(fleet)}<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;">${chips}</div></div>`;
}

// Staff views omit all pricing and financial fields to enforce strict operational RBAC.
export function renderStaffDashboard() {
  const opsOrders = state.rentalOrders.filter((ro) => ['Confirmed', 'In Progress'].includes(ro.status));

  return `
    ${renderWorkspaceNotice()}
    <div class="page-header">
      <div>
        <h1>Dashboard Operasional Staf</h1>
        <p class="page-desc">Daftar tugas lapangan dan gudang untuk jadwal persiapan, pengiriman, serta pengembalian unit.</p>
      </div>
    </div>

    <div style="display:grid;gap:14px;">
      ${
        opsOrders.length === 0
          ? `<div class="state-box"><p>Tidak ada tugas operasional aktif saat ini.</p></div>`
          : opsOrders
              .map(
                (ro) => `
            <article class="card">
              <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;margin-bottom:8px;">
                <div>
                  <span class="mono" style="font-weight:700;">${esc(ro.orderNumber)}</span>
                  <h2 style="margin:4px 0;">${esc(ro.eventName || ro.eventType)}</h2>
                  <p style="font-size:0.9rem;color:var(--color-text-secondary);margin:0;">${esc(ro.startDate)}${ro.endDate && ro.endDate !== ro.startDate ? ` s/d ${esc(ro.endDate)}` : ''} | ${esc(ro.eventTime || '-')}<br>${esc(ro.venue)}</p>
                  ${renderOrderScheduleMeta(ro.orderNumber)}
                </div>
                ${statusBadge(ro.status)}
              </div>
              <div style="display:grid;gap:8px;margin-top:14px;">
                <button type="button" class="btn btn-primary btn-lg" style="width:100%;" data-nav="staff-prep">Buka Checklist Persiapan &amp; Pengiriman</button>
                <button type="button" class="btn btn-secondary btn-lg" style="width:100%;" data-packing-list="${esc(ro.orderNumber)}">Cetak Surat Jalan / Packing List</button>
                <button type="button" class="btn btn-secondary btn-lg" style="width:100%;" data-nav="staff-return">Catat Pengembalian &amp; Cek Kondisi</button>
              </div>
            </article>`
              )
              .join('')
      }
    </div>
  `;
}

export function renderStaffSchedule() {
  const sched = [...state.bookings]
    .filter((b) => ['Confirmed', 'In Progress', 'Completed'].includes(b.status))
    .sort((a, b) => String(a.startDate).localeCompare(String(b.startDate)));
  return `
    <div class="page-header">
      <div>
        <h1>Jadwal Event Operasional</h1>
        <p class="page-desc">Urutan jadwal instalasi dan penggunaan perlengkapan di lokasi acara.</p>
      </div>
    </div>
    <div style="display:grid;gap:12px;">
      ${
        sched.length === 0
          ? `<div class="state-box"><p>Belum ada jadwal event terkonfirmasi.</p></div>`
          : sched
              .map((b) => {
                const ro = state.rentalOrders.find((r) => r.bookingId === b.id);
                return `
            <article class="card">
              <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                <strong class="mono">${esc(b.startDate)}${b.endDate && b.endDate !== b.startDate ? ` s/d ${esc(b.endDate)}` : ''} | ${esc(b.eventTime || '-')}</strong>
                ${statusBadge(b.status)}
              </div>
              <h2 style="margin:6px 0 4px;font-size:1.1rem;">${esc(b.eventName || b.eventType)}</h2>
              <p style="margin:0;color:var(--color-text-secondary);">${esc(b.venue)} (${esc(b.venueType)}, ${esc(b.guests)} peserta)</p>
              ${ro ? renderOrderScheduleMeta(ro.orderNumber) : ''}
              ${ro ? `<div style="margin-top:10px;"><button type="button" class="btn btn-secondary" data-packing-list="${esc(ro.orderNumber)}">Cetak Surat Jalan / Packing List</button></div>` : ''}
            </article>`;
              })
              .join('')
      }
    </div>
  `;
}

export function renderStaffPrep() {
  const orders = state.rentalOrders.filter((ro) => ['Confirmed', 'In Progress'].includes(ro.status));
  return `
    <div class="page-header">
      <div>
        <h1>Persiapan Alat &amp; Konfirmasi Barang Keluar</h1>
        <p class="page-desc">Centang setiap item setelah pemeriksaan fungsi di workshop Bantul sebelum armada diberangkatkan.</p>
      </div>
    </div>
    <div style="display:grid;gap:16px;">
      ${
        orders.length === 0
          ? `<div class="state-box"><p>Belum ada pesanan berstatus Confirmed yang menunggu persiapan.</p></div>`
          : orders
              .map((ro) => {
                const items = ro.items || [];
                const allChecked = items.length > 0 && items.every((it) => ro.prepChecked?.[it.equipmentId]);
                return `
                <article class="card">
                  <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:12px;">
                    <div>
                      <span class="mono" style="font-weight:700;">${esc(ro.orderNumber)}</span> | ${esc(ro.startDate)}
                      <h2 style="margin:4px 0;">${esc(ro.eventName || ro.eventType)}</h2>
                    </div>
                    ${statusBadge(ro.status)}
                  </div>
                  <div style="display:grid;gap:8px;margin-bottom:16px;">
                    ${items
                      .map((it) => {
                        const checked = Boolean(ro.prepChecked?.[it.equipmentId]);
                        return `
                        <label style="display:flex;align-items:center;gap:12px;padding:12px;border:1px solid var(--color-border-strong);border-radius:6px;min-height:52px;">
                          <input type="checkbox" data-prep-ro="${esc(ro.orderNumber)}" data-prep-eq="${esc(it.equipmentId)}" ${checked ? 'checked' : ''} ${ro.dispatchedAt ? 'disabled' : ''} style="width:22px;height:22px;">
                          <span><strong class="mono">${esc(it.sku)}</strong> | ${esc(it.name)} <strong>(x${it.qty})</strong></span>
                        </label>`;
                      })
                      .join('')}
                  </div>
                  ${
                    ro.dispatchedAt
                      ? `<div class="alert alert-success" style="margin-bottom:0;">Barang telah keluar gudang pada <strong class="mono">${esc(ro.dispatchedAt)}</strong>.</div>`
                      : `<button type="button" class="btn btn-primary btn-lg" style="width:100%;" data-dispatch-ro="${esc(ro.orderNumber)}" ${!allChecked ? 'disabled' : ''}>${allChecked ? 'Konfirmasi Barang Keluar (Dispatch)' : 'Centang Semua Item Terlebih Dahulu'}</button>`
                  }
                  <button type="button" class="btn btn-secondary" style="width:100%;margin-top:8px;" data-packing-list="${esc(ro.orderNumber)}">Cetak Surat Jalan / Packing List</button>
                </article>`;
              })
              .join('')
      }
    </div>
  `;
}

export function renderStaffReturn() {
  const orders = state.rentalOrders.filter((ro) => Boolean(ro.dispatchedAt) || ro.status === 'In Progress' || ro.status === 'Completed');
  return `
    <div class="page-header">
      <div>
        <h1>Pengembalian &amp; Pemeriksaan Kondisi Alat</h1>
        <p class="page-desc">Periksa kondisi tiap item saat kembali ke gudang. Unit berstatus Perlu Servis atau Rusak otomatis masuk catatan perawatan.</p>
      </div>
    </div>
    ${
      orders.length === 0
        ? `<div class="state-box"><p>Belum ada pesanan berstatus Barang Keluar yang siap dicek pengembaliannya.</p></div>`
        : `<div style="display:grid;gap:16px;">
            ${orders
              .map(
                (ro) => `
              <form class="card staff-return-form" data-return-ro="${esc(ro.orderNumber)}">
                <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:12px;">
                  <div>
                    <span class="mono" style="font-weight:700;">${esc(ro.orderNumber)}</span>
                    <h2 style="margin:4px 0;">${esc(ro.eventName || ro.eventType)}</h2>
                  </div>
                  ${statusBadge(ro.status)}
                </div>
                ${(ro.items || [])
                  .map((it) => {
                    const cond = it.returnCondition || ro.conditionChecks?.[it.equipmentId] || 'Layak Pakai';
                    return `
                    <div class="form-group" style="padding:12px;border:1px solid var(--color-border);border-radius:6px;">
                      <label for="cond-${esc(ro.orderNumber)}-${esc(it.equipmentId)}" class="form-label"><span class="mono">${esc(it.sku)}</span> | ${esc(it.name)} (x${it.qty})</label>
                      <select id="cond-${esc(ro.orderNumber)}-${esc(it.equipmentId)}" name="cond_${esc(it.equipmentId)}" class="form-control" ${ro.returnedAt ? 'disabled' : ''}>
                        <option value="Layak Pakai" ${cond === 'Layak Pakai' ? 'selected' : ''}>Layak Pakai (Normal)</option>
                        <option value="Perlu Servis" ${cond === 'Perlu Servis' ? 'selected' : ''}>Perlu Servis (Catat Maintenance)</option>
                        <option value="Rusak" ${cond === 'Rusak' ? 'selected' : ''}>Rusak (Kunci dari Ketersediaan)</option>
                      </select>
                    </div>`;
                  })
                  .join('')}
                ${
                  ro.returnedAt
                    ? `<div class="alert alert-success" style="margin-bottom:0;">Pengembalian &amp; cek kondisi tercatat pada <strong class="mono">${esc(ro.returnedAt)}</strong>.</div>`
                    : `<button type="submit" class="btn btn-primary btn-lg" style="width:100%;">Simpan Pemeriksaan &amp; Catat Barang Kembali</button>`
                }
              </form>`
              )
              .join('')}
          </div>`
    }
  `;
}
