// backend/src/routes/walletRoutes.js
const express = require('express');
const walletController = require('../controllers/walletController');
const { requireAuth } = require('../../customer-identity/index');
const { requireFinancialAvailability } = require('../../../shared/http/financialMaintenance');

function createWalletRouter({ processBookingNotification }) {
  const router = express.Router();

  // App requests must belong to the currently authenticated customer.
  router.get('/', requireAuth, requireFinancialAvailability, walletController.getWallet);
  router.get('/transactions', requireAuth, requireFinancialAvailability, walletController.getTransactions);
  router.post('/topups', requireAuth, requireFinancialAvailability, walletController.createTopup);
  router.get('/topups/:orderId', requireAuth, requireFinancialAvailability, walletController.getTopupStatus);

  // PayHere -> backend (server-to-server, NO user auth)
  router.post(
    '/payhere/notify',
    express.urlencoded({ extended: false }),
    walletController.createPayhereNotify(processBookingNotification)
  );

  return router;
}

module.exports = { createWalletRouter };
