const express = require('express');
const { networkInterfaces } = require('node:os');

function validMobileHost(host, interfaces = networkInterfaces()) {
  if (host === '127.0.0.1') return true;
  return /^(?:192\.168\.|10\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(host)
    && Object.values(interfaces).flat().some(item =>
      item?.family === 'IPv4' && !item.internal && item.address === host);
}

// Forward only Customer operations. The main app still owns authentication,
// validation and rate limits. Provider callbacks stay off the USB listener.
function createUsbCustomerApi(app) {
  const mobile = express();
  mobile.get([
    '/api/auth/me', '/api/pods', '/api/banners/active',
    '/api/website-contents', '/api/website-contents/:key',
    '/api/chatbot/settings',
    '/api/cafe/menu', '/api/cafe/categories', '/api/cafe/orders/:id',
    '/api/wallet', '/api/wallet/transactions', '/api/wallet/topups/:id',
    '/api/bookings/:id', '/api/bookings/:id/payhere-status',
    '/api/group-bookings/:id', '/api/group-bookings/invitations/:id',
    '/api/friends', '/api/friends/search', '/api/friends/received', '/api/friends/sent',
  ], app);
  mobile.post([
    '/api/auth/register', '/api/auth/login', '/api/auth/logout',
    '/api/auth/google', '/api/auth/google/link', '/api/auth/google/nonce',
    '/api/chatbot/messages',
    '/api/cafe/orders', '/api/wallet/topups', '/api/bookings',
    '/api/bookings/:id/pay-wallet', '/api/bookings/:id/cancel',
    '/api/bookings/:id/cancel-paid', '/api/bookings/:id/payhere',
    '/api/group-bookings', '/api/group-bookings/friends/eligibility',
    '/api/group-bookings/:id/invitations/respond',
    '/api/group-bookings/:id/invitations/:invitationId/cancel',
    '/api/group-bookings/:id/cancel', '/api/friends/request/:id',
  ], app);
  mobile.put(['/api/friends/:id/accept', '/api/friends/:id/reject'], app);
  mobile.delete(['/api/friends/:id/cancel', '/api/friends/:id/remove'], app);
  mobile.use((_req, res) => res.sendStatus(404));
  return mobile;
}

module.exports = { validMobileHost, createUsbCustomerApi };
