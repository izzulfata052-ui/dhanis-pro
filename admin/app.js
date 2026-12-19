import { CATEGORIES } from '../js/data.js';
import { runInternalAgent } from '../js/ai-agent.js';
import {
  esc,
  formatSafeMarkdown,
  rp,
  todayISO,
  hasLocalPhpApi
} from '../js/core/utils.js';
import {
  state,
  persistPreferences,
  getInvoiceMetrics,
  defaultRouteForRole,
  isInternalRoute,
  isRouteAllowed,
  applyAuthenticatedUser
} from '../js/core/state.js';
import {
  apiJson,
  apiStreamAi,
  hydrateInternalWorkspace,
  hydrateServerSession,
  performServerLogout,
  apiCreateQuotation,
  apiApproveQuotation,
  apiCreateRentalOrder,
  apiCreateInvoice,
  apiVerifyPayment,
  apiUpdatePrepChecklist,
  apiDispatchOrder,
  apiReturnOrder,
  apiCreateEquipment,
  apiPatchEquipment,
  apiPatchOwnerUser,
  apiCreateOwnerUser,
  apiResetOwnerUserPassword,
  apiChangeOwnPassword,
  apiCancelBooking,
  apiCreateManualBooking,
  apiUpdateBooking,
  apiResolveMaintenance,
  apiRejectPayment,
  apiUploadEquipmentPhoto,
  apiArchiveEquipment,
  apiSaveOrderSchedule,
  apiCreatePortfolioItem,
  apiDeletePortfolioItem
} from '../js/core/api.js';
import {
  showToast,
  setFieldError,
  clearFieldErrors,
  openModal,
  closeModal,
  closeDrawer,
  toggleDrawer,
  openDocumentPreview,
  openPackingListPreview,
  openCreateQuotationModal,
  dismissInitialPreloader,
  showAppLoader,
  withAppLoader
} from '../js/core/ui.js';
import {
  renderAdminDashboard,
  renderAdminBookings,
  renderAdminCatalog,
  renderAdminInventory,
  renderAdminQuotations,
  renderAdminInvoices,
  renderAdminPayments,
  renderAdminCustomers,
  renderAdminCms,
  renderAdminAI
} from './views/admin.js';
import {
  renderStaffDashboard,
  renderStaffSchedule,
  renderStaffPrep,
  renderStaffReturn
} from './views/staff.js';
import {
  renderOwnerDashboard,
  renderOwnerReports,
  renderOwnerUsers
} from './views/owner.js';

const INTERNAL_ROLES = ['admin', 'staff', 'owner'];

const ROUTE_TITLES = {
  login: 'Masuk Portal Operasional | Dhanis Pro',
  unauthorized: 'Akses Dibatasi | Portal Internal Dhanis Pro',
  'admin-dashboard': 'Dashboard Admin | Dhanis Pro',
  'admin-bookings': 'Kelola Permintaan Sewa | Dhanis Pro',
  'admin-catalog': 'Kelola Katalog | Dhanis Pro',
  'admin-inventory': 'Inventaris & Ketersediaan | Dhanis Pro',
  'admin-quotations': 'Quotation & Penawaran | Dhanis Pro',
  'admin-invoices': 'Invoice & Tagihan | Dhanis Pro',
  'admin-payments': 'Verifikasi Pembayaran | Dhanis Pro',
  'admin-customers': 'Data Pelanggan | Dhanis Pro',
  'admin-cms': 'Portofolio & Konten Publik | Dhanis Pro',
  'admin-ai': 'Dhanis AI Internal | Dhanis Pro',
  'staff-dashboard': 'Dashboard Staf Lapangan | Dhanis Pro',
  'staff-schedule': 'Jadwal Pengiriman & Loading | Dhanis Pro',
  'staff-prep': 'Checklist Persiapan Barang | Dhanis Pro',
  'staff-return': 'Pengecekan Pengembalian Unit | Dhanis Pro',
  'owner-dashboard': 'Ringkasan Eksekutif Owner | Dhanis Pro',
  'owner-reports': 'Laporan Operasional | Dhanis Pro',
  'owner-users': 'Manajemen Akun Staf | Dhanis Pro'
};

const ROUTE_LOADER_LABELS = {
  login: 'MEMUAT PORTAL INTERNAL',
  unauthorized: 'MEMERIKSA OTORISASI',
  'admin-dashboard': 'MEMUAT DASHBOARD ADMIN',
  'admin-bookings': 'MEMUAT MANAJEMEN BOOKING',
  'admin-catalog': 'MEMUAT KATALOG ADMIN',
  'admin-inventory': 'MEMUAT INVENTARIS UNIT',
  'admin-quotations': 'MEMUAT DATA QUOTATION',
  'admin-invoices': 'MEMUAT DATA INVOICE',
  'admin-payments': 'MEMUAT VERIFIKASI PEMBAYARAN',
  'admin-customers': 'MEMUAT DATA PELANGGAN',
  'admin-cms': 'MEMUAT PORTOFOLIO CMS',
  'admin-ai': 'MEMUAT DHANIS AI INTERNAL',
  'staff-dashboard': 'MEMUAT DASHBOARD STAF',
  'staff-schedule': 'MEMUAT JADWAL EVENT',
  'staff-prep': 'MEMUAT CHECKLIST PERSIAPAN',
  'staff-return': 'MEMUAT PENGEMBALIAN UNIT',
  'owner-dashboard': 'MEMUAT DASHBOARD OWNER',
  'owner-reports': 'MEMUAT LAPORAN EKSEKUTIF',
  'owner-users': 'MEMUAT MANAJEMEN PENGGUNA'
};

let appBootReady = false;
let activeRouteRelease = null;
let routeSettleTimer = null;
let detectedPublicSessionNotice = false;

state.route = 'login';

function hasInternalAccess() {
  return Boolean(state.authenticated && state.authUser && INTERNAL_ROLES.includes(state.role));
}

function getNavForInternalRole(role) {
  if (role === 'admin') {
    return {
      useSidebar: true,
      items: [],
      groups: [
        { title: 'Ringkasan', items: [{ route: 'admin-dashboard', label: 'Dashboard Admin' }] },
        {
          title: 'Katalog & Stok',
          items: [
            { route: 'admin-catalog', label: 'Katalog Produk' },
            { route: 'admin-inventory', label: 'Inventaris & Cek Tanggal' }
          ]
        },
        {
          title: 'Transaksi Penyewaan',
          items: [
            { route: 'admin-bookings', label: 'Permintaan & Booking' },
            { route: 'admin-quotations', label: 'Quotation & Daftar Alat' },
            { route: 'admin-invoices', label: 'Invoice & Nota' },
            { route: 'admin-payments', label: 'Pembayaran (DP / Lunas)' }
          ]
        },
        {
          title: 'Operasional & AI',
          items: [
            { route: 'admin-customers', label: 'Pelanggan' },
            { route: 'admin-cms', label: 'Portofolio & Konten' },
            { route: 'admin-ai', label: 'Dhanis AI Workspace' },
            { route: 'owner-reports', label: 'Laporan' }
          ]
        }
      ],
      bottom: [
        { route: 'admin-dashboard', label: 'Dashboard' },
        { route: 'admin-bookings', label: 'Booking' },
        { route: 'admin-payments', label: 'Bayar' },
        { route: 'admin-ai', label: 'AI Staf' }
      ]
    };
  }
  if (role === 'staff') {
    return {
      useSidebar: false,
      groups: [],
      items: [
        { route: 'staff-dashboard', label: 'Tugas Operasional' },
        { route: 'staff-schedule', label: 'Jadwal Event' },
        { route: 'staff-prep', label: 'Persiapan & Keluar' },
        { route: 'staff-return', label: 'Kembali & Kondisi' }
      ],
      bottom: [
        { route: 'staff-dashboard', label: 'Tugas' },
        { route: 'staff-schedule', label: 'Jadwal' },
        { route: 'staff-prep', label: 'Persiapan' },
        { route: 'staff-return', label: 'Kembali' }
      ]
    };
  }
  return {
    useSidebar: true,
    items: [],
    groups: [
      {
        title: 'Pemantauan',
        items: [
          { route: 'owner-dashboard', label: 'Executive Dashboard' },
          { route: 'admin-payments', label: 'Transaksi & Pembayaran' },
          { route: 'admin-inventory', label: 'Monitoring Inventaris' }
        ]
      },
      {
        title: 'Laporan & Tata Kelola',
        items: [
          { route: 'owner-reports', label: 'Laporan & Ekspor' },
          { route: 'owner-users', label: 'Manajemen Pengguna' }
        ]
      }
    ],
    bottom: [
      { route: 'owner-dashboard', label: 'Executive' },
      { route: 'admin-payments', label: 'Transaksi' },
      { route: 'admin-inventory', label: 'Inventaris' },
      { route: 'owner-reports', label: 'Laporan' }
    ]
  };
}

