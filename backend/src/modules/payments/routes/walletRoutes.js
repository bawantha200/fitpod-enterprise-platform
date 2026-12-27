// backend/src/routes/walletRoutes.js
const express = require('express');
const walletController = require('../controllers/walletController');
const { requireCustomerAuth } = require('../../customer-identity/index');
const { requireFinancialAvailability } = require('../../../shared/http/financialMaintenance');

function createWalletRouter({ processBookingNotification }) {
  const router = express.Router();

  // App requests must belong to the currently authenticated customer.
  router.get('/', requireCustomerAuth, requireFinancialAvailability, walletController.getWallet);
  router.get('/transactions', requireCustomerAuth, requireFinancialAvailability, walletController.getTransactions);
  router.post('/topups', requireCustomerAuth, requireFinancialAvailability, walletController.createTopup);
  router.get('/topups/:orderId', requireCustomerAuth, requireFinancialAvailability, walletController.getTopupStatus);

  // PayHere -> backend (server-to-server, NO user auth)
  router.post(
    '/payhere/notify',
    express.urlencoded({ extended: false }),
    walletController.createPayhereNotify(processBookingNotification)
  );

  return router;
}

module.exports = { createWalletRouter };
