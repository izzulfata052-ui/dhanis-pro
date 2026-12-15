import { jsonErr } from './_lib/auth.mjs';
import * as ops from './_lib/ops.mjs';
import { handleAiChat, handleAiStream, handleAiReset } from './_lib/ai.mjs';

export const config = {
  api: {
    bodyParser: false,
  },
};

function ensureResHelpers(res) {
  if (typeof res.status !== 'function') {
    res.status = (code) => {
      res.statusCode = code;
      return res;
    };
  }
}

export default async function handler(req, res) {
  ensureResHelpers(res);
  const method = String(req.method || 'GET').toUpperCase();
  const parsedUrl = new URL(req.url || '/', 'https://dhanis-pro.vercel.app');
  const sp = parsedUrl.searchParams;

  let route = String(sp.get('route') || '').trim();
  if (!route) {
    const m = parsedUrl.pathname.match(/\/api\/v1(\/.*)?$/);
    route = m ? m[1] || '/' : '/';
  }
  if (!route.startsWith('/')) route = `/${route}`;
  route = route.replace(/\/+$/, '') || '/';

  try {
    let m;
    if (method === 'GET' && (route === '/' || route === '/health')) return await ops.handleHealth(req, res);
    if (method === 'GET' && route === '/auth/me') return await ops.handleAuthMe(req, res);
    if (method === 'POST' && route === '/auth/login') return await ops.handleLogin(req, res);
    if (method === 'POST' && route === '/auth/register') return await ops.handleRegister(req, res);
    if (method === 'POST' && route === '/auth/logout') return await ops.handleLogout(req, res);
    if (method === 'POST' && route === '/auth/change-password') return await ops.handleChangePassword(req, res);
    if (method === 'GET' && route === '/auth/my-bookings') return await ops.handleMyBookings(req, res);

    if (method === 'GET' && route === '/categories') return await ops.handleCategories(req, res);
    if (method === 'GET' && route === '/products') return await ops.handleProducts(req, res, sp);
    if (method === 'GET' && (m = route.match(/^\/products\/([A-Za-z0-9_-]+)$/))) return await ops.handleProductDetail(req, res, decodeURIComponent(m[1]));
    if (method === 'GET' && route === '/portfolio') return await ops.handlePublicPortfolio(req, res);
    if (method === 'GET' && (m = route.match(/^\/files\/([A-Za-z0-9._-]+)$/))) return await ops.handleServePublicFile(req, res, decodeURIComponent(m[1]));
    if (method === 'GET' && route === '/inventory/availability') return await ops.handleAvailability(req, res, sp);
    if (method === 'GET' && route === '/bookings/track') return await ops.handleTrackBooking(req, res, sp);
    if (method === 'GET' && route === '/bookings') return await ops.handleListBookings(req, res);
    if (method === 'POST' && route === '/bookings') return await ops.handlePublicCreateBooking(req, res);

    if (method === 'GET' && route === '/internal/workspace') return await ops.handleInternalWorkspace(req, res, sp);

    if (method === 'POST' && route === '/quotations') return await ops.handleCreateQuotation(req, res);
    if (method === 'POST' && (m = route.match(/^\/quotations\/([A-Za-z0-9_-]+)\/approve$/))) return await ops.handleApproveQuotation(req, res, decodeURIComponent(m[1]));

    if (method === 'POST' && route === '/rental-orders') return await ops.handleCreateRentalOrder(req, res);
    if (method === 'PATCH' && (m = route.match(/^\/rental-orders\/([A-Za-z0-9_-]+)\/prep$/))) return await ops.handleUpdatePrep(req, res, decodeURIComponent(m[1]));
    if (method === 'POST' && (m = route.match(/^\/rental-orders\/([A-Za-z0-9_-]+)\/dispatch$/))) return await ops.handleDispatchOrder(req, res, decodeURIComponent(m[1]));
    if (method === 'POST' && (m = route.match(/^\/rental-orders\/([A-Za-z0-9_-]+)\/return$/))) return await ops.handleReturnOrder(req, res, decodeURIComponent(m[1]));
    if (method === 'POST' && (m = route.match(/^\/rental-orders\/([A-Za-z0-9_-]+)\/schedule$/))) return await ops.handleSaveOrderSchedule(req, res, decodeURIComponent(m[1]));

    if (method === 'POST' && (m = route.match(/^\/maintenance\/([A-Za-z0-9_-]+)\/resolve$/))) return await ops.handleResolveMaintenance(req, res, decodeURIComponent(m[1]));

    if (method === 'POST' && route === '/admin/bookings') return await ops.handleAdminCreateBooking(req, res);
    if (method === 'PATCH' && (m = route.match(/^\/admin\/bookings\/([A-Za-z0-9_-]+)$/))) return await ops.handleAdminUpdateBooking(req, res, decodeURIComponent(m[1]));
    if (method === 'POST' && (m = route.match(/^\/admin\/bookings\/([A-Za-z0-9_-]+)\/cancel$/))) return await ops.handleAdminCancelBooking(req, res, decodeURIComponent(m[1]));

    if (method === 'POST' && route === '/invoices') return await ops.handleCreateInvoice(req, res);
    if (method === 'POST' && route === '/payments/proof') return await ops.handleUploadPaymentProof(req, res);
    if (method === 'GET' && (m = route.match(/^\/payments\/([A-Za-z0-9_-]+)\/proof$/))) return await ops.handleServePaymentProof(req, res, decodeURIComponent(m[1]));
    if (method === 'POST' && (m = route.match(/^\/payments\/([A-Za-z0-9_-]+)\/reject$/))) return await ops.handleRejectPayment(req, res, decodeURIComponent(m[1]));
    if (method === 'POST' && route === '/payments') return await ops.handleVerifyPayment(req, res);

    if (method === 'GET' && route === '/admin/equipment') return await ops.handleAdminEquipmentList(req, res);
    if (method === 'POST' && route === '/admin/equipment') return await ops.handleAdminEquipmentCreate(req, res);
    if (method === 'POST' && (m = route.match(/^\/admin\/equipment\/([A-Za-z0-9_-]+)\/photo$/))) return await ops.handleAdminEquipmentPhoto(req, res, decodeURIComponent(m[1]));
    if (method === 'PATCH' && (m = route.match(/^\/admin\/equipment\/([A-Za-z0-9_-]+)$/))) return await ops.handleAdminEquipmentPatch(req, res, decodeURIComponent(m[1]));
    if (method === 'DELETE' && (m = route.match(/^\/admin\/equipment\/([A-Za-z0-9_-]+)$/))) return await ops.handleAdminEquipmentDelete(req, res, decodeURIComponent(m[1]));

    if (method === 'POST' && route === '/admin/portfolio') return await ops.handleAdminCreatePortfolio(req, res);
    if (method === 'DELETE' && (m = route.match(/^\/admin\/portfolio\/([A-Za-z0-9_-]+)$/))) return await ops.handleAdminDeletePortfolio(req, res, decodeURIComponent(m[1]));

    if (method === 'GET' && route === '/owner/users') return await ops.handleOwnerUsersList(req, res);
    if (method === 'POST' && route === '/owner/users') return await ops.handleOwnerCreateUser(req, res);
    if (method === 'POST' && (m = route.match(/^\/owner\/users\/([A-Za-z0-9_-]+)\/reset-password$/))) return await ops.handleOwnerResetPassword(req, res, decodeURIComponent(m[1]));
    if (method === 'PATCH' && (m = route.match(/^\/owner\/users\/([A-Za-z0-9_-]+)$/))) return await ops.handleOwnerUserPatch(req, res, decodeURIComponent(m[1]));
    if (method === 'GET' && route === '/owner/audit-logs') return await ops.handleOwnerAuditLogs(req, res);

    if (method === 'POST' && route === '/ai/chat') return await handleAiChat(req, res);
    if (method === 'POST' && route === '/ai/stream') return await handleAiStream(req, res);
    if (method === 'POST' && route === '/ai/reset') return await handleAiReset(req, res);

    return jsonErr(res, 'ROUTE_NOT_FOUND', `Endpoint ${method} /api/v1${route} tidak ditemukan.`, 404);
  } catch (err) {
    const status = Number(err?.status) >= 400 && Number(err?.status) < 600 ? Number(err.status) : 500;
    const code = err?.code || 'INTERNAL_SERVER_ERROR';
    const msg = status < 500 ? err.message : 'Terjadi kesalahan internal server.';
    if (status >= 500) console.error('[API_ERROR]', code, err?.message || err);
    return jsonErr(res, code, msg, status, err?.details ?? null);
  }
}