function renderInternalLogin() {
  return `
    <div style="max-width:480px;margin:20px auto;">
      <div class="card">
        <span class="badge badge-neutral mono" style="margin-bottom:10px;">AKSES TIM INTERNAL</span>
        <h1>Masuk Portal Operasional</h1>
        <p class="page-desc" style="margin-bottom:16px;">Portal khusus Administrator, Staf Gudang/Lapangan, dan Owner Dhanis Production Yogyakarta.</p>
        ${
          detectedPublicSessionNotice
            ? `<div class="alert alert-info" style="margin-bottom:16px;">Anda sedang aktif pada sesi akun Pelanggan di website utama. Silakan masuk dengan akun Tim Internal (Admin, Staff, atau Owner) untuk membuka portal ini.</div>`
            : ''
        }
        <form id="internal-login-form" novalidate>
          <div class="form-group">
            <label for="login-email" class="form-label">Email Akun Internal</label>
            <input id="login-email" name="email" type="email" autocomplete="username" class="form-control" placeholder="admin@dhanispro.local" required>
          </div>
          <div class="form-group">
            <label for="login-password" class="form-label">Kata Sandi</label>
            <input id="login-password" name="password" type="password" autocomplete="current-password" class="form-control" placeholder="Masukkan kata sandi" required>
          </div>
          <div id="login-error" class="form-error" hidden></div>
          <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:16px;">
            <button type="submit" id="login-submit-btn" class="btn btn-primary" style="flex:1;" ${state.authSubmitting ? 'disabled' : ''}>${state.authSubmitting ? 'Memverifikasi...' : 'Masuk ke Portal Internal'}</button>
            <a href="../" class="btn btn-secondary">Website Utama</a>
          </div>
        </form>
      </div>
    </div>`;
}

function renderInternalUnauthorized() {
  return `
    <div class="state-box" style="max-width:560px;margin:24px auto;">
      <span class="badge badge-error">HTTP 403 | Akses Dibatasi</span>
      <h1>Akses Halaman Tidak Diizinkan</h1>
      <p class="page-desc">Peran akun Anda (${esc(state.role.toUpperCase())}) tidak memiliki izin membuka modul yang diminta.</p>
      <button type="button" class="btn btn-primary" data-nav="${hasInternalAccess() ? defaultRouteForRole(state.role) : 'login'}">Kembali ke Beranda Portal</button>
    </div>`;
}

function openInternalAccountModal() {
  if (!hasInternalAccess()) return;
  openModal(
    'Informasi Akun Tim Internal',
    `
      <ul class="spec-list" style="margin-bottom:16px;">
        <li class="spec-row"><span class="spec-key">Nama Lengkap</span><span>${esc(state.authUser.full_name)}</span></li>
        <li class="spec-row"><span class="spec-key">Email</span><span class="mono">${esc(state.authUser.email)}</span></li>
        <li class="spec-row"><span class="spec-key">Peran / Role</span><span class="badge badge-neutral mono">${esc(state.role.toUpperCase())}</span></li>
        <li class="spec-row"><span class="spec-key">Portal</span><span>Operasional Internal (/admin/)</span></li>
      </ul>
      <details style="margin-bottom:16px;padding:12px;border:1px solid var(--color-border);border-radius:6px;">
        <summary style="cursor:pointer;font-weight:700;">Ganti Kata Sandi Akun Saya</summary>
        <form id="change-own-pw-form" style="margin-top:12px;" novalidate>
          <div class="form-group"><label for="cp-current" class="form-label">Kata Sandi Saat Ini *</label><input id="cp-current" type="password" class="form-control" autocomplete="current-password" required></div>
          <div class="form-group"><label for="cp-new" class="form-label">Kata Sandi Baru (min 8 karakter) *</label><input id="cp-new" type="password" class="form-control" autocomplete="new-password" required></div>
          <div id="cp-error" class="form-error" hidden></div>
          <button type="submit" class="btn btn-primary" style="width:100%;">Simpan Kata Sandi Baru</button>
        </form>
      </details>
      <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;">
        <a href="../" class="btn btn-secondary">Buka Website Publik</a>
        <button type="button" class="btn btn-danger" data-action="server-logout">Keluar Sesi (${esc(state.role.toUpperCase())})</button>
      </div>
    `
  );
}

function openManualBookingModal() {
  const eqOptions = state.equipment.map((e) => `<option value="${esc(e.id)}">[${esc(e.sku)}] ${esc(e.name)}</option>`).join('');
  const d = todayISO();
  openModal(
    'Input Booking Manual (WA / Telepon / Walk-in)',
    `<form id="manual-booking-form" novalidate>
      <div class="grid-2">
        <div class="form-group"><label for="mb-source" class="form-label">Sumber Pesanan</label><select id="mb-source" class="form-control"><option value="WhatsApp">WhatsApp</option><option value="Telepon">Telepon</option><option value="Walk-in">Walk-in Gudang</option></select></div>
        <div class="form-group"><label for="mb-cust" class="form-label">Nama Klien / Panitia *</label><input id="mb-cust" class="form-control" required></div>
      </div>
      <div class="grid-2">
        <div class="form-group"><label for="mb-wa" class="form-label">No. WhatsApp (9-15 digit) *</label><input id="mb-wa" class="form-control mono" placeholder="081234567890" required></div>
        <div class="form-group"><label for="mb-org" class="form-label">Instansi / Komunitas</label><input id="mb-org" class="form-control" placeholder="Individu / Nama EO"></div>
      </div>
      <div class="grid-2">
        <div class="form-group"><label for="mb-event" class="form-label">Nama Acara *</label><input id="mb-event" class="form-control" required></div>
        <div class="form-group"><label for="mb-type" class="form-label">Jenis Acara</label><select id="mb-type" class="form-control"><option>Konser / Festival</option><option>Wedding</option><option>Korporasi / Seminar</option><option>Pengajian / Komunitas</option><option>Acara Umum</option></select></div>
      </div>
      <div class="grid-2">
        <div class="form-group"><label for="mb-start" class="form-label">Tanggal Mulai *</label><input id="mb-start" type="date" class="form-control" value="${esc(d)}" required></div>
        <div class="form-group"><label for="mb-end" class="form-label">Tanggal Selesai *</label><input id="mb-end" type="date" class="form-control" value="${esc(d)}" required></div>
      </div>
      <div class="grid-2">
        <div class="form-group"><label for="mb-venue" class="form-label">Lokasi Venue *</label><input id="mb-venue" class="form-control" required></div>
        <div class="form-group"><label for="mb-guests" class="form-label">Estimasi Tamu</label><input id="mb-guests" type="number" min="0" class="form-control mono" value="200"></div>
      </div>
      <div class="grid-2">
        <div class="form-group"><label for="mb-eq1" class="form-label">Peralatan Utama *</label><select id="mb-eq1" class="form-control">${eqOptions}</select></div>
        <div class="form-group"><label for="mb-qty1" class="form-label">Qty *</label><input id="mb-qty1" type="number" min="1" max="50" class="form-control mono" value="1"></div>
      </div>
      <div class="form-group"><label for="mb-notes" class="form-label">Catatan Teknis</label><textarea id="mb-notes" class="form-control" rows="2"></textarea></div>
      <div id="mb-error" class="form-error" hidden></div>
      <button type="submit" class="btn btn-primary" style="width:100%;">Simpan Booking Manual ke MariaDB</button>
    </form>`
  );
}

function openEditBookingModal(bkCode) {
  const bk = state.bookings.find((b) => b.id === bkCode);
  if (!bk) return;
  const firstItem = bk.items?.[0] || {};
  const eqOptions = state.equipment.map((e) => `<option value="${esc(e.id)}" ${e.id === firstItem.equipmentId ? 'selected' : ''}>[${esc(e.sku)}] ${esc(e.name)}</option>`).join('');
  openModal(
    `Ubah Detail Booking (${bk.id})`,
    `<form id="edit-booking-form" data-bk-code="${esc(bk.id)}" novalidate>
      <div class="form-group"><label for="eb-event" class="form-label">Nama Acara *</label><input id="eb-event" class="form-control" value="${esc(bk.eventName || bk.eventType)}" required></div>
      <div class="grid-2">
        <div class="form-group"><label for="eb-start" class="form-label">Tanggal Mulai *</label><input id="eb-start" type="date" class="form-control" value="${esc(bk.startDate)}" required></div>
        <div class="form-group"><label for="eb-end" class="form-label">Tanggal Selesai *</label><input id="eb-end" type="date" class="form-control" value="${esc(bk.endDate || bk.startDate)}" required></div>
      </div>
      <div class="grid-2">
        <div class="form-group"><label for="eb-venue" class="form-label">Venue *</label><input id="eb-venue" class="form-control" value="${esc(bk.venue)}" required></div>
        <div class="form-group"><label for="eb-guests" class="form-label">Estimasi Tamu</label><input id="eb-guests" type="number" min="0" class="form-control mono" value="${esc(bk.guests || 0)}"></div>
      </div>
      <div class="grid-2">
        <div class="form-group"><label for="eb-eq1" class="form-label">Item Utama</label><select id="eb-eq1" class="form-control">${eqOptions}</select></div>
        <div class="form-group"><label for="eb-qty1" class="form-label">Qty</label><input id="eb-qty1" type="number" min="1" max="50" class="form-control mono" value="${esc(firstItem.qty || 1)}"></div>
      </div>
      <div class="form-group"><label for="eb-notes" class="form-label">Catatan</label><textarea id="eb-notes" class="form-control" rows="2">${esc(bk.notes || '')}</textarea></div>
      <div id="eb-error" class="form-error" hidden></div>
      <button type="submit" class="btn btn-primary" style="width:100%;">Simpan Perubahan Booking</button>
    </form>`
  );
}

function openCancelBookingModal(bkCode) {
  const bk = state.bookings.find((b) => b.id === bkCode);
  if (!bk) return;
  openModal(
    `Tolak / Batalkan Booking (${bk.id})`,
    `<form id="cancel-booking-form" data-bk-code="${esc(bk.id)}" novalidate>
      <div class="alert alert-warning" style="margin-bottom:12px;">
        Aksi ini akan mengubah status <strong>${esc(bk.eventName || bk.eventType)}</strong>, otomatis melepas kunci stok (<code>Released</code>), dan membatalkan invoice Unpaid terkait.
      </div>
      <div class="form-group">
        <label for="cb-action" class="form-label">Jenis Aksi</label>
        <select id="cb-action" class="form-control">
          <option value="cancel">Batalkan Booking (Cancelled)</option>
          <option value="reject">Tolak Permintaan (Rejected)</option>
        </select>
      </div>
      <div class="form-group">
        <label for="cb-reason" class="form-label">Alasan (Wajib, min 5 karakter) *</label>
        <textarea id="cb-reason" class="form-control" placeholder="Contoh: Jadwal bentrok atau klien membatalkan acara." required></textarea>
      </div>
      <div id="cb-error" class="form-error" hidden></div>
      <button type="submit" class="btn btn-danger" style="width:100%;">Konfirmasi &amp; Lepas Kunci Stok</button>
    </form>`
  );
}

