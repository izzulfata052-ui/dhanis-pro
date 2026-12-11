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
  apiPatchOwnerUser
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
      <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;">
        <a href="../" class="btn btn-secondary">Buka Website Publik</a>
        <button type="button" class="btn btn-danger" data-action="server-logout">Keluar Sesi (${esc(state.role.toUpperCase())})</button>
      </div>
    `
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
  state.aiInternalState = 'Menghubungkan Gemini AI Internal...';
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
          state.aiInternalState = d?.statusLabel || 'Gemini Live Stream + MariaDB';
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
