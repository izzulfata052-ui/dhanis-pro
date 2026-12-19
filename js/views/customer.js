import { COMPANY_INFO } from '../data.js';
import {
  esc,
  formatSafeMarkdown,
  rp,
  todayISO,
  daysBetweenInclusive,
  statusBadge,
  hasLocalPhpApi
} from '../core/utils.js';
import {
  state,
  calcItemsSubtotal,
  getInvoiceMetrics,
  defaultRouteForRole
} from '../core/state.js';
import { renderBrandLoader } from '../core/ui.js';

export function renderLogin() {
  return `
    <div style="max-width:460px;margin:0 auto;">
      <div class="card">
        <h1>Masuk Akun Pelanggan</h1>
        <p class="page-desc" style="margin-bottom:20px;">Masuk menggunakan akun pelanggan Dhanis Pro untuk memantau riwayat pengajuan, menyetujui penawaran resmi, dan mengunggah bukti transfer.</p>
        <form id="login-form" novalidate>
          <div class="form-group">
            <label for="login-email" class="form-label">Email Akun</label>
            <input id="login-email" name="email" type="email" autocomplete="username" class="form-control" placeholder="nama@email.com" required>
          </div>
          <div class="form-group">
            <label for="login-password" class="form-label">Kata Sandi</label>
            <input id="login-password" name="password" type="password" autocomplete="current-password" class="form-control" placeholder="Masukkan kata sandi" required>
          </div>
          <div id="login-error" class="form-error" hidden></div>
          <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:16px;">
            <button type="submit" id="login-submit-btn" class="btn btn-primary" style="flex:1;" ${state.authSubmitting ? 'disabled' : ''}>${state.authSubmitting ? 'Memverifikasi...' : 'Masuk Sekarang'}</button>
            <button type="button" class="btn btn-secondary" data-nav="register">Daftar Pelanggan</button>
          </div>
        </form>
      </div>
    </div>`;
}

export function renderRegister() {
  return `
    <div style="max-width:460px;margin:0 auto;">
      <div class="card">
        <h1>Buat Akun Pelanggan</h1>
        <p class="page-desc" style="margin-bottom:20px;">Daftar untuk menyimpan riwayat permintaan sewa dan melihat penawaran resmi dari tim kami.</p>
        <form id="register-form" novalidate>
          <div class="form-group">
            <label for="reg-name" class="form-label">Nama Lengkap</label>
            <input id="reg-name" name="name" type="text" class="form-control" placeholder="Nama Anda" required>
          </div>
          <div class="form-group">
            <label for="reg-wa" class="form-label">Nomor WhatsApp</label>
            <input id="reg-wa" name="whatsapp" type="tel" class="form-control" placeholder="08xxxxxxxxxx" required>
          </div>
          <div class="form-group">
            <label for="reg-email" class="form-label">Email</label>
            <input id="reg-email" name="email" type="email" class="form-control" placeholder="email@contoh.com" required>
          </div>
          <div class="form-group">
            <label for="reg-pass" class="form-label">Kata Sandi (Minimal 8 karakter)</label>
            <input id="reg-pass" name="password" type="password" class="form-control" minlength="8" required>
          </div>
          <div id="reg-error" class="form-error" hidden></div>
          <div style="display:flex;gap:8px;margin-top:16px;">
            <button type="submit" class="btn btn-primary" style="flex:1;">Buat Akun Customer</button>
            <button type="button" class="btn btn-secondary" data-nav="login">Kembali</button>
          </div>
        </form>
      </div>
    </div>`;
}

export function renderUnauthorized() {
  return `
    <div class="state-box" style="max-width:560px;margin:24px auto;">
      <span class="badge badge-error">HTTP 403 | Akses Dibatasi</span>
      <h1>Halaman Tidak Tersedia di Portal Publik</h1>
      <p class="page-desc">Halaman yang Anda buka bukan merupakan halaman publik website pelanggan Dhanis Production.</p>
      <button type="button" class="btn btn-primary" data-nav="home">Kembali ke Beranda</button>
    </div>`;
}