function openRejectPaymentModal(payCode) {
  openModal(
    `Tolak Bukti Pembayaran (${payCode})`,
    `<form id="reject-payment-form" data-pay-code="${esc(payCode)}" novalidate>
      <div class="form-group">
        <label for="rp-reason" class="form-label">Alasan Penolakan (min 5 karakter) *</label>
        <textarea id="rp-reason" class="form-control" placeholder="Contoh: Nominal tidak sesuai tagihan atau bukti transfer buram." required></textarea>
      </div>
      <div id="rp-error" class="form-error" hidden></div>
      <button type="submit" class="btn btn-danger" style="width:100%;">Tolak Bukti Transfer</button>
    </form>`
  );
}

function openEditEquipmentModal(eqId) {
  const eq = state.equipment.find((e) => e.id === eqId);
  if (!eq) return;
  openModal(
    `Edit Peralatan & Foto (${eq.sku})`,
    `<form id="edit-equipment-form" data-eq-id="${esc(eq.id)}" novalidate>
      <div class="form-group"><label for="ee-name" class="form-label">Nama Peralatan *</label><input id="ee-name" class="form-control" value="${esc(eq.name)}" required></div>
      <div class="grid-2">
        <div class="form-group"><label for="ee-brand" class="form-label">Brand</label><input id="ee-brand" class="form-control" value="${esc(eq.brand || '')}"></div>
        <div class="form-group"><label for="ee-cat" class="form-label">Kategori</label><select id="ee-cat" class="form-control">${CATEGORIES.filter((c) => c.slug !== 'all').map((c) => `<option value="${esc(c.slug)}" ${c.slug === eq.category ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
      </div>
      <div class="grid-3">
        <div class="form-group"><label for="ee-price" class="form-label">Harga (Rp)</label><input id="ee-price" type="number" min="0" class="form-control mono" value="${esc(eq.unitPrice)}"></div>
        <div class="form-group"><label for="ee-stock" class="form-label">Total Unit</label><input id="ee-stock" type="number" min="1" class="form-control mono" value="${esc(eq.totalUnits)}"></div>
        <div class="form-group"><label for="ee-buffer" class="form-label">Buffer</label><input id="ee-buffer" type="number" min="0" class="form-control mono" value="${esc(eq.bufferUnits || 0)}"></div>
      </div>
      <div class="form-group"><label for="ee-desc" class="form-label">Deskripsi Singkat</label><textarea id="ee-desc" class="form-control" rows="2">${esc(eq.shortDesc || '')}</textarea></div>
      <div class="form-group"><label style="display:flex;align-items:center;gap:8px;cursor:pointer;"><input id="ee-show-price" type="checkbox" ${eq.showPrice !== false ? 'checked' : ''}> Tampilkan harga di katalog publik</label></div>
      <div class="form-group"><label for="ee-photo" class="form-label">Unggah Foto Baru (JPG/PNG/WebP, maks 5 MB, opsional)</label><input id="ee-photo" type="file" accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" class="form-control"></div>
      <div id="ee-error" class="form-error" hidden></div>
      <button type="submit" class="btn btn-primary" style="width:100%;">Simpan Perubahan Produk</button>
    </form>`
  );
}

function openOrderScheduleModal(orderNumber) {
  const ro = state.rentalOrders.find((r) => r.orderNumber === orderNumber);
  if (!ro) return;
  const existing = (state.eventSchedules || []).filter((s) => s.orderNumber === orderNumber);
  const byType = (tp) => {
    const found = existing.find((s) => s.scheduleType === tp);
    return found?.scheduledAt ? String(found.scheduledAt).replace(' ', 'T').slice(0, 16) : '';
  };
  const currentStaff = existing.find((s) => s.leadStaffId)?.leadStaffId || '';
  const currentFleet = existing.find((s) => s.fleetVehicle)?.fleetVehicle || '';
  const currentNotes = existing.find((s) => s.notes)?.notes || '';
  const staffOpts = (state.staffList || [])
    .map((s) => `<option value="${esc(s.id)}" ${s.id === currentStaff ? 'selected' : ''}>${esc(s.fullName)} (${esc(s.jobFunction)})</option>`)
    .join('');

  openModal(
    `Atur Kru, Armada & Jadwal (${ro.orderNumber})`,
    `<form id="order-schedule-form" data-ro-no="${esc(ro.orderNumber)}" novalidate>
      <div class="grid-2">
        <div class="form-group"><label for="os-staff" class="form-label">PIC Kru Lapangan</label><select id="os-staff" class="form-control"><option value="">-- Belum Ditunjuk --</option>${staffOpts}</select></div>
        <div class="form-group"><label for="os-fleet" class="form-label">Armada / Kendaraan</label><input id="os-fleet" class="form-control" placeholder="Contoh: Gran Max Box AB-1234-XY" value="${esc(currentFleet)}"></div>
      </div>
      <div class="grid-3">
        <div class="form-group"><label for="os-loading" class="form-label">Waktu Loading</label><input id="os-loading" type="datetime-local" class="form-control" value="${esc(byType('Loading'))}"></div>
        <div class="form-group"><label for="os-checksound" class="form-label">Check Sound</label><input id="os-checksound" type="datetime-local" class="form-control" value="${esc(byType('Check Sound'))}"></div>
        <div class="form-group"><label for="os-teardown" class="form-label">Bongkaran</label><input id="os-teardown" type="datetime-local" class="form-control" value="${esc(byType('Bongkaran'))}"></div>
      </div>
      <div class="form-group"><label for="os-notes" class="form-label">Catatan Lapangan</label><textarea id="os-notes" class="form-control" rows="2">${esc(currentNotes)}</textarea></div>
      <div id="os-error" class="form-error" hidden></div>
      <button type="submit" class="btn btn-primary" style="width:100%;">Simpan Jadwal &amp; Penugasan Kru</button>
    </form>`
  );
}

function openOwnerCreateUserModal() {
  openModal(
    'Tambah Akun Tim Internal',
    `<form id="owner-create-user-form" novalidate>
      <div class="grid-2">
        <div class="form-group"><label for="oc-name" class="form-label">Nama Lengkap *</label><input id="oc-name" class="form-control" required></div>
        <div class="form-group"><label for="oc-role" class="form-label">Peran (Role) *</label><select id="oc-role" class="form-control"><option value="staff">Staff Gudang / Teknisi</option><option value="admin">Admin Operasional</option><option value="owner">Owner / Direktur</option></select></div>
      </div>
      <div class="grid-2">
        <div class="form-group"><label for="oc-email" class="form-label">Email *</label><input id="oc-email" type="email" class="form-control" required></div>
        <div class="form-group"><label for="oc-phone" class="form-label">No. WhatsApp / HP</label><input id="oc-phone" class="form-control mono"></div>
      </div>
      <div class="grid-2">
        <div class="form-group"><label for="oc-job" class="form-label">Jabatan / Divisi</label><input id="oc-job" class="form-control" placeholder="Contoh: Teknisi Sound System"></div>
        <div class="form-group"><label for="oc-pass" class="form-label">Password Awal (min 8 karakter) *</label><input id="oc-pass" type="password" class="form-control" required></div>
      </div>
      <div id="oc-error" class="form-error" hidden></div>
      <button type="submit" class="btn btn-primary" style="width:100%;">Buat Akun Tim</button>
    </form>`
  );
}

function openOwnerResetPasswordModal(userId, email) {
  openModal(
    `Reset Password (${email})`,
    `<form id="owner-reset-pw-form" data-user-id="${esc(userId)}" novalidate>
      <div class="form-group"><label for="orp-pass" class="form-label">Password Baru (min 8 karakter) *</label><input id="orp-pass" type="password" class="form-control" required></div>
      <div id="orp-error" class="form-error" hidden></div>
      <button type="submit" class="btn btn-primary" style="width:100%;">Simpan Password Baru</button>
    </form>`
  );
}

function updateDocumentTitle() {
  document.title = ROUTE_TITLES[state.route] || 'Portal Operasional Internal | Dhanis Pro';
}

function renderNavigation() {
  const shell = document.getElementById('app-shell');
  const sidebar = document.getElementById('app-sidebar');
  const bottomNav = document.getElementById('mobile-bottom-nav');
  const drawerContent = document.getElementById('mobile-drawer-content');
  const navActiveLabel = document.getElementById('nav-active-label');
  const authBtn = document.getElementById('auth-btn');
  const authLabel = document.getElementById('auth-btn-label');

  if (!hasInternalAccess()) {
    shell.classList.remove('has-sidebar', 'sidebar-collapsed');
    sidebar.innerHTML = '';
    bottomNav.innerHTML = '';
    if (navActiveLabel) navActiveLabel.textContent = 'Login Internal';
    if (authLabel) authLabel.textContent = 'Masuk';
    if (authBtn) authBtn.setAttribute('aria-label', 'Halaman masuk portal internal');
    drawerContent.innerHTML = `
      <ul class="nav-drawer-list">
        <li><a href="#login" class="nav-drawer-item" data-nav="login" aria-current="page">Masuk Portal Internal</a></li>
        <li><a href="../" class="nav-drawer-item">Kembali ke Website Utama</a></li>
      </ul>`;
    return;
  }

  const cfg = getNavForInternalRole(state.role);
  const allItems = cfg.useSidebar ? cfg.groups.flatMap((g) => g.items || []) : cfg.items;
  const activeItem = allItems.find((it) => it.route === state.route);
  if (navActiveLabel) {
    navActiveLabel.textContent = activeItem ? activeItem.label : state.role.toUpperCase();
  }

  if (authLabel) {
    authLabel.innerHTML = `<span class="auth-role-prefix">${esc(state.role.toUpperCase())}: </span>${esc(state.authUser.full_name.split(' ')[0])}`;
  }
  if (authBtn) {
    authBtn.setAttribute('aria-label', `Akun internal ${state.authUser.full_name} (${state.role.toUpperCase()})`);
  }

  if (cfg.useSidebar) {
    shell.classList.add('has-sidebar');
    shell.classList.toggle('sidebar-collapsed', state.sidebarCollapsed);

    const groupsHtml = cfg.groups
      .map(
        (g) => `
      <div>
        <div class="sidebar-group-label">${esc(g.title)}</div>
        <ul class="sidebar-list">
          ${g.items
            .map(
              (it) => `
            <li>
              <button type="button" class="sidebar-item" data-nav="${it.route}" ${state.route === it.route ? 'aria-current="page"' : ''} aria-label="${esc(it.label)}">
                <span class="mono" aria-hidden="true">${esc(it.label.slice(0, 2).toUpperCase())}</span>
                <span class="sidebar-item-label">${esc(it.label)}</span>
              </button>
            </li>`
            )
            .join('')}
        </ul>
      </div>`
      )
      .join('');

    sidebar.innerHTML = `
      <button type="button" id="sidebar-collapse-btn" class="btn btn-secondary" aria-expanded="${!state.sidebarCollapsed}" style="width:100%;">
        ${state.sidebarCollapsed ? '>>' : 'Ringkas Sidebar'}
      </button>
      ${groupsHtml}
      <button type="button" class="btn btn-danger" data-action="server-logout" style="width:100%;margin-top:8px;">Keluar Sesi (${esc(state.role.toUpperCase())})</button>
    `;

    const drawerGroupsHtml = cfg.groups
      .map(
        (g) => `
      <div class="nav-drawer-group">
        <div class="nav-drawer-group-label">${esc(g.title)}</div>
        <ul class="nav-drawer-list">
          ${g.items
            .map(
              (it) => `<li><a href="#${it.route}" class="nav-drawer-item" data-nav="${it.route}" ${state.route === it.route ? 'aria-current="page"' : ''}>${esc(it.label)}</a></li>`
            )
            .join('')}
        </ul>
      </div>`
      )
      .join('');
    drawerContent.innerHTML = `${drawerGroupsHtml}<div class="nav-drawer-footer"><button type="button" class="btn btn-danger" data-action="server-logout" style="width:100%;">Keluar Sesi (${esc(state.role.toUpperCase())})</button></div>`;
  } else {
    shell.classList.remove('has-sidebar', 'sidebar-collapsed');
    sidebar.innerHTML = '';
    drawerContent.innerHTML = `
      <ul class="nav-drawer-list">
        ${cfg.items
          .map(
            (it) => `<li><a href="#${it.route}" class="nav-drawer-item" data-nav="${it.route}" ${state.route === it.route ? 'aria-current="page"' : ''}>${esc(it.label)}</a></li>`
          )
          .join('')}
      </ul>
      <div class="nav-drawer-footer"><button type="button" class="btn btn-danger" data-action="server-logout" style="width:100%;">Keluar Sesi (${esc(state.role.toUpperCase())})</button></div>`;
  }

  bottomNav.innerHTML = cfg.bottom
    .map(
      (it) => `<button type="button" class="bottom-nav-item" data-nav="${it.route}" ${state.route === it.route ? 'aria-current="page"' : ''}><span>${esc(it.label)}</span></button>`
    )
    .join('');
}

function navigate(route, param = null, syncHash = true) {
  closeDrawer(true);
  closeModal(true);
  const prevRoute = state.route;
  const requested = String(route || '').trim() || (hasInternalAccess() ? defaultRouteForRole(state.role) : 'login');

  if (!hasInternalAccess()) {
    state.postLoginRoute = isInternalRoute(requested) ? requested : null;
    state.route = 'login';
    state.routeParam = null;
    if (state.authHydrated && requested !== 'login') {
      showToast('Masuk dengan akun internal terotorisasi untuk membuka halaman ini.');
    }
  } else if (requested === 'login') {
    state.route = defaultRouteForRole(state.role);
    state.routeParam = null;
  } else if (!isInternalRoute(requested) || !isRouteAllowed(requested, state.role)) {
    state.route = requested === 'unauthorized' ? 'unauthorized' : isInternalRoute(requested) ? 'unauthorized' : defaultRouteForRole(state.role);
    state.routeParam = param;
  } else {
    state.route = requested;
    state.routeParam = param;
  }

  const shouldTransitionLoad = appBootReady && state.route !== prevRoute;
  if (shouldTransitionLoad) {
    if (routeSettleTimer) {
      window.clearTimeout(routeSettleTimer);
      routeSettleTimer = null;
    }
    if (activeRouteRelease) {
      activeRouteRelease();
      activeRouteRelease = null;
    }
    activeRouteRelease = showAppLoader(
      ROUTE_LOADER_LABELS[state.route] || 'MEMUAT PORTAL INTERNAL',
      { mode: 'route', delayMs: 0, minShowMs: 320, maxShowMs: 2200 }
    );
  }

  if (syncHash) {
    const nextHash = `#${state.route}`;
    if (window.location.hash !== nextHash) {
      window.history.replaceState(null, '', nextHash);
    }
  }

  renderApp();
  const main = document.getElementById('main-content');
  if (appBootReady && main) main.focus({ preventScroll: true });
  window.scrollTo({ top: 0, behavior: 'auto' });

  if (shouldTransitionLoad && activeRouteRelease) {
    const releaseRef = activeRouteRelease;
    routeSettleTimer = window.setTimeout(() => {
      routeSettleTimer = null;
      if (activeRouteRelease === releaseRef) activeRouteRelease = null;
      releaseRef();
    }, 40);
  }
}

function renderApp() {
  updateDocumentTitle();
  renderNavigation();
  const main = document.getElementById('main-content');
  const routeMap = {
    login: renderInternalLogin,
    unauthorized: renderInternalUnauthorized,
    'admin-dashboard': renderAdminDashboard,
    'admin-bookings': renderAdminBookings,
    'admin-catalog': renderAdminCatalog,
    'admin-inventory': renderAdminInventory,
    'admin-quotations': renderAdminQuotations,
    'admin-invoices': renderAdminInvoices,
    'admin-payments': renderAdminPayments,
    'admin-customers': renderAdminCustomers,
    'admin-cms': renderAdminCms,
    'admin-ai': renderAdminAI,
    'staff-dashboard': renderStaffDashboard,
    'staff-schedule': renderStaffSchedule,
    'staff-prep': renderStaffPrep,
    'staff-return': renderStaffReturn,
    'owner-dashboard': renderOwnerDashboard,
    'owner-reports': renderOwnerReports,
    'owner-users': renderOwnerUsers
  };
  const fn = hasInternalAccess() ? routeMap[state.route] || routeMap[defaultRouteForRole(state.role)] : renderInternalLogin;
  main.innerHTML = `<div class="route-fade-in">${fn()}</div>`;
  bindViewEvents();
}

async function executeInternalChat(text) {
  if (state.aiInternalLoading) return;
  state.aiInternalMessages.push({ sender: 'user', text });
  const aiMsg = {
    sender: 'ai',
    text: '',
    sources: [],
    actionBookingId: null,
    streaming: true
  };
  state.aiInternalMessages.push(aiMsg);
  const aiIdx = state.aiInternalMessages.length - 1;
  state.aiInternalLoading = true;
  state.aiInternalState = 'Menghubungkan ke daftar paket resmi...';
  renderApp();

  const scrollChat = () => {
    const box = document.getElementById('internal-chat-messages');
    if (box) box.scrollTop = box.scrollHeight;
  };
  scrollChat();

  if (hasLocalPhpApi() && hasInternalAccess()) {
    try {
      await apiStreamAi({
        scope: 'internal',
        message: text,
        bookingCode: state.aiInternalBookingId,
        onDelta: (d) => {
          if (!d?.text) return;
          aiMsg.text += d.text;
          const bubble = document.querySelector(`#internal-chat-messages [data-int-msg-idx="${aiIdx}"] .chat-msg-content`);
          if (bubble) {
            bubble.innerHTML = `${formatSafeMarkdown(aiMsg.text)}<span class="chat-stream-cursor" aria-hidden="true"></span>`;
            scrollChat();
          }
        },
        onDone: (d) => {
          aiMsg.streaming = false;
          if (d?.reply) aiMsg.text = d.reply;
          aiMsg.sources = Array.isArray(d?.sources) ? d.sources : [];
          aiMsg.actionBookingId = d?.actionBookingId || null;
          state.aiInternalState = d?.statusLabel || 'Tersambung Ke Katalog Resmi';
        }
      });
      aiMsg.streaming = false;
      state.aiInternalLoading = false;
      renderApp();
      scrollChat();
      return;
    } catch {
      // Fallback cleanly to local deterministic internal agent.
    }
  }

  const res = runInternalAgent(text, state, state.aiInternalBookingId);
  aiMsg.streaming = false;
  aiMsg.text = res.reply;
  aiMsg.sources = res.sources;
  aiMsg.actionBookingId = res.actionBookingId;
  state.aiInternalLoading = false;
  state.aiInternalState = res.statusLabel;
  renderApp();
  scrollChat();
}

function bindViewEvents() {
  document.getElementById('internal-login-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (state.authSubmitting) return;
    const emailEl = document.getElementById('login-email');
    const passEl = document.getElementById('login-password');
    const email = emailEl.value.trim();
    const pass = passEl.value;
    const err = document.getElementById('login-error');
    clearFieldErrors(e.target, err);
    const invalidFields = [];
    if (!email.includes('@')) invalidFields.push(emailEl);
    if (pass.length < 6) invalidFields.push(passEl);
    if (invalidFields.length > 0) {
      setFieldError(err, 'Masukkan alamat email internal valid dan kata sandi akun Anda.', invalidFields);
      return;
    }
    if (!hasLocalPhpApi()) {
      setFieldError(err, 'Autentikasi Portal Internal memerlukan server Apache + PHP + MariaDB yang aktif.');
      return;
    }

    state.authSubmitting = true;
    const submitBtn = document.getElementById('login-submit-btn');
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Memverifikasi...';
    }
    const releaseLoginLoader = showAppLoader('MEMVERIFIKASI AKUN INTERNAL', { mode: 'action', delayMs: 0, minShowMs: 360 });
    try {
      const res = await apiJson('/auth/login', {
        method: 'POST',
        body: { email, password: pass, portal: 'internal' }
      });
      state.authSubmitting = false;
      if (!res.ok || !res.data?.user || !INTERNAL_ROLES.includes(res.data.user.role)) {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Masuk ke Portal Internal';
        }
        setFieldError(err, res.error?.message || 'Kredensial internal tidak valid atau bukan akun tim internal.', [emailEl, passEl]);
        return;
      }
      detectedPublicSessionNotice = false;
      applyAuthenticatedUser(res.data.user, res.data.csrf_token || '');
      await hydrateInternalWorkspace(null);
      showToast(`Selamat datang, ${res.data.user.full_name} (${res.data.user.role.toUpperCase()}).`);
      const targetRoute =
        state.postLoginRoute && isInternalRoute(state.postLoginRoute) && isRouteAllowed(state.postLoginRoute, state.role)
          ? state.postLoginRoute
          : defaultRouteForRole(state.role);
      state.postLoginRoute = null;
      navigate(targetRoute);
    } catch {
      state.authSubmitting = false;
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Masuk ke Portal Internal';
      }
      setFieldError(err, 'Tidak dapat menghubungi server autentikasi.');
    } finally {
      releaseLoginLoader();
    }
  });

  document.getElementById('internal-ai-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const inp = document.getElementById('internal-ai-input');
    const txt = inp.value.trim();
    if (!txt) return;
    inp.value = '';
    executeInternalChat(txt);
  });

  document.getElementById('internal-bk-select')?.addEventListener('change', (e) => {
    state.aiInternalBookingId = e.target.value;
  });

  document.getElementById('avail-equip')?.addEventListener('change', (e) => {
    state.availCheckEquipId = e.target.value;
    renderApp();
  });

  document.getElementById('avail-date')?.addEventListener('change', (e) => {
    state.availCheckDate = e.target.value;
    renderApp();
  });

  document.getElementById('open-add-equip-btn')?.addEventListener('click', () => {
    openModal(
      'Tambah Peralatan Katalog (MariaDB)',
      `<form id="add-equip-form" novalidate>
        <div class="form-group"><label for="ae-sku" class="form-label">Kode SKU *</label><input id="ae-sku" class="form-control mono" placeholder="Contoh: SS-MON-15" required></div>
        <div class="form-group"><label for="ae-name" class="form-label">Nama Peralatan *</label><input id="ae-name" class="form-control" placeholder="Nama unit atau paket" required></div>
        <div class="form-group"><label for="ae-cat" class="form-label">Kategori</label><select id="ae-cat" class="form-control">${CATEGORIES.filter((c) => c.slug !== 'all').map((c) => `<option value="${esc(c.slug)}">${esc(c.name)}</option>`).join('')}</select></div>
        <div class="grid-2">
          <div class="form-group"><label for="ae-price" class="form-label">Harga Indikatif (Rp) *</label><input id="ae-price" type="number" min="1000" class="form-control mono" value="500000" required></div>
          <div class="form-group"><label for="ae-stock" class="form-label">Total Unit *</label><input id="ae-stock" type="number" min="1" class="form-control mono" value="2" required></div>
        </div>
        <div id="ae-error" class="form-error" hidden></div>
        <button type="submit" class="btn btn-primary" style="width:100%;">Simpan ke MariaDB</button>
      </form>`
    );
  });

  document.getElementById('open-add-payment-btn')?.addEventListener('click', () => {
    const openInvs = state.invoices.filter((i) => getInvoiceMetrics(i).remaining > 0.01);
    if (openInvs.length === 0) {
      showToast('Seluruh invoice yang ada sudah berstatus Paid (Lunas).');
      return;
    }
    openModal(
      'Catat & Verifikasi Pembayaran (MariaDB)',
      `<form id="add-payment-form" novalidate>
        <div class="form-group">
          <label for="pay-inv" class="form-label">Pilih Invoice</label>
          <select id="pay-inv" class="form-control">
            ${openInvs.map((i) => `<option value="${esc(i.number)}">${esc(i.number)} (Sisa: ${rp(getInvoiceMetrics(i).remaining)})</option>`).join('')}
          </select>
        </div>
        <div class="grid-2">
          <div class="form-group"><label for="pay-stage" class="form-label">Tahap Pembayaran</label><select id="pay-stage" class="form-control"><option value="DP">DP (30% - 50%)</option><option value="Pelunasan">Pelunasan H-0</option><option value="Full">Lunas Sekaligus</option></select></div>
          <div class="form-group"><label for="pay-amount" class="form-label">Nominal (Rp) *</label><input id="pay-amount" type="number" min="1" class="form-control mono" required placeholder="Masukkan nominal"></div>
        </div>
        <div class="grid-2">
          <div class="form-group"><label for="pay-method" class="form-label">Metode</label><select id="pay-method" class="form-control"><option>Transfer Bank BCA</option><option>Transfer Bank Mandiri</option><option>QRIS Resmi</option><option>Tunai</option></select></div>
          <div class="form-group"><label for="pay-ref" class="form-label">Nomor Referensi *</label><input id="pay-ref" class="form-control mono" placeholder="TRF-20261203-001" required></div>
        </div>
        <div class="form-group"><label for="pay-proof-file" class="form-label">Lampiran Bukti Transfer (Opsional: JPG/PNG/WebP/PDF maks 5 MB)</label><input id="pay-proof-file" type="file" accept=".jpg,.jpeg,.png,.webp,.pdf" class="form-control"></div>
        <div id="pay-error" class="form-error" hidden></div>
        <button type="submit" class="btn btn-primary" style="width:100%;margin-top:10px;">Simpan &amp; Terbitkan Receipt</button>
      </form>`
    );
  });

  document.getElementById('toggle-booking-view')?.addEventListener('click', () => {
    state.bookingViewMode = state.bookingViewMode === 'list' ? 'calendar' : 'list';
    renderApp();
  });

  document.getElementById('open-manual-booking-btn')?.addEventListener('click', openManualBookingModal);
  document.getElementById('open-owner-create-user-btn')?.addEventListener('click', openOwnerCreateUserModal);

  document.getElementById('admin-booking-search-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = document.getElementById('admin-bk-search')?.value.trim() || '';
    const dateFrom = document.getElementById('admin-bk-from')?.value || '';
    const dateTo = document.getElementById('admin-bk-to')?.value || '';
    await withAppLoader('MEMUAT HASIL FILTER', () => hydrateInternalWorkspace(renderApp, { q, dateFrom, dateTo, page: 1 }), { mode: 'action', delayMs: 60, minShowMs: 240 });
  });

  document.getElementById('admin-bk-reset-btn')?.addEventListener('click', async () => {
    await withAppLoader('MERESET FILTER', () => hydrateInternalWorkspace(renderApp, { q: '', dateFrom: '', dateTo: '', page: 1 }), { mode: 'action', delayMs: 60, minShowMs: 240 });
  });

  document.getElementById('admin-cms-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = document.getElementById('cms-form-error');
    clearFieldErrors(e.target, err);
    const title = document.getElementById('cms-title').value.trim();
    const subtitle = document.getElementById('cms-subtitle').value.trim();
    const category = document.getElementById('cms-category').value;
    const displayOrder = document.getElementById('cms-order').value || '10';
    const photo = document.getElementById('cms-photo')?.files?.[0];
    if (!title || !subtitle || !photo) {
      setFieldError(err, 'Lengkapi judul, keterangan singkat, dan unggah file foto.');
      return;
    }
    const fd = new FormData();
    fd.append('title', title);
    fd.append('subtitle', subtitle);
    fd.append('category', category);
    fd.append('displayOrder', displayOrder);
    fd.append('photo', photo);
    const res = await withAppLoader('MENGUNGGAH DOKUMENTASI CMS', () => apiCreatePortfolioItem(fd), { mode: 'action', minShowMs: 300 });
    if (!res.ok) {
      setFieldError(err, res.error?.message || 'Gagal mengunggah dokumentasi.');
      return;
    }
    await hydrateInternalWorkspace(null);
    showToast(`Dokumentasi "${res.data?.title}" diterbitkan ke website publik.`);
    renderApp();
  });

  document.querySelectorAll('.staff-return-form').forEach((form) => {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const roNo = form.dataset.returnRo;
      const ro = state.rentalOrders.find((r) => r.orderNumber === roNo);
      if (!ro) return;
      const fd = new FormData(form);
      const conditions = (ro.items || []).map((it) => ({
        equipment_id: it.equipmentId,
        condition: String(fd.get(`cond_${it.equipmentId}`) || 'Layak Pakai')
      }));
      const res = await withAppLoader(
        'MENCATAT PENGEMBALIAN UNIT',
        () => apiReturnOrder(roNo, conditions),
        { mode: 'action', delayMs: 80, minShowMs: 300 }
      );
      if (!res.ok) {
        showToast(res.error?.message || 'Gagal mencatat pengembalian.');
        return;
      }
      await hydrateInternalWorkspace(null);
      showToast(`Pengembalian ${roNo} tersimpan di MariaDB (${res.data?.maintenanceCreated || 0} maintenance dibuat).`);
      renderApp();
    });
  });

  document.getElementById('export-csv-btn')?.addEventListener('click', () => {
    const lines = ['Invoice,Order,Acara,Total,Terverifikasi,Sisa,Status'];
    for (const inv of state.invoices) {
      const m = getInvoiceMetrics(inv);
      lines.push(`"${inv.number}","${inv.orderNumber}","${String(inv.eventName || '').replace(/"/g, '""')}",${m.total},${m.verifiedPaid},${m.remaining},"${m.paymentStatus}"`);
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `laporan-dhanis-pro-${todayISO()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Laporan CSV berhasil diunduh.');
  });
}

document.addEventListener('click', async (e) => {
  const btn = e.target.closest('button, a');
  if (!btn) return;

  if (btn.id === 'mobile-menu-btn') return toggleDrawer();
  if (btn.id === 'drawer-close-btn') return closeDrawer();
  if (btn.id === 'modal-close-btn') return closeModal();
  if (btn.id === 'print-doc-btn') return window.print();
  if (btn.id === 'sidebar-collapse-btn') {
    state.sidebarCollapsed = !state.sidebarCollapsed;
    renderNavigation();
    return;
  }
  if (btn.id === 'reset-internal-ai-btn') {
    state.aiInternalMessages = [state.aiInternalMessages[0]];
    state.aiInternalState = 'Idle';
    if (hasLocalPhpApi()) {
      apiJson('/ai/reset', {
        method: 'POST',
        body: { scope: `internal:${state.aiInternalBookingId || 'general'}` }
      }).catch(() => {});
    }
    showToast('Sesi percakapan Dhanis AI Internal dimulai ulang.');
    renderApp();
    return;
  }
  if (btn.dataset.action === 'server-logout') {
    return performServerLogout({ showToast, navigate, postLogoutRoute: 'login' });
  }
  if (btn.id === 'auth-btn') {
    if (hasInternalAccess()) {
      openInternalAccountModal();
    } else {
      navigate('login');
    }
    return;
  }
  if (btn.id === 'brand-home-link') {
    e.preventDefault();
    return navigate(hasInternalAccess() ? defaultRouteForRole(state.role) : 'login');
  }
  if (btn.id === 'theme-toggle-btn') {
    document.documentElement.classList.add('theme-switching');
    state.theme = state.theme === 'light' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', state.theme);
    syncThemeToggleUI();
    persistPreferences();
    void document.documentElement.offsetWidth;
    document.documentElement.classList.remove('theme-switching');
    return;
  }
  if (btn.dataset.nav) {
    if (btn.tagName === 'A') e.preventDefault();
    return navigate(btn.dataset.nav);
  }
  if (btn.id === 'retry-workspace-btn') {
    await withAppLoader('MEMUAT DATA OPERASIONAL', () => hydrateInternalWorkspace(renderApp), { mode: 'action', delayMs: 80, minShowMs: 300 });
    return;
  }
  if (btn.dataset.intSuggest) return executeInternalChat(btn.dataset.intSuggest);
  if (btn.dataset.bkFilter) {
    state.bookingFilter = btn.dataset.bkFilter;
    return renderApp();
  }
  if (btn.dataset.previewDoc) {
    const [kind, id] = btn.dataset.previewDoc.split(':');
    return openDocumentPreview(kind, id);
  }
  if (btn.dataset.createQt) {
    return openCreateQuotationModal(btn.dataset.createQt);
  }
  if (btn.dataset.reviseQt) {
    return openCreateQuotationModal(btn.dataset.reviseQt, { isRevision: true });
  }
  if (btn.dataset.editBooking) {
    return openEditBookingModal(btn.dataset.editBooking);
  }
  if (btn.dataset.cancelBooking) {
    return openCancelBookingModal(btn.dataset.cancelBooking);
  }
  if (btn.dataset.rejectPayCode) {
    return openRejectPaymentModal(btn.dataset.rejectPayCode);
  }
  if (btn.dataset.editEquipment) {
    return openEditEquipmentModal(btn.dataset.editEquipment);
  }
  if (btn.dataset.scheduleOrder) {
    return openOrderScheduleModal(btn.dataset.scheduleOrder);
  }
  if (btn.dataset.packingList) {
    return openPackingListPreview(btn.dataset.packingList);
  }
  if (btn.dataset.ownerResetPw) {
    return openOwnerResetPasswordModal(btn.dataset.ownerResetPw, btn.dataset.ownerResetEmail || '');
  }
  if (btn.dataset.bkPage) {
    const page = Math.max(1, Number(btn.dataset.bkPage) || 1);
    await withAppLoader('MEMUAT HALAMAN BOOKING', () => hydrateInternalWorkspace(renderApp, { page }), { mode: 'action', delayMs: 60, minShowMs: 240 });
    return;
  }
  if (btn.dataset.calStep) {
    const delta = Number(btn.dataset.calStep) || 0;
    const [y, m] = String(state.calendarMonth || todayISO().slice(0, 7)).split('-').map(Number);
    const dt = new Date(y, (m - 1) + delta, 1);
    state.calendarMonth = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
    return renderApp();
  }
  if (btn.dataset.calDay) {
    state.calendarSelectedDate = btn.dataset.calDay;
    return renderApp();
  }
  if (btn.dataset.resolveMaint) {
    const id = btn.dataset.resolveMaint;
    const res = await withAppLoader('MENYELESAIKAN SERVIS', () => apiResolveMaintenance(id, 'Selesai diperiksa oleh tim.'), { mode: 'action', minShowMs: 280 });
    if (!res.ok) {
      showToast(res.error?.message || 'Gagal menyelesaikan perawatan.');
      return;
    }
    await hydrateInternalWorkspace(null);
    showToast('Catatan servis ditandai Resolved & unit kembali siap sewa.');
    renderApp();
    return;
  }
  if (btn.dataset.archiveEquipment) {
    const eqId = btn.dataset.archiveEquipment;
    const eq = state.equipment.find((x) => x.id === eqId);
    if (!eq) return;
    if (!window.confirm(`Arsipkan peralatan ${eq.sku} (${eq.name}) dari katalog?`)) return;
    const res = await withAppLoader('MENGARSIPKAN PRODUK', () => apiArchiveEquipment(eq.id), { mode: 'action', minShowMs: 280 });
    if (!res.ok) {
      showToast(res.error?.message || 'Gagal mengarsipkan peralatan.');
      return;
    }
    await hydrateInternalWorkspace(null);
    showToast(`Peralatan ${eq.sku} berhasil diarsipkan.`);
    renderApp();
    return;
  }
  if (btn.dataset.deleteCms) {
    const id = btn.dataset.deleteCms;
    if (!window.confirm('Hapus foto dokumentasi ini dari website publik?')) return;
    const res = await withAppLoader('MENGHAPUS DOKUMENTASI', () => apiDeletePortfolioItem(id), { mode: 'action', minShowMs: 240 });
    if (!res.ok) {
      showToast(res.error?.message || 'Gagal menghapus item CMS.');
      return;
    }
    await hydrateInternalWorkspace(null);
    showToast('Dokumentasi berhasil dihapus dari website publik.');
    renderApp();
    return;
  }
  if (btn.dataset.approveQt) {
    const qtNo = btn.dataset.approveQt;
    const res = await withAppLoader(
      'MEMPROSES PERSETUJUAN QUOTATION',
      () => apiApproveQuotation(qtNo),
      { mode: 'action', delayMs: 80, minShowMs: 300 }
    );
    if (!res.ok) {
      showToast(res.error?.message || 'Gagal menyetujui Quotation.');
      return;
    }
    await hydrateInternalWorkspace(null);
    showToast(`Quotation ${qtNo} disetujui dan tersimpan di MariaDB.`);
    renderApp();
    return;
  }
  if (btn.dataset.confirmRo) {
    const bkCode = btn.dataset.confirmRo;
    const res = await withAppLoader(
      'MENGONFIRMASI PESANAN SEWA',
      () => apiCreateRentalOrder(bkCode),
      { mode: 'action', delayMs: 80, minShowMs: 300 }
    );
    if (!res.ok) {
      const conflicts = res.error?.details?.conflicts;
      const msg = Array.isArray(conflicts) && conflicts.length > 0
        ? `Stok kurang (${conflicts.map((c) => `${c.sku}: tersedia ${c.available}/${c.requested}`).join(', ')})`
        : res.error?.message || 'Gagal mengonfirmasi pesanan.';
      showToast(msg);
      return;
    }
    await hydrateInternalWorkspace(null);
    showToast(`Pesanan ${res.data?.orderNumber} dikonfirmasi dan stok dikunci (BR-005).`);
    renderApp();
    return;
  }
  if (btn.dataset.issueInv) {
    const roNo = btn.dataset.issueInv;
    const res = await withAppLoader(
      'MENERBITKAN INVOICE RESMI',
      () => apiCreateInvoice(roNo, 'DP'),
      { mode: 'action', delayMs: 80, minShowMs: 300 }
    );
    if (!res.ok) {
      showToast(res.error?.message || 'Gagal menerbitkan Invoice.');
      return;
    }
    await hydrateInternalWorkspace(null);
    showToast(`Invoice ${res.data?.number} berhasil diterbitkan di MariaDB.`);
    renderApp();
    return;
  }
  if (btn.dataset.verifyPayCode) {
    const payCode = btn.dataset.verifyPayCode;
    const res = await withAppLoader(
      'MEMVERIFIKASI PEMBAYARAN',
      () => apiVerifyPayment({ payment_code: payCode }),
      { mode: 'action', delayMs: 80, minShowMs: 300 }
    );
    if (!res.ok) {
      showToast(res.error?.message || 'Gagal memverifikasi pembayaran.');
      return;
    }
    await hydrateInternalWorkspace(null);
    showToast(`Pembayaran ${payCode} terverifikasi -> Kuitansi ${res.data?.receiptNumber} diterbitkan.`);
    renderApp();
    return;
  }
  if (btn.dataset.openAiBk) {
    state.aiInternalBookingId = btn.dataset.openAiBk;
    return navigate('admin-ai');
  }
  if (btn.dataset.togglePub) {
    const eq = state.equipment.find((x) => x.id === btn.dataset.togglePub);
    if (!eq) return;
    const nextStatus = eq.publishStatus === 'Published' ? 'Draft' : 'Published';
    const res = await withAppLoader(
      'MEMPERBARUI KATALOG',
      () => apiPatchEquipment(eq.id, { publish_status: nextStatus }),
      { mode: 'action', delayMs: 80, minShowMs: 300 }
    );
    if (!res.ok) {
      showToast(res.error?.message || 'Gagal memperbarui status katalog.');
      return;
    }
    await hydrateInternalWorkspace(null);
    showToast(`${eq.sku} diubah ke status ${nextStatus} di MariaDB.`);
    renderApp();
    return;
  }
  if (btn.dataset.dispatchRo) {
    const roNo = btn.dataset.dispatchRo;
    const ro = state.rentalOrders.find((r) => r.orderNumber === roNo);
    const checkedIds = ro ? Object.keys(ro.prepChecked || {}).filter((k) => ro.prepChecked[k]) : [];
    const res = await withAppLoader(
      'MENGONFIRMASI DISPATCH UNIT',
      () => apiDispatchOrder(roNo, checkedIds),
      { mode: 'action', delayMs: 80, minShowMs: 300 }
    );
    if (!res.ok) {
      showToast(res.error?.message || 'Gagal mengonfirmasi barang keluar.');
      return;
    }
    await hydrateInternalWorkspace(null);
    showToast(`Barang keluar dikonfirmasi untuk ${roNo} di MariaDB.`);
    renderApp();
    return;
  }
  if (btn.dataset.toggleUser) {
    const userId = btn.dataset.toggleUser;
    const nextActive = btn.dataset.userNextActive === '1';
    const res = await withAppLoader(
      'MEMPERBARUI AKUN STAF',
      () => apiPatchOwnerUser(userId, nextActive),
      { mode: 'action', delayMs: 80, minShowMs: 300 }
    );
    if (!res.ok) {
      showToast(res.error?.message || 'Gagal memperbarui status akun pengguna.');
      return;
    }
    await hydrateInternalWorkspace(null);
    showToast(`Akun ${res.data?.email} ${nextActive ? 'diaktifkan' : 'dinonaktifkan'} di MariaDB.`);
    renderApp();
  }
});

document.addEventListener('change', async (e) => {
  if (e.target.dataset.prepRo) {
    const roNo = e.target.dataset.prepRo;
    const eqId = e.target.dataset.prepEq;
    const ro = state.rentalOrders.find((r) => r.orderNumber === roNo);
    if (!ro) return;
    ro.prepChecked[eqId] = e.target.checked;
    const checkedIds = Object.keys(ro.prepChecked).filter((k) => ro.prepChecked[k]);
    renderApp();
    const res = await apiUpdatePrepChecklist(roNo, checkedIds);
    if (!res.ok) {
      showToast(res.error?.message || 'Gagal menyimpan checklist ke MariaDB.');
    }
  }
});

document.addEventListener('submit', async (e) => {
  if (e.target.id === 'create-quotation-form') {
    e.preventDefault();
    const err = document.getElementById('qt-form-error');
    clearFieldErrors(e.target, err);
    const bkCode = e.target.dataset.bkCode;
    const payload = {
      booking_code: bkCode,
      fee_label: document.getElementById('qt-fee-label').value.trim(),
      fee_amount: Number(document.getElementById('qt-fee-amount').value || 0),
      discount: Number(document.getElementById('qt-discount').value || 0),
      discount_reason: document.getElementById('qt-discount-reason').value.trim(),
      dp_percent: Number(document.getElementById('qt-dp').value || 40),
      valid_until: document.getElementById('qt-valid-until').value,
      terms_text: document.getElementById('qt-terms').value.trim()
    };
    const res = await withAppLoader(
      'MENYIMPAN QUOTATION RESMI',
      () => apiCreateQuotation(payload),
      { mode: 'action', minShowMs: 320 }
    );
    if (!res.ok) {
      setFieldError(err, res.error?.message || 'Gagal membuat Quotation.');
      return;
    }
    closeModal();
    await hydrateInternalWorkspace(null);
    showToast(`Quotation ${res.data?.number} berhasil disimpan dan dikirim.`);
    renderApp();
    return;
  }

  if (e.target.id === 'add-equip-form') {
    e.preventDefault();
    const err = document.getElementById('ae-error');
    clearFieldErrors(e.target, err);
    const res = await withAppLoader(
      'MENYIMPAN PERALATAN BARU',
      () =>
        apiCreateEquipment({
          sku: document.getElementById('ae-sku').value.trim().toUpperCase(),
          name: document.getElementById('ae-name').value.trim(),
          category: document.getElementById('ae-cat').value,
          unit_price: Number(document.getElementById('ae-price').value || 0),
          total_units: Number(document.getElementById('ae-stock').value || 1)
        }),
      { mode: 'action', minShowMs: 320 }
    );
    if (!res.ok) {
      setFieldError(err, res.error?.message || 'Gagal menyimpan peralatan baru.');
      return;
    }
    closeModal();
    await hydrateInternalWorkspace(null);
    showToast(`Peralatan ${res.data?.sku} berhasil ditambahkan ke katalog MariaDB.`);
    renderApp();
    return;
  }

  if (e.target.id === 'add-payment-form') {
    e.preventDefault();
    const invNo = document.getElementById('pay-inv').value;
    const stage = document.getElementById('pay-stage').value;
    const amountEl = document.getElementById('pay-amount');
    const amount = Number(amountEl.value || 0);
    const method = document.getElementById('pay-method').value;
    const refEl = document.getElementById('pay-ref');
    const ref = refEl.value.trim();
    const fileInput = document.getElementById('pay-proof-file');
    const err = document.getElementById('pay-error');
    clearFieldErrors(e.target, err);

    if (amount <= 0) {
      setFieldError(err, 'Nominal pembayaran harus lebih dari Rp 0.', [amountEl]);
      return;
    }
    if (!ref) {
      setFieldError(err, 'Nomor referensi bukti pembayaran wajib diisi.', [refEl]);
      return;
    }

    let payload;
    if (fileInput?.files?.[0]) {
      payload = new FormData();
      payload.append('invoice_number', invNo);
      payload.append('stage', stage);
      payload.append('amount', String(amount));
      payload.append('method', method);
      payload.append('reference_no', ref);
      payload.append('proof_file', fileInput.files[0]);
    } else {
      payload = { invoice_number: invNo, stage, amount, method, reference_no: ref };
    }

    const res = await withAppLoader(
      'MEMVERIFIKASI PEMBAYARAN',
      () => apiVerifyPayment(payload),
      { mode: 'action', minShowMs: 320 }
    );
    if (!res.ok) {
      setFieldError(err, res.error?.message || 'Gagal mencatat pembayaran.');
      return;
    }
    const rcpNo = res.data?.receiptNumber;
    closeModal();
    await hydrateInternalWorkspace(null);
    showToast(`Pembayaran ${rp(amount)} terverifikasi. Kuitansi ${rcpNo} diterbitkan.`);
    renderApp();
    if (rcpNo) openDocumentPreview('receipt', rcpNo);
    return;
  }

  if (e.target.id === 'change-own-pw-form') {
    e.preventDefault();
    const err = document.getElementById('cp-error');
    clearFieldErrors(e.target, err);
    const cur = document.getElementById('cp-current').value;
    const nxt = document.getElementById('cp-new').value;
    const res = await withAppLoader('MEMPERBARUI KATA SANDI', () => apiChangeOwnPassword(cur, nxt), { mode: 'action', minShowMs: 260 });
    if (!res.ok) {
      setFieldError(err, res.error?.message || 'Gagal mengganti kata sandi.');
      return;
    }
    closeModal();
    showToast('Kata sandi akun berhasil diperbarui.');
    return;
  }

  if (e.target.id === 'manual-booking-form') {
    e.preventDefault();
    const err = document.getElementById('mb-error');
    clearFieldErrors(e.target, err);
    const payload = {
      source: document.getElementById('mb-source').value,
      customerName: document.getElementById('mb-cust').value.trim(),
      whatsapp: document.getElementById('mb-wa').value.trim(),
      organization: document.getElementById('mb-org').value.trim() || 'Individu',
      eventName: document.getElementById('mb-event').value.trim(),
      eventType: document.getElementById('mb-type').value,
      eventStart: document.getElementById('mb-start').value,
      eventEnd: document.getElementById('mb-end').value,
      venue: document.getElementById('mb-venue').value.trim(),
      guests: Number(document.getElementById('mb-guests').value || 0),
      notes: document.getElementById('mb-notes').value.trim(),
      items: [{ equipmentId: document.getElementById('mb-eq1').value, qty: Number(document.getElementById('mb-qty1').value || 1) }]
    };
    const res = await withAppLoader('MENYIMPAN BOOKING MANUAL', () => apiCreateManualBooking(payload), { mode: 'action', minShowMs: 300 });
    if (!res.ok) {
      setFieldError(err, res.error?.message || 'Gagal menyimpan booking manual.');
      return;
    }
    closeModal();
    await hydrateInternalWorkspace(null, { page: 1 });
    showToast(`Booking manual ${res.data?.bookingCode} berhasil dicatat.`);
    renderApp();
    return;
  }

  if (e.target.id === 'edit-booking-form') {
    e.preventDefault();
    const err = document.getElementById('eb-error');
    clearFieldErrors(e.target, err);
    const bkCode = e.target.dataset.bkCode;
    const payload = {
      eventName: document.getElementById('eb-event').value.trim(),
      eventStart: document.getElementById('eb-start').value,
      eventEnd: document.getElementById('eb-end').value,
      venue: document.getElementById('eb-venue').value.trim(),
      guests: Number(document.getElementById('eb-guests').value || 0),
      notes: document.getElementById('eb-notes').value.trim(),
      items: [{ equipmentId: document.getElementById('eb-eq1').value, qty: Number(document.getElementById('eb-qty1').value || 1) }]
    };
    const res = await withAppLoader('MEMPERBARUI BOOKING', () => apiUpdateBooking(bkCode, payload), { mode: 'action', minShowMs: 280 });
    if (!res.ok) {
      setFieldError(err, res.error?.message || 'Gagal memperbarui booking.');
      return;
    }
    closeModal();
    await hydrateInternalWorkspace(null);
    showToast(`Booking ${bkCode} berhasil diperbarui.`);
    renderApp();
    return;
  }

  if (e.target.id === 'cancel-booking-form') {
    e.preventDefault();
    const err = document.getElementById('cb-error');
    clearFieldErrors(e.target, err);
    const bkCode = e.target.dataset.bkCode;
    const action = document.getElementById('cb-action').value;
    const reason = document.getElementById('cb-reason').value.trim();
    const res = await withAppLoader('MEMPROSES PEMBATALAN BOOKING', () => apiCancelBooking(bkCode, action, reason), { mode: 'action', minShowMs: 300 });
    if (!res.ok) {
      setFieldError(err, res.error?.message || 'Gagal membatalkan booking.');
      return;
    }
    closeModal();
    await hydrateInternalWorkspace(null);
    showToast(`Booking ${bkCode} diubah ke ${res.data?.status}. Kunci stok dilepas: ${res.data?.releasedLocks || 0}.`);
    renderApp();
    return;
  }

  if (e.target.id === 'reject-payment-form') {
    e.preventDefault();
    const err = document.getElementById('rp-error');
    clearFieldErrors(e.target, err);
    const payCode = e.target.dataset.payCode;
    const reason = document.getElementById('rp-reason').value.trim();
    const res = await withAppLoader('MENOLAK BUKTI PEMBAYARAN', () => apiRejectPayment(payCode, reason), { mode: 'action', minShowMs: 260 });
    if (!res.ok) {
      setFieldError(err, res.error?.message || 'Gagal menolak bukti pembayaran.');
      return;
    }
    closeModal();
    await hydrateInternalWorkspace(null);
    showToast(`Bukti pembayaran ${payCode} ditolak dengan alasan tercatat.`);
    renderApp();
    return;
  }

  if (e.target.id === 'edit-equipment-form') {
    e.preventDefault();
    const err = document.getElementById('ee-error');
    clearFieldErrors(e.target, err);
    const eqId = e.target.dataset.eqId;
    const payload = {
      name: document.getElementById('ee-name').value.trim(),
      brand: document.getElementById('ee-brand').value.trim(),
      category: document.getElementById('ee-cat').value,
      unit_price: Number(document.getElementById('ee-price').value || 0),
      total_units: Number(document.getElementById('ee-stock').value || 1),
      buffer_units: Number(document.getElementById('ee-buffer').value || 0),
      description: document.getElementById('ee-desc').value.trim(),
      show_price: Boolean(document.getElementById('ee-show-price').checked)
    };
    const photoFile = document.getElementById('ee-photo')?.files?.[0] || null;
    const res = await withAppLoader('MENYIMPAN PERUBAHAN PRODUK', () => apiPatchEquipment(eqId, payload), { mode: 'action', minShowMs: 280 });
    if (!res.ok) {
      setFieldError(err, res.error?.message || 'Gagal memperbarui produk.');
      return;
    }
    if (photoFile) {
      const upRes = await withAppLoader('MENGUNGGAH FOTO PRODUK', () => apiUploadEquipmentPhoto(eqId, photoFile), { mode: 'action', minShowMs: 280 });
      if (!upRes.ok) {
        setFieldError(err, upRes.error?.message || 'Data tersimpan, namun foto gagal diunggah.');
        return;
      }
    }
    closeModal();
    await hydrateInternalWorkspace(null);
    showToast('Data peralatan berhasil diperbarui.');
    renderApp();
    return;
  }

  if (e.target.id === 'order-schedule-form') {
    e.preventDefault();
    const err = document.getElementById('os-error');
    clearFieldErrors(e.target, err);
    const roNo = e.target.dataset.roNo;
    const payload = {
      leadStaffId: document.getElementById('os-staff').value || '',
      fleetVehicle: document.getElementById('os-fleet').value.trim(),
      loadingAt: document.getElementById('os-loading').value,
      checksoundAt: document.getElementById('os-checksound').value,
      teardownAt: document.getElementById('os-teardown').value,
      notes: document.getElementById('os-notes').value.trim()
    };
    const res = await withAppLoader('MENYIMPAN JADWAL KRU', () => apiSaveOrderSchedule(roNo, payload), { mode: 'action', minShowMs: 260 });
    if (!res.ok) {
      setFieldError(err, res.error?.message || 'Gagal menyimpan jadwal & kru.');
      return;
    }
    closeModal();
    await hydrateInternalWorkspace(null);
    showToast(`Jadwal kru & armada ${roNo} berhasil diperbarui.`);
    renderApp();
    return;
  }

  if (e.target.id === 'owner-create-user-form') {
    e.preventDefault();
    const err = document.getElementById('oc-error');
    clearFieldErrors(e.target, err);
    const payload = {
      fullName: document.getElementById('oc-name').value.trim(),
      role: document.getElementById('oc-role').value,
      email: document.getElementById('oc-email').value.trim(),
      phone: document.getElementById('oc-phone').value.trim(),
      jobFunction: document.getElementById('oc-job').value.trim(),
      password: document.getElementById('oc-pass').value
    };
    const res = await withAppLoader('MEMBUAT AKUN TIM', () => apiCreateOwnerUser(payload), { mode: 'action', minShowMs: 280 });
    if (!res.ok) {
      setFieldError(err, res.error?.message || 'Gagal membuat akun tim.');
      return;
    }
    closeModal();
    await hydrateInternalWorkspace(null);
    showToast(`Akun ${res.data?.email} (${res.data?.role}) berhasil dibuat.`);
    renderApp();
    return;
  }

  if (e.target.id === 'owner-reset-pw-form') {
    e.preventDefault();
    const err = document.getElementById('orp-error');
    clearFieldErrors(e.target, err);
    const userId = e.target.dataset.userId;
    const newPassword = document.getElementById('orp-pass').value;
    const res = await withAppLoader('MERESET PASSWORD AKUN', () => apiResetOwnerUserPassword(userId, newPassword), { mode: 'action', minShowMs: 260 });
    if (!res.ok) {
      setFieldError(err, res.error?.message || 'Gagal mereset password.');
      return;
    }
    closeModal();
    showToast(`Password akun ${res.data?.email} berhasil direset.`);
  }
});

window.addEventListener('hashchange', () => {
  const hashRoute = window.location.hash.replace(/^#/, '').trim();
  if (hashRoute && hashRoute !== state.route) {
    navigate(hashRoute, null, false);
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeModal();
    closeDrawer();
  }
});
document.getElementById('modal-backdrop')?.addEventListener('click', (e) => {
  if (e.target.id === 'modal-backdrop') closeModal();
});
document.getElementById('drawer-backdrop')?.addEventListener('click', (e) => {
  if (!e.target.closest('#mobile-drawer')) closeDrawer();
});

function syncThemeToggleUI() {
  const btn = document.getElementById('theme-toggle-btn');
  if (!btn) return;
  const isDark = state.theme === 'dark';
  btn.setAttribute('aria-pressed', isDark ? 'true' : 'false');
  const label = isDark ? 'Aktifkan Mode Terang' : 'Aktifkan Mode Gelap';
  btn.setAttribute('aria-label', label);
  btn.setAttribute('title', label);
}

document.documentElement.setAttribute('data-theme', state.theme);
syncThemeToggleUI();

const initialHash = window.location.hash.replace(/^#/, '').trim();
renderApp();

const fontsReadyPromise =
  document.fonts && document.fonts.ready
    ? Promise.race([document.fonts.ready, new Promise((resolve) => window.setTimeout(resolve, 450))])
    : Promise.resolve();

const initSessionPromise = Promise.resolve(
  hydrateServerSession(initialHash, {
    navigate,
    renderApp,
    defaultRouteForRole,
    portal: 'internal',
    onWrongPortal: () => {
      detectedPublicSessionNotice = true;
    }
  })
).catch(() => {});

initSessionPromise.finally(() => {
  appBootReady = true;
});

Promise.all([fontsReadyPromise, initSessionPromise]).finally(() => dismissInitialPreloader());
