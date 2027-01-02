const express = require('express');
const { networkInterfaces } = require('node:os');
const { privateIPv4 } = require('../../../scripts/lan-development.cjs');

function validMobileHost(host, interfaces = networkInterfaces()) {
  if (host === '127.0.0.1') return true;
  return privateIPv4(host)
    && Object.values(interfaces).flat().some(item =>
      item?.family === 'IPv4' && !item.internal && item.address === host);
}

// Forward only Customer operations. The main app still owns authentication,
// validation and rate limits. Provider callbacks stay off both mobile listeners.
function createCustomerApi(app, { lan = false, simpleLan = false, simpleSubnet, getPayhereNotifyUrl, isPayhereReady } = {}) {
  const mobile = express();
  mobile.use((_req, res, next) => {
    res.locals.customerAuthOnly = true;
    res.locals.simpleLan = simpleLan;
    if (simpleLan) res.locals.getPayhereNotifyUrl = getPayhereNotifyUrl;
    next();
  });
  if (lan) {
    mobile.disable('x-powered-by');
    mobile.use((req, res, next) => {
      if (simpleLan && (!simpleSubnet(req.socket.remoteAddress) ||
          req.headers.host !== `${req.socket.localAddress}:${req.socket.localPort}` || req.headers.origin)) {
        return res.sendStatus(403);
      }
      // Only accept origin-form paths. Keep forwarded identity and method overrides off this listener.
      if (!/^\/api\/[a-zA-Z0-9_./-]+$/.test(req.path) || !req.url.startsWith('/api/') ||
          /(?:^|\/)\.{1,2}(?:\/|$)/.test(req.path)) return res.sendStatus(404);
      for (const name of Object.keys(req.headers)) {
        if (name === 'forwarded' || name.startsWith('x-forwarded-') || name === 'x-http-method-override') {
          delete req.headers[name];
        }
      }
      next();
    });
    mobile.get('/api/health', (_req, res) => {
      if (simpleLan) {
        res.set('X-FitPod-LAN-Mode', 'simple');
        res.set('X-FitPod-PayHere', isPayhereReady?.() ? 'ready' : 'unavailable');
      }
      res.set('Cache-Control', 'no-store').json({ success: true });
    });
  }
  mobile.get([
    '/api/auth/me', '/api/pods', '/api/banners/active',
    '/api/website-contents', '/api/website-contents/:key',
    '/api/chatbot/settings',
    '/api/cafe/menu', '/api/cafe/categories', '/api/cafe/orders/:id',
    '/api/wallet', '/api/wallet/transactions', '/api/wallet/topups/:id',
    '/api/bookings/:id/access', '/api/bookings/:id/access/history', '/api/bookings/:id', '/api/bookings/:id/payhere-status',
    '/api/group-bookings/:id', '/api/group-bookings/invitations/:id',
    '/api/friends', '/api/friends/search', '/api/friends/received', '/api/friends/sent',
  ], app);
  mobile.post([
    '/api/auth/register', '/api/auth/login', '/api/auth/logout',
    '/api/auth/google', '/api/auth/google/link', '/api/auth/google/nonce',
    '/api/chatbot/age-confirmation/sessions', '/api/chatbot/age-confirmation/sessions/:sessionId/confirm',
    '/api/chatbot/messages',
    '/api/cafe/orders', '/api/cafe/orders/:id/payment', '/api/cafe/orders/:id/cancel', '/api/wallet/topups', '/api/bookings',
    '/api/bookings/:id/access', '/api/bookings/:id/pay-wallet', '/api/bookings/:id/cancel',
    '/api/bookings/:id/cancel-paid', '/api/bookings/:id/payhere',
    '/api/group-bookings', '/api/group-bookings/friends/eligibility',
    '/api/group-bookings/:id/invitations/respond',
    '/api/group-bookings/:id/invitations/:invitationId/cancel',
    '/api/group-bookings/:id/cancel', '/api/friends/request/:id',
  ], app);
  mobile.put(['/api/friends/:id/accept', '/api/friends/:id/reject'], app);
  mobile.delete(['/api/chatbot/age-confirmation/sessions/:sessionId', '/api/friends/:id/cancel', '/api/friends/:id/remove'], app);
  mobile.use((_req, res) => res.sendStatus(404));
  return mobile;
}

module.exports = { validMobileHost, createCustomerApi, createUsbCustomerApi: createCustomerApi };
