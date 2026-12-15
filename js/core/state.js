import {
  COMPANY_INFO,
  INITIAL_CLIENT_REVIEWS,
  INITIAL_EQUIPMENT,
  PORTFOLIO_ITEMS
} from '../data.js';
import { loadStoredJson, saveStoredJson, daysBetweenInclusive, todayISO } from './utils.js';

export const STORAGE_PREFS_KEY = 'dhanis_pro_prefs_v1';
export const STORAGE_SESSION_KEY = 'dhanis_pro_session_v1';

const storedPrefs = loadStoredJson(STORAGE_PREFS_KEY, {});
const storedSession = loadStoredJson(STORAGE_SESSION_KEY, {});
const initialTheme = storedPrefs.theme === 'dark' ? 'dark' : 'light';

const defaultReqDraft = {
  customerName: '',
  organization: '',
  whatsapp: '',
  eventType: 'Pengajian / Acara Komunitas',
  eventName: '',
  startDate: '2026-12-28',
  endDate: '2026-12-28',
  eventTime: '08:00 - 14:00 WIB',
  venue: '',
  venueType: 'Outdoor',
  guests: 300,
  powerWatt: 5500,
  notes: '',
  items: []
};

const hydratedReqDraft =
  storedSession.reqDraft && typeof storedSession.reqDraft === 'object'
    ? {
        ...defaultReqDraft,
        ...storedSession.reqDraft,
        endDate: storedSession.reqDraft.endDate || storedSession.reqDraft.startDate || defaultReqDraft.endDate,
        items: Array.isArray(storedSession.reqDraft.items) ? storedSession.reqDraft.items : []
      }
    : defaultReqDraft;

export const state = {
  theme: initialTheme,
  role: 'customer',
  authenticated: false,
  authUser: null,
  csrfToken: '',
  authHydrated: false,
  workspaceLoaded: false,
  workspaceLoading: false,
  workspaceError: '',
  authSubmitting: false,
  postLoginRoute: null,
  aiCustomerLoading: false,
  aiInternalLoading: false,
  sidebarCollapsed: false,
  route: 'home',
  routeParam: null,
  catalogQuery: '',
  catalogCategory: 'all',
  catalogSort: 'default',
  blogQuery: '',
  blogCategory: 'all',
  heroSelectedNeeds: [],
  marqueePaused: false,
  portfolioCategory: 'all',
  mapZoom: COMPANY_INFO.mapsDefaultZoom,
  mapInteractive: true,
  detailPhotoIdx: 0,
  detailAvailDate: '2026-12-28',
  detailAvailResult: null,
  detailAvailLoading: false,
  estimator: {
    eventType: 'Wedding',
    audience: 'medium',
    venueType: 'Outdoor',
    days: 1,
    addons: ['lighting']
  },
  clientReviews: structuredClone(INITIAL_CLIENT_REVIEWS),
  customerOrderTab: 'all',
  customerBookings: Array.isArray(storedSession.customerBookings) ? storedSession.customerBookings : [],
  trackedBooking: null,
  trackBookingError: '',
  trackBookingLoading: false,
  trackQueryCode: '',
  trackQueryWa: '',
  bookingFilter: 'all',
  bookingViewMode: 'list',
  reqStep: 1,
  reqSubmitting: false,
  reqDraft: hydratedReqDraft,
  aiCustomerState: 'Idle',
  aiCustomerMessages: [
    {
      sender: 'ai',
      text: 'Halo, saya asisten konsultasi Dhanis Production. Silakan ceritakan jenis acara, perkiraan tamu, lokasi (indoor atau outdoor), dan tanggalnya supaya saya bantu pilihkan set perlengkapan yang sesuai.',
      sources: [{ id: 'KB-PROFILE', title: 'Profil Layanan soundsystemjogja.id' }],
      recommendations: [],
      escalate: false,
      draftContext: null
    }
  ],
  aiInternalBookingId: '',
  aiInternalState: 'Idle',
  aiInternalMessages: [
    {
      sender: 'ai',
      text: 'Workspace AI Internal aktif untuk peran Admin, Staff, dan Owner. Pilih nomor permintaan di panel kanan untuk merangkum kebutuhan, memeriksa ketersediaan tanggal, atau meninjau panduan gudang.',
      sources: [],
      actionBookingId: null
    }
  ],
  availCheckDate: '2026-12-20',
  availCheckEquipId: 'line-array-system',
  equipment: structuredClone(INITIAL_EQUIPMENT),
  // Operational records are hydrated strictly from MariaDB (/api/v1/internal/workspace & /api/v1/auth/my-bookings).
  bookings: [],
  calendarBookings: [],
  quotations: [],
  rentalOrders: [],
  eventSchedules: [],
  staffList: [],
  invoices: [],
  payments: [],
  maintenanceRecords: [],
  customers: [],
  cmsPortfolio: [],
  portfolioItems: structuredClone(PORTFOLIO_ITEMS),
  auditLogs: [],
  users: [],
  workspaceQuery: '',
  workspaceDateFrom: '',
  workspaceDateTo: '',
  workspacePage: 1,
  workspaceLimit: 25,
  workspaceMeta: null,
  calendarMonth: todayISO().slice(0, 7),
  calendarSelectedDate: todayISO()
};

export function persistPreferences() {
  saveStoredJson(STORAGE_PREFS_KEY, { theme: state.theme });
}

