// backend/src/routes/walletRoutes.js
const express = require('express');
const walletController = require('../controllers/walletController');
const { requireAuth } = require('../../customer-identity/index');

function createWalletRouter({ processBookingNotification }) {
  const router = express.Router();

  // App requests must belong to the currently authenticated customer.
  router.get('/', requireAuth, walletController.getWallet);
  router.get('/transactions', requireAuth, walletController.getTransactions);
  router.post('/topups', requireAuth, walletController.createTopup);
  router.get('/topups/:orderId', requireAuth, walletController.getTopupStatus);

  // PayHere -> backend (server-to-server, NO user auth)
  router.post(
    '/payhere/notify',
    express.urlencoded({ extended: false }),
    walletController.createPayhereNotify(processBookingNotification)
  );

  return router;
}

module.exports = { createWalletRouter };