export function renderCustomerAI() {
  const draftItems = state.reqDraft.items;
  return `
    <div class="page-header">
      <div>
        <h1>Konsultasi Kebutuhan Event</h1>
        <p class="page-desc">Saran paket disesuaikan dengan daftar alat dan panduan layanan Dhanis Production. Kepastian stok pada tanggal acara tetap dikonfirmasi Admin.</p>
      </div>
      <div class="page-actions">
        <a class="btn btn-secondary" href="https://wa.me/${COMPANY_INFO.whatsapp}?text=${encodeURIComponent('Halo Admin Dhanis Production, saya ingin melanjutkan konsultasi dari Dhanis Pro.')}" target="_blank" rel="noopener noreferrer">Hubungi Staf via WhatsApp</a>
      </div>
    </div>

    <div class="ai-layout">
      <div class="chat-window">
        <div class="chat-messages" id="customer-chat-messages" aria-live="polite">
          ${state.aiCustomerMessages
            .map(
              (m, idx) => `
            <div class="chat-msg ${m.sender === 'user' ? 'chat-msg-user' : 'chat-msg-ai'}" data-msg-idx="${idx}">
              <div style="font-size:0.75rem;font-weight:700;margin-bottom:4px;opacity:0.85;">${m.sender === 'user' ? 'Anda' : 'Asisten Dhanis Production'}</div>
              <div class="chat-msg-content">${m.sender === 'user' ? `<div style="white-space:pre-line;">${esc(m.text)}</div>` : formatSafeMarkdown(m.text)}${m.streaming ? '<span class="chat-stream-cursor" aria-hidden="true"></span>' : ''}</div>
              ${
                m.recommendations && m.recommendations.length > 0
                  ? `<div style="display:grid;gap:8px;margin-top:12px;">
                      ${m.recommendations
                        .map(
                          (rec) => `
                        <div class="card" style="padding:12px;">
                          <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                            <strong class="mono" style="font-size:0.8rem;">${esc(rec.equipment.sku)}</strong>
                            <span class="mono" style="font-size:0.8rem;font-weight:700;">${rp(rec.equipment.unitPrice)} x${rec.qty}</span>
                          </div>
                          <div style="font-weight:700;margin:4px 0;">${esc(rec.equipment.name)}</div>
                          <div style="font-size:0.82rem;color:var(--color-text-secondary);margin-bottom:8px;">Alasan: ${esc(rec.reason)}</div>
                          <button type="button" class="btn btn-secondary" data-add-draft="${esc(rec.equipment.id)}">Tambah ke Draf Kebutuhan</button>
                        </div>`
                        )
                        .join('')}
                    </div>`
                  : ''
              }
              ${
                m.draftContext
                  ? `<div style="margin-top:10px;"><button type="button" class="btn btn-primary" data-apply-ai-draft="${idx}">Masukkan Semua Rekomendasi ke Form Permintaan</button></div>`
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
        <div class="chat-status-bar" id="customer-ai-status" role="status" style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          ${
            state.aiCustomerLoading
              ? renderBrandLoader(state.aiCustomerState || 'Dhanis AI sedang menyusun rekomendasi...', 'inline')
              : `<span>Status: ${esc(state.aiCustomerState === 'Idle' ? (hasLocalPhpApi() ? 'Tersambung Ke Katalog Resmi' : 'Mode Pratinjau Lokal') : state.aiCustomerState)}</span>`
          }
          <button type="button" id="reset-customer-ai-btn" class="btn btn-secondary" style="min-height:44px;padding:6px 10px;font-size:0.76rem;" ${state.aiCustomerLoading ? 'disabled' : ''}>Mulai Topik Baru</button>
        </div>
        <form id="customer-ai-form" class="chat-composer">
          <label for="customer-ai-input" class="sr-only">Tulis pertanyaan kebutuhan acara Anda</label>
          <input id="customer-ai-input" type="text" class="form-control" placeholder="Ceritakan jenis acara, perkiraan tamu, lokasi, dan daya listrik..." autocomplete="off" ${state.aiCustomerLoading ? 'disabled' : ''}>
          <button type="submit" class="btn btn-primary" ${state.aiCustomerLoading ? 'disabled' : ''}>${state.aiCustomerLoading ? 'Mengirim...' : 'Kirim'}</button>
        </form>
      </div>

      <div style="display:grid;gap:16px;">
        <div class="card">
          <h2 style="font-size:1.05rem;">Contoh Pertanyaan</h2>
          <p style="font-size:0.82rem;color:var(--color-text-secondary);">Pilih salah satu topik untuk langsung bertanya:</p>
          <div style="display:grid;gap:8px;">
            <button type="button" class="btn btn-secondary" style="justify-content:flex-start;text-align:left;" data-ai-suggest="Saya membutuhkan sound system untuk acara pengajian dengan sekitar 800 peserta di lapangan terbuka Bantul.">Pengajian 800 peserta di lapangan terbuka</button>
            <button type="button" class="btn btn-secondary" style="justify-content:flex-start;text-align:left;" data-ai-suggest="Wedding outdoor 300 tamu di Sleman listrik rumah 2200 watt, paket apa yang cocok dan DP berapa?">Wedding outdoor 300 tamu + daya 2200W + DP</button>
            <button type="button" class="btn btn-secondary" style="justify-content:flex-start;text-align:left;" data-ai-suggest="Paket konser atau pensi kampus outdoor 2500 penonton lengkap dengan rigging dan lighting.">Konser / Pensi Kampus 2.500 penonton</button>
            <button type="button" class="btn btn-secondary" style="justify-content:flex-start;text-align:left;" data-ai-suggest="Area layanan mencakup mana saja dan bagaimana aturan DP serta pelunasannya?">Area layanan DIY/Jateng &amp; aturan DP</button>
          </div>
        </div>

        <div class="card">
          <h2 style="font-size:1.05rem;">Daftar Kebutuhan (${draftItems.length} item)</h2>
          ${
            draftItems.length === 0
              ? `<p style="font-size:0.85rem;color:var(--color-text-secondary);">Belum ada item dipilih. Tambahkan dari kartu rekomendasi AI atau halaman Katalog.</p>`
              : `<ul class="spec-list">
                  ${draftItems
                    .map((it) => {
                      const eq = state.equipment.find((e) => e.id === it.equipmentId);
                      return eq
                        ? `<li class="spec-row"><span>${esc(eq.name)} (x${it.qty}${it.duration > 1 ? `, ${it.duration} hr` : ''})</span><span class="mono">${rp(eq.unitPrice * it.qty * (it.duration || 1))}</span></li>`
                        : '';
                    })
                    .join('')}
                </ul>
                <p class="mono" style="font-weight:700;">Estimasi Awal: ${rp(calcItemsSubtotal(draftItems))}</p>`
          }
          <button type="button" class="btn btn-primary" style="width:100%;" data-nav="rental-request">Lanjut ke Form Permintaan Sewa</button>
        </div>
      </div>
    </div>
  `;
}

export function renderRentalRequest() {
  const d = state.reqDraft;
  const effectiveEndDate = d.endDate && d.endDate >= d.startDate ? d.endDate : d.startDate;
  const spanDays = daysBetweenInclusive(d.startDate, effectiveEndDate);
  const estSub = calcItemsSubtotal(d.items);

  return `
    <div class="page-header">
      <div>
        <h1>Form Permintaan Penyewaan</h1>
        <p class="page-desc">Lengkapi detail acara dan kebutuhan perlengkapan agar Admin dapat memeriksa ketersediaan tanggal dan menyiapkan Quotation resmi.</p>
      </div>
    </div>

    <nav class="tabs-bar" aria-label="Tahapan form permintaan">
      <button type="button" class="tab-btn" aria-current="${state.reqStep === 1 ? 'step' : 'false'}" data-req-step="1">1. Detail Acara &amp; Kontak</button>
      <button type="button" class="tab-btn" aria-current="${state.reqStep === 2 ? 'step' : 'false'}" data-req-step="2">2. Daftar Perlengkapan (${d.items.length})</button>
      <button type="button" class="tab-btn" aria-current="${state.reqStep === 3 ? 'step' : 'false'}" data-req-step="3">3. Tinjau &amp; Kirim</button>
    </nav>

    <form id="rental-request-form" class="card" novalidate>
      ${
        state.reqStep === 1
          ? `
        <h2>1. Informasi Kontak &amp; Acara</h2>
        <div class="grid-2">
          <div class="form-group">
            <label for="req-name" class="form-label">Nama Lengkap *</label>
            <input id="req-name" class="form-control" value="${esc(d.customerName)}" required>
          </div>
          <div class="form-group">
            <label for="req-org" class="form-label">Instansi / Panitia (Opsional)</label>
            <input id="req-org" class="form-control" value="${esc(d.organization)}" placeholder="Contoh: Panitia Pengajian / EO">
          </div>
          <div class="form-group">
            <label for="req-wa" class="form-label">Nomor WhatsApp *</label>
            <input id="req-wa" type="tel" class="form-control" value="${esc(d.whatsapp)}" placeholder="08xxxxxxxxxx" required>
          </div>
          <div class="form-group">
            <label for="req-event-type" class="form-label">Jenis Acara *</label>
            <select id="req-event-type" class="form-control">
              ${['Wedding', 'Konser / Pentas Seni', 'Pengajian / Acara Komunitas', 'Acara Korporasi / Seminar', 'Lainnya']
                .map((opt) => `<option value="${opt}" ${d.eventType === opt ? 'selected' : ''}>${opt}</option>`)
                .join('')}
            </select>
          </div>
          <div class="form-group">
            <label for="req-event-name" class="form-label">Nama / Deskripsi Singkat Acara *</label>
            <input id="req-event-name" class="form-control" value="${esc(d.eventName)}" placeholder="Contoh: Pengajian Akbar Lapangan Bantul" required>
          </div>
          <div class="form-group">
            <label for="req-venue" class="form-label">Lokasi / Alamat Venue *</label>
            <input id="req-venue" class="form-control" value="${esc(d.venue)}" placeholder="Contoh: Lapangan Trirenggo, Bantul, DIY" required>
          </div>
          <div class="form-group">
            <label for="req-date" class="form-label">Tanggal Mulai Acara *</label>
            <input id="req-date" type="date" class="form-control" min="${todayISO()}" value="${esc(d.startDate)}" required>
          </div>
          <div class="form-group">
            <label for="req-end-date" class="form-label">Tanggal Selesai Acara * (<span id="req-duration-pill" style="color:var(--color-accent-ink);font-weight:700;">${spanDays} hari</span>)</label>
            <input id="req-end-date" type="date" class="form-control" min="${esc(d.startDate || todayISO())}" value="${esc(effectiveEndDate)}" required>
          </div>
          <div class="form-group">
            <label for="req-venue-type" class="form-label">Tipe Lokasi</label>
            <select id="req-venue-type" class="form-control">
              <option value="Outdoor" ${d.venueType === 'Outdoor' ? 'selected' : ''}>Outdoor (Lapangan / Terbuka)</option>
              <option value="Indoor" ${d.venueType === 'Indoor' ? 'selected' : ''}>Indoor (Gedung / Ballroom)</option>
            </select>
          </div>
          <div class="form-group">
            <label for="req-guests" class="form-label">Perkiraan Jumlah Peserta</label>
            <input id="req-guests" type="number" min="10" class="form-control" value="${esc(d.guests)}">
          </div>
          <div class="form-group">
            <label for="req-power" class="form-label">Daya Listrik Venue (Watt, bila diketahui)</label>
            <input id="req-power" type="number" min="0" class="form-control" value="${esc(d.powerWatt)}">
          </div>
          <div class="form-group">
            <label for="req-time" class="form-label">Jam Acara (Opsional)</label>
            <input id="req-time" class="form-control" value="${esc(d.eventTime)}" placeholder="08:00 - 15:00 WIB">
          </div>
        </div>
        <div class="form-group">
          <label for="req-notes" class="form-label">Catatan Tambahan</label>
          <textarea id="req-notes" class="form-control" placeholder="Kebutuhan survei venue, jam loading, atau catatan teknis lain...">${esc(d.notes)}</textarea>
        </div>
        <div id="req-step1-error" class="form-error" hidden></div>
        <div style="display:flex;justify-content:flex-end;margin-top:16px;">
          <button type="button" id="req-next-1" class="btn btn-primary">Lanjut ke Daftar Perlengkapan</button>
        </div>`
          : state.reqStep === 2
          ? `
        <h2>2. Pilih atau Sesuaikan Daftar Perlengkapan (${spanDays} Hari)</h2>
        <div class="form-group">
          <label for="req-add-select" class="form-label">Tambah Perlengkapan dari Katalog</label>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <select id="req-add-select" class="form-control" style="flex:1;min-width:220px;">
              ${state.equipment
                .filter((e) => e.publishStatus === 'Published')
                .map((e) => `<option value="${esc(e.id)}">[${esc(e.sku)}] ${esc(e.name)} (${rp(e.unitPrice)})</option>`)
                .join('')}
            </select>
            <button type="button" id="req-add-item-btn" class="btn btn-secondary">Tambahkan Item</button>
          </div>
        </div>
        ${
          d.items.length === 0
            ? `<div class="state-box" style="margin:16px 0;"><p>Belum ada perlengkapan dipilih. Tambahkan dari daftar di atas atau gunakan Dhanis AI Agent.</p></div>`
            : `<div class="table-wrap" style="margin:16px 0;">
                <table class="data-table responsive-cards">
                  <thead><tr><th>SKU</th><th>Perlengkapan</th><th>Qty</th><th>Durasi (Hari)</th><th>Harga Indikatif</th><th>Subtotal</th><th>Aksi</th></tr></thead>
                  <tbody>
                    ${d.items
                      .map((it, idx) => {
                        const eq = state.equipment.find((e) => e.id === it.equipmentId);
                        if (!eq) return '';
                        const dur = Math.max(1, Number(it.duration || spanDays));
                        return `<tr>
                          <td data-label="SKU" class="mono">${esc(eq.sku)}</td>
                          <td data-label="Perlengkapan">${esc(eq.name)}</td>
                          <td data-label="Qty">
                            <input id="req-qty-${idx}" type="number" min="1" max="50" class="form-control" style="width:76px;" value="${it.qty}" data-req-qty-idx="${idx}" aria-label="Jumlah unit ${esc(eq.name)}">
                          </td>
                          <td data-label="Durasi">
                            <input id="req-dur-${idx}" type="number" min="1" max="30" class="form-control" style="width:76px;" value="${dur}" data-req-dur-idx="${idx}" aria-label="Durasi hari ${esc(eq.name)}">
                          </td>
                          <td data-label="Harga" class="mono">${rp(eq.unitPrice)}</td>
                          <td data-label="Subtotal" class="mono">${rp(eq.unitPrice * it.qty * dur)}</td>
                          <td data-label="Aksi"><button type="button" class="btn btn-danger" data-req-remove-idx="${idx}">Hapus</button></td>
                        </tr>`;
                      })
                      .join('')}
                  </tbody>
                </table>
              </div>`
        }
        <p class="mono" style="font-weight:700;font-size:1.05rem;">Estimasi Awal Item: ${rp(estSub)}</p>
        <div style="display:flex;justify-content:space-between;gap:8px;margin-top:16px;flex-wrap:wrap;">
          <button type="button" class="btn btn-secondary" data-req-step="1">Kembali</button>
          <button type="button" class="btn btn-primary" data-req-step="3">Lanjut ke Tinjauan</button>
        </div>`
          : `
        <h2>3. Tinjau &amp; Kirim Permintaan Penyewaan</h2>
        <div class="alert alert-info">Permintaan yang dikirim akan langsung masuk ke meja Admin untuk dicek ketersediaan unitnya. Jadwal belum terkunci sampai penawaran disetujui dan DP diverifikasi.</div>
        <ul class="spec-list">
          <li class="spec-row"><span class="spec-key">Pemohon</span><span>${esc(d.customerName)} (${esc(d.whatsapp)})</span></li>
          <li class="spec-row"><span class="spec-key">Acara</span><span>${esc(d.eventName || d.eventType)} (${esc(d.venueType)}, ${esc(d.guests)} peserta)</span></li>
          <li class="spec-row"><span class="spec-key">Jadwal &amp; Durasi</span><span class="mono">${esc(d.startDate)}${effectiveEndDate !== d.startDate ? ` s/d ${esc(effectiveEndDate)}` : ''} (${spanDays} hari)</span></li>
          <li class="spec-row"><span class="spec-key">Lokasi Venue</span><span>${esc(d.venue || 'Belum diisi')}</span></li>
          <li class="spec-row"><span class="spec-key">Jumlah Item Diminta</span><span class="mono">${d.items.length} jenis peralatan</span></li>
          <li class="spec-row"><span class="spec-key">Estimasi Awal</span><span class="mono">${rp(estSub)}</span></li>
        </ul>
        <div id="req-submit-error" class="form-error" hidden></div>
        <div style="display:flex;justify-content:space-between;gap:8px;margin-top:20px;flex-wrap:wrap;">
          <button type="button" class="btn btn-secondary" data-req-step="2">Kembali Ubah Alat</button>
          <button type="submit" id="req-submit-btn" class="btn btn-primary btn-lg" ${state.reqSubmitting ? 'disabled' : ''}>${state.reqSubmitting ? 'Mengirim Permintaan...' : 'Kirim Permintaan Sewa'}</button>
        </div>`
      }
    </form>
  `;
}

export function buildBookingWaUrl(bk) {
  const itemText = (bk.items || [])
    .map((it) => {
      const eq = state.equipment.find((e) => e.id === it.equipmentId || e.sku === it.sku);
      const label = it.name || (eq ? eq.name : it.equipmentId);
      return `- ${label} (x${it.qty}${it.duration > 1 ? `, ${it.duration} hari` : ''})`;
    })
    .join('\n');
  const start = bk.startDate || bk.start_date;
  const end = bk.endDate || bk.end_date || start;
  const dateLabel = end && end !== start ? `${start} s/d ${end}` : start;
  const msg = `Halo Admin Dhanis Production, saya ingin mengonfirmasi permintaan sewa:\nKode Booking: ${bk.id || bk.booking_code}\nAcara: ${bk.eventName || bk.event_name || bk.eventType || bk.event_type}\nTanggal: ${dateLabel}\nLokasi: ${bk.venue || bk.venue_address}\nPerlengkapan:\n${itemText || '- Konsultasi paket'}`;
  return `https://wa.me/${COMPANY_INFO.whatsapp}?text=${encodeURIComponent(msg)}`;
}

export function renderMyOrders() {
  const bookings = state.customerBookings;
  const filtered =
    state.customerOrderTab === 'all'
      ? bookings
      : state.customerOrderTab === 'quotation'
      ? bookings.filter((b) => state.quotations.some((q) => q.bookingId === b.id))
      : bookings.filter((b) => ['Confirmed', 'In Progress', 'Completed'].includes(b.status));

  const tracked = state.trackedBooking;

  return `
    <div class="page-header">
      <div>
        <h1>Pesanan &amp; Dokumen Saya</h1>
        <p class="page-desc">Pantau status kode booking, setujui penawaran resmi Admin, unggah bukti transfer DP atau pelunasan, lalu cetak Invoice atau Kuitansi.</p>
      </div>
      <div class="page-actions">
        <button type="button" class="btn btn-primary" data-nav="rental-request">Buat Permintaan Baru</button>
      </div>
    </div>

    <section class="card track-order-card" style="margin-bottom:20px;" aria-labelledby="track-booking-heading">
      <h2 id="track-booking-heading" style="font-size:1.05rem;margin-bottom:6px;">Lacak Status Booking Resmi</h2>
      <p style="font-size:0.86rem;color:var(--color-text-secondary);margin-bottom:12px;">Masukkan kode booking dan minimal 4 digit terakhir nomor WhatsApp pemohon untuk melihat status pesanan.</p>
      <form id="track-booking-form" class="track-order-form" novalidate>
        <div>
          <label for="track-code" class="form-label">Kode Booking</label>
          <input id="track-code" class="form-control mono" value="${esc(state.trackQueryCode)}" placeholder="Contoh: BK-202612-001" required>
        </div>
        <div>
          <label for="track-wa" class="form-label">4 Digit Terakhir WhatsApp</label>
          <input id="track-wa" type="tel" class="form-control mono" value="${esc(state.trackQueryWa)}" placeholder="Contoh: 1111" required>
        </div>
        <div style="display:flex;align-items:flex-end;">
          <button type="submit" class="btn btn-primary" style="width:100%;" ${state.trackBookingLoading ? 'disabled' : ''}>${state.trackBookingLoading ? 'Mencari...' : 'Lacak Status'}</button>
        </div>
      </form>
      <div id="track-booking-feedback" aria-live="polite" style="margin-top:12px;">
        ${state.trackBookingLoading ? renderBrandLoader('Melacak kode booking resmi di server...', 'inline') : ''}
        ${!state.trackBookingLoading && state.trackBookingError ? `<div class="alert alert-warning" style="margin:0;">${esc(state.trackBookingError)}</div>` : ''}
        ${
          !state.trackBookingLoading && tracked
            ? `<div class="track-result-box">
                <div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;align-items:center;margin-bottom:8px;">
                  <div>
                    <span class="mono" style="font-weight:700;">${esc(tracked.booking_code)}</span>
                    <span class="badge badge-neutral" style="margin-left:6px;">${esc(tracked.sourceLabel || 'Tercatat di Sistem')}</span>
                  </div>
                  ${statusBadge(tracked.status)}
                </div>
                <div style="font-weight:700;margin-bottom:4px;">${esc(tracked.event_name || tracked.event_type)}</div>
                <div style="font-size:0.84rem;color:var(--color-text-secondary);margin-bottom:8px;">
                  Pemohon: ${esc(tracked.customer_name_masked || '-')} | Tanggal: <span class="mono">${esc(tracked.start_date)}${tracked.end_date && tracked.end_date !== tracked.start_date ? ` s/d ${esc(tracked.end_date)}` : ''}</span> | Lokasi: ${esc(tracked.venue_address)}
                </div>
                <div style="font-size:0.84rem;margin-bottom:10px;">
                  Perlengkapan: ${(tracked.items || []).length > 0 ? tracked.items.map((it) => `${esc(it.name)} (x${it.qty})`).join(', ') : 'Akan dikonfirmasi oleh Admin'}
                </div>
                <a class="btn btn-secondary" href="${esc(buildBookingWaUrl(tracked))}" target="_blank" rel="noopener noreferrer">Konfirmasi via WhatsApp</a>
              </div>`
            : ''
        }
      </div>
    </section>

    <div class="tabs-bar" role="group" aria-label="Filter pesanan pelanggan">
      <button type="button" class="tab-btn" aria-pressed="${state.customerOrderTab === 'all'}" data-cust-tab="all">Semua (${bookings.length})</button>
      <button type="button" class="tab-btn" aria-pressed="${state.customerOrderTab === 'quotation'}" data-cust-tab="quotation">Penawaran / Quotation</button>
      <button type="button" class="tab-btn" aria-pressed="${state.customerOrderTab === 'active'}" data-cust-tab="active">Pesanan Terkonfirmasi</button>
    </div>

    <div style="display:grid;gap:16px;">
      ${
        filtered.length === 0
          ? `<div class="state-box">
              <h2 style="font-size:1.1rem;margin-bottom:6px;">Belum Ada Pengajuan</h2>
              <p style="max-width:48ch;margin:0 auto 14px;color:var(--color-text-secondary);">Buat permintaan sewa baru dari katalog, masuk ke akun pelanggan untuk melihat riwayat pengajuan, atau lacak kode booking lewat kolom di atas.</p>
              <div style="display:flex;justify-content:center;gap:8px;flex-wrap:wrap;">
                <button type="button" class="btn btn-primary" data-nav="rental-request">Buat Permintaan Sewa</button>
                ${!state.authenticated ? `<button type="button" class="btn btn-secondary" data-nav="login">Masuk Akun Pelanggan</button>` : ''}
              </div>
            </div>`
          : filtered
              .map((bk) => {
                const qt = state.quotations.find((q) => q.bookingId === bk.id);
                const inv = state.invoices.find((i) => i.bookingId === bk.id);
                const invM = inv ? getInvoiceMetrics(inv) : null;
                const invPayments = inv ? state.payments.filter((p) => p.invoiceNumber === inv.number) : [];
                const pendingPay = invPayments.find((p) => p.status === 'Pending');
                const verifiedPay = invPayments.find((p) => p.status === 'Verified');

                return `
                <article class="card">
                  <div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:10px;margin-bottom:10px;">
                    <div>
                      <span class="mono" style="font-weight:700;">${esc(bk.id)}</span>
                      <h2 style="margin:4px 0 2px;font-size:1.15rem;">${esc(bk.eventName || bk.eventType)}</h2>
                      <div style="font-size:0.85rem;color:var(--color-text-secondary);">${esc(bk.startDate)}${bk.endDate && bk.endDate !== bk.startDate ? ` s/d ${esc(bk.endDate)}` : ''} | ${esc(bk.venue)} | ${esc(bk.guests)} peserta</div>
                    </div>
                    <div style="display:flex;gap:6px;align-items:flex-start;flex-wrap:wrap;">
                      ${statusBadge(bk.status)}
                      ${invM ? statusBadge(invM.paymentStatus) : ''}
                    </div>
                  </div>
                  <p style="font-size:0.875rem;margin-bottom:12px;">Perlengkapan (${(bk.items || []).length}): ${(bk.items || [])
                    .map((it) => {
                      const eq = state.equipment.find((e) => e.id === it.equipmentId || e.sku === it.sku);
                      return `${esc(it.name || eq?.name || it.equipmentId)} (x${it.qty}${it.duration > 1 ? `, ${it.duration} hr` : ''})`;
                    })
                    .join(', ') || 'Menunggu rincian Admin'}</p>
                  ${
                    invM
                      ? `<div class="spec-row" style="margin-bottom:10px;"><span>Total Tagihan / Terverifikasi / Sisa</span><span class="mono">${rp(invM.total)} / ${rp(invM.verifiedPaid)} / <strong>${rp(invM.remaining)}</strong></span></div>`
                      : ''
                  }
                  ${
                    pendingPay
                      ? `<div class="alert alert-info" style="margin-bottom:12px;">Bukti pembayaran <span class="mono">${esc(pendingPay.code)}</span> (${rp(pendingPay.amount)}, Ref: ${esc(pendingPay.reference)}) sedang menunggu verifikasi Admin. ${pendingPay.proofUrl ? `<a href="${esc(pendingPay.proofUrl)}" target="_blank" rel="noopener noreferrer">Lihat Bukti</a>` : ''}</div>`
                      : ''
                  }
                  <div style="display:flex;flex-wrap:wrap;gap:8px;">
                    <a class="btn btn-secondary" href="${esc(buildBookingWaUrl(bk))}" target="_blank" rel="noopener noreferrer">Konfirmasi WhatsApp</a>
                    ${qt ? `<button type="button" class="btn btn-secondary" data-preview-doc="quotation:${esc(qt.number)}">Lihat Quotation (${esc(qt.number)})</button>` : ''}
                    ${
                      qt && qt.status === 'Sent' && bk.status === 'Quotation Sent' && state.authenticated
                        ? `<button type="button" class="btn btn-primary" data-approve-qt="${esc(qt.number)}">Setujui Penawaran</button>`
                        : ''
                    }
                    ${inv ? `<button type="button" class="btn btn-secondary" data-preview-doc="invoice:${esc(inv.number)}">Lihat Invoice (${esc(inv.number)})</button>` : ''}
                    ${
                      inv && invM && invM.remaining > 0 && state.authenticated
                        ? `<button type="button" class="btn btn-primary" data-upload-proof="${esc(inv.number)}">Unggah Bukti Bayar</button>`
                        : ''
                    }
                    ${
                      verifiedPay
                        ? `<button type="button" class="btn btn-secondary" data-preview-doc="receipt:${esc(verifiedPay.receiptNumber || inv.number)}">Lihat Kuitansi (${esc(verifiedPay.receiptNumber)})</button>`
                        : ''
                    }
                  </div>
                </article>`;
              })
              .join('')
      }
    </div>
  `;
}

export function renderProfile() {
  if (!state.authenticated || !state.authUser) {
    return `
      <div class="state-box" style="max-width:520px;margin:24px auto;">
        <h1>Profil Akun</h1>
        <p class="page-desc">Anda belum masuk ke akun Dhanis Pro. Masuk terlebih dahulu untuk mengelola profil dan memantau riwayat pesanan akun Anda.</p>
        <div style="display:flex;justify-content:center;gap:8px;flex-wrap:wrap;margin-top:14px;">
          <button type="button" class="btn btn-primary" data-nav="login">Masuk ke Akun</button>
          <button type="button" class="btn btn-secondary" data-nav="register">Daftar Pelanggan</button>
        </div>
      </div>`;
  }
  return `
    <div style="max-width:600px;">
      <div class="page-header">
        <div>
          <h1>Profil Akun</h1>
          <p class="page-desc">Detail kontak utama yang dipakai untuk permintaan sewa dan dokumen penawaran resmi.</p>
        </div>
      </div>
      <form id="profile-form" class="card">
        <div class="form-group">
          <label for="prof-email" class="form-label">Email Terdaftar</label>
          <input id="prof-email" class="form-control mono" value="${esc(state.authUser.email)}" disabled>
        </div>
        <div class="form-group">
          <label for="prof-name" class="form-label">Nama Lengkap</label>
          <input id="prof-name" class="form-control" value="${esc(state.reqDraft.customerName || state.authUser.full_name)}" required>
        </div>
        <div class="form-group">
          <label for="prof-wa" class="form-label">Nomor WhatsApp</label>
          <input id="prof-wa" class="form-control" value="${esc(state.reqDraft.whatsapp || state.authUser.phone)}" required>
        </div>
        <div class="form-group">
          <label for="prof-role" class="form-label">Hak Akses Akun</label>
          <input id="prof-role" class="form-control mono" value="${esc(state.role.toUpperCase())}" disabled>
        </div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;">
          <button type="submit" class="btn btn-primary">Simpan Perubahan Kontak</button>
          <button type="button" class="btn btn-danger" id="logout-btn" data-action="server-logout">Keluar (Logout)</button>
        </div>
      </form>
    </div>`;
}

export async function trackBookingLive(codeRaw, waRaw, renderApp) {
  const code = String(codeRaw || '').trim().toUpperCase();
  const waDigits = String(waRaw || '').replace(/\D+/g, '');
  state.trackQueryCode = code;
  state.trackQueryWa = waDigits;
  state.trackBookingError = '';
  state.trackedBooking = null;

  if (!code || waDigits.length < 4) {
    state.trackBookingError = 'Masukkan kode booking dan minimal 4 digit terakhir nomor WhatsApp pemohon.';
    renderApp();
    return;
  }

  state.trackBookingLoading = true;
  renderApp();

  if (hasLocalPhpApi()) {
    try {
      const res = await fetch(`./api/v1/bookings/track?code=${encodeURIComponent(code)}&wa=${encodeURIComponent(waDigits)}`, {
        headers: { Accept: 'application/json' }
      });
      const payload = await res.json().catch(() => null);
      if (res.ok && payload?.data) {
        state.trackedBooking = { ...payload.data, sourceLabel: 'Data Resmi Dhanis Pro' };
        state.trackBookingLoading = false;
        renderApp();
        return;
      }
      if (res.status === 404 || res.status === 422 || res.status === 429) {
        state.trackBookingError = payload?.error?.message || 'Kode booking atau nomor WhatsApp tidak ditemukan.';
        state.trackBookingLoading = false;
        renderApp();
        return;
      }
    } catch {
      // Fallback cleanly to local session records.
    }
  }

  const found = state.customerBookings.find((b) => {
    const bCode = String(b.id || '').toUpperCase();
    const bDigits = String(b.whatsapp || '').replace(/\D+/g, '');
    const checkLen = Math.min(waDigits.length, bDigits.length);
    return bCode === code && checkLen >= 4 && bDigits.slice(-checkLen) === waDigits.slice(-checkLen);
  });

  if (found) {
    state.trackedBooking = {
      booking_code: found.id,
      customer_name_masked: found.customerName,
      event_type: found.eventType,
      event_name: found.eventName || found.eventType,
      start_date: found.startDate,
      end_date: found.endDate || found.startDate,
      venue_address: found.venue,
      status: found.status,
      sourceLabel: 'Data Sesi Browser Lokal',
      items: (found.items || []).map((it) => {
        const eq = state.equipment.find((e) => e.id === it.equipmentId);
        return { name: it.name || (eq ? eq.name : it.equipmentId), qty: it.qty, duration: it.duration || 1 };
      })
    };
  } else {
    state.trackBookingError = 'Kode booking atau nomor WhatsApp tidak cocok dengan data yang tersedia.';
  }
  state.trackBookingLoading = false;
  renderApp();
}