export function persistCustomerSession() {
  saveStoredJson(STORAGE_SESSION_KEY, {
    reqDraft: state.reqDraft,
    customerBookings: state.customerBookings.slice(0, 20)
  });
}

export function calcItemsSubtotal(items) {
  if (!Array.isArray(items)) return 0;
  return items.reduce((sum, it) => {
    const eq = state.equipment.find((e) => e.id === it.equipmentId || e.sku === it.sku);
    const price = Number(it.unitPrice || eq?.unitPrice || 0);
    return sum + price * Number(it.qty || 0) * Number(it.duration || 1);
  }, 0);
}

export function getInvoiceMetrics(inv) {
  if (!inv) {
    return { itemSub: 0, addFee: 0, discount: 0, total: 0, dpRequired: 0, verifiedPaid: 0, remaining: 0, paymentStatus: 'Unpaid' };
  }
  const ro = state.rentalOrders.find((r) => r.orderNumber === inv.orderNumber || r.number === inv.orderNumber);
  const bk = state.bookings.find((b) => b.id === inv.bookingId) || state.customerBookings.find((b) => b.id === inv.bookingId);

  const itemSub = ro && ro.subtotal > 0 ? Number(ro.subtotal) : bk ? calcItemsSubtotal(bk.items) : Number(inv.totalAmount || 0);
  const addFee = ro ? Number(ro.additionalFeesTotal || ro.additionalFee || 0) : 0;
  const discount = ro ? Number(ro.discount || 0) : 0;
  const total = inv.totalAmount !== undefined ? Number(inv.totalAmount) : Math.max(0, itemSub + addFee - discount);
  const dpRequired = inv.dpRequired !== undefined ? Number(inv.dpRequired) : Math.round(total * 0.4);

  const relatedVerified = state.payments
    .filter((p) => p.invoiceNumber === inv.number && p.status === 'Verified')
    .reduce((s, p) => s + Number(p.amount || 0), 0);
  const verifiedPaid = inv.verifiedPaid !== undefined ? Math.max(Number(inv.verifiedPaid), relatedVerified) : relatedVerified;
  const remaining = inv.remainingAmount !== undefined && relatedVerified === Number(inv.verifiedPaid || 0)
    ? Number(inv.remainingAmount)
    : Math.max(0, total - verifiedPaid);
  let paymentStatus = inv.paymentStatus || 'Unpaid';
  if (verifiedPaid > 0 && remaining > 0.01) paymentStatus = 'Partially Paid';
  if (total > 0 && remaining <= 0.01) paymentStatus = 'Paid';

  return { itemSub, addFee, discount, total, dpRequired, verifiedPaid, remaining, paymentStatus };
}

export function addItemToDraft(eqId) {
  const days = daysBetweenInclusive(state.reqDraft.startDate, state.reqDraft.endDate);
  const existing = state.reqDraft.items.find((i) => i.equipmentId === eqId);
  if (existing) {
    existing.qty += 1;
    existing.duration = Math.max(Number(existing.duration || 1), days);
  } else {
    state.reqDraft.items.push({ equipmentId: eqId, qty: 1, duration: days });
  }
  persistCustomerSession();
  return state.equipment.find((e) => e.id === eqId);
}

export function defaultRouteForRole(role) {
  if (role === 'admin') return 'admin-dashboard';
  if (role === 'staff') return 'staff-dashboard';
  if (role === 'owner') return 'owner-dashboard';
  return 'home';
}

export function isInternalRoute(route) {
  return route.startsWith('admin-') || route.startsWith('staff-') || route.startsWith('owner-');
}

export function isRouteAllowed(route, role) {
  if (['login', 'register', 'unauthorized'].includes(route)) return true;
  if (isInternalRoute(route) && !state.authenticated) return false;
  if (route.startsWith('admin-')) return role === 'admin' || (role === 'owner' && ['admin-payments', 'admin-inventory'].includes(route));
  if (route.startsWith('staff-')) return role === 'staff' || role === 'admin';
  if (route.startsWith('owner-')) return role === 'owner' || (role === 'admin' && route === 'owner-reports');
  return true;
}

export function applyAuthenticatedUser(user, csrf) {
  state.authenticated = true;
  state.authUser = user;
  state.role = user.role || 'customer';
  if (csrf) state.csrfToken = csrf;
  if (!state.reqDraft.customerName && user.full_name) state.reqDraft.customerName = user.full_name;
  if (!state.reqDraft.whatsapp && user.phone) state.reqDraft.whatsapp = user.phone;
  if (!state.reqDraft.organization && user.organization) state.reqDraft.organization = user.organization;
}

export function clearAuthenticatedUser() {
  state.authenticated = false;
  state.authUser = null;
  state.role = 'customer';
  state.csrfToken = '';
  state.postLoginRoute = null;
  state.workspaceLoaded = false;
  state.workspaceLoading = false;
  state.workspaceError = '';
  state.bookings = [];
  state.calendarBookings = [];
  state.quotations = [];
  state.rentalOrders = [];
  state.eventSchedules = [];
  state.staffList = [];
  state.invoices = [];
  state.payments = [];
  state.maintenanceRecords = [];
  state.customers = [];
  state.cmsPortfolio = [];
  state.auditLogs = [];
  state.users = [];
  state.workspaceMeta = null;
}
