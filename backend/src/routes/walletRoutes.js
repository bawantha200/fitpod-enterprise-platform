// backend/src/routes/walletRoutes.js
const express = require('express');
const walletController = require('../controllers/walletController');
const fixedUser = require('../middleware/fixedUser'); // TEMPORARY

const router = express.Router();

// App -> backend (TEMP: fixed user; replace fixedUser with authMiddleware later)
router.get('/', fixedUser, walletController.getWallet);
router.get('/transactions', fixedUser, walletController.getTransactions);
router.post('/topups', fixedUser, walletController.createTopup);
router.get('/topups/:orderId', fixedUser, walletController.getTopupStatus);

// PayHere -> backend (server-to-server, NO user auth)
router.post(
  '/payhere/notify',
  express.urlencoded({ extended: false }),
  walletController.payhereNotify
);

module.exports = router;