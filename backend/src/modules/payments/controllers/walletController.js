// backend/src/controllers/walletController.js
const pool = require('../../../shared/db/db'); // path eka oyage folder ekata anuwa check karanna
const walletRepository = require('../repositories/walletRepository');
const payhere = require('../services/payhereService');
const requireCanonicalPaymentEmail = require('../services/requireCanonicalPaymentEmail');
const { holdPayhereNotification } = require('../services/holdPayhereNotification');
const { financialMaintenanceEnabled } = require('../../../shared/http/financialMaintenance');

const MAX_TOPUP = 1000000; // sanity limit, change as you like

/**
 * User id eken DB eke user details ganna.
 * Wallet identity must come from the verified JWT middleware.
 */
const getUser = async (req) => {
  const userId = req.user?.id;
  if (!userId) {
    const err = new Error('Authentication required');
    err.status = 401;
    throw err;
  }

  const result = await pool.query(
    `SELECT u.id, u.name, u.email, cp.phone
     FROM users u
     LEFT JOIN customer_profiles cp ON cp.user_id = u.id
     WHERE u.id = $1 AND u.deleted_at IS NULL`,
    [userId]
  );

  if (result.rows.length === 0) {
    const err = new Error('User not found');
    err.status = 404;
    throw err;
  }

  const u = result.rows[0];
  const [firstName, ...rest] = (u.name || '').trim().split(' ');

  return {
    id: u.id,
    firstName: firstName || 'Customer',
    lastName: rest.join(' ') || '-',
    email: u.email,
    phone: u.phone || '',
    // address / city columns DB eke thiyenawa nam SELECT ekata damma e values use karanna
    address: 'Colombo',
    city: 'Colombo',
  };
};

/**
 * GET /api/wallet
 * Wallet screen eke balance eka.
 */
const getWallet = async (req, res, next) => {
  try {
    const user = await getUser(req);
    const balance = await walletRepository.getBalance(user.id);
    return res.json({ success: true, data: { balance, currency: 'LKR' } });
  } catch (error) {
    return next(error);
  }
};

/**
 * GET /api/wallet/transactions?limit=20
 */
const getTransactions = async (req, res, next) => {
  try {
    const user = await getUser(req);
    const requestedLimit = Number.parseInt(req.query.limit, 10) || 20;
    const limit = Math.min(Math.max(requestedLimit, 1), 100);
    const transactions = await walletRepository.getTransactions(user.id, limit);
    return res.json({ success: true, data: { transactions } });
  } catch (error) {
    return next(error);
  }
};

/**
 * POST /api/wallet/topups   body: { amount, platform? }
 * Creates a pending top-up and returns what the app needs for PayHere.
 */
const createTopup = async (req, res, next) => {
  try {
    const amount = Number(req.body?.amount);

    if (!Number.isFinite(amount) || amount <= 0 || amount > MAX_TOPUP ||
        Number(amount.toFixed(2)) !== amount) {
      return res
        .status(400)
        .json({ success: false, message: 'Invalid top-up amount.' });
    }

    const user = await getUser(req);
    requireCanonicalPaymentEmail(user.email);
    const config = payhere.getConfig();
    const isWeb = req.body?.platform === 'web';
    const simpleLan = res.locals?.simpleLan === true;
    let notifyUrl = config.notifyUrl;
    if (simpleLan) {
      if (isWeb) return res.status(400).json({ success: false, message: 'Use mobile checkout on Simple LAN.' });
      notifyUrl = payhere.requireSandboxCallback({
        sandbox: config.sandbox,
        notifyUrl: await res.locals.getPayhereNotifyUrl?.(),
      });
      user.phone = payhere.requireSandboxPhone(user.phone);
    }
    const merchantSecret = isWeb
      ? config.webMerchantSecret
      : config.merchantSecret;

    if (!config.merchantId || !merchantSecret || !notifyUrl) {
      return res.status(503).json({
        success: false,
        message: isWeb
          ? 'PayHere web is not configured. Set PAYHERE_WEB_MERCHANT_SECRET on the backend.'
          : 'PayHere is not configured on the backend.',
      });
    }

    const orderId = payhere.generateOrderId(isWeb ? 'WB' : 'WT');

    const topup = await walletRepository.createTopup({
      orderId,
      userId: user.id,
      amount,
      currency: 'LKR',
      simpleLan,
    });
    if (topup?.orderId && topup.orderId !== orderId) {
      return res.status(200).json({ success: true, data: {
        status: 'pending', orderId: topup.orderId, amount: topup.amount,
      } });
    }

    const data = {
      orderId,
      merchantId: config.merchantId,
      notifyUrl,
      sandbox: config.sandbox,
      amount: payhere.formatAmount(amount),
      currency: 'LKR',
      items: 'FitPod wallet top-up',
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      phone: user.phone,
      address: user.address,
      city: user.city,
      country: 'Sri Lanka',
    };

    // hash eka web ekatath mobile ekatath ona
    data.hash = payhere.generateCheckoutHash({
      merchantId: config.merchantId,
      merchantSecret,
      orderId,
      amount,
      currency: 'LKR',
    });

    if (isWeb) {
      data.checkoutUrl = config.sandbox
        ? 'https://sandbox.payhere.lk/pay/checkout'
        : 'https://www.payhere.lk/pay/checkout';
    }

    return res.status(201).json({
      success: true,
      data,
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * GET /api/wallet/topups/:orderId
 * The app polls this after PayHere says "completed".
 */
const getTopupStatus = async (req, res, next) => {
  try {
    const user = await getUser(req);
    if (res.locals?.simpleLan && req.params.orderId === 'pending') {
      const { rows: [profile] } = await pool.query('SELECT id FROM customer_profiles WHERE user_id = $1', [user.id]);
      const pending = profile && await walletRepository.findPendingTopup(profile.id);
      return res.json({ success: true, data: pending
        ? { status: 'pending', orderId: pending.orderId, amount: pending.amount }
        : null });
    }
    const topup = await walletRepository.findTopupByOrderId(req.params.orderId);

    if (!topup || String(topup.userId) !== String(user.id)) {
      return res
        .status(404)
        .json({ success: false, message: 'Top-up not found.' });
    }

    const balance = await walletRepository.getBalance(user.id);

    return res.json({
      success: true,
      data: {
        orderId: topup.orderId,
        status: topup.status,
        amount: topup.amount,
        newBalance: topup.status === 'paid' ? balance : null,
      },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * POST /api/wallet/payhere/notify
 * Called by PayHere's servers (form-urlencoded). NOT called by the app.
 * Me ekata user id one na.
 */
const createPayhereNotify = (processBookingNotification) => async function payhereNotify(req, res, next) {
  try {
    const body = req.body || {};
    if (financialMaintenanceEnabled()) return await holdPayhereNotification(body, res, ['TOPUP', 'BOOKING']);

    if (!payhere.verifyNotification(body)) {
      console.warn('PayHere notify: invalid signature');
      return res.status(400).send('Invalid signature');
    }

    const statusCode = Number(body.status_code);
    const bookingPayment = await pool.query(
      `SELECT 1 FROM payments
        WHERE merchant_order_id = $1 AND payment_type = 'BOOKING' AND payment_gateway = 'PAYHERE'`,
      [body.order_id]
    );
    if (bookingPayment.rowCount) {
      const result = await processBookingNotification({
        orderId: body.order_id,
        amount: body.payhere_amount,
        currency: body.payhere_currency,
        // Preserve the Wallet callback's no-op for unrecognized statuses.
        statusCode: [2, -1, -2, -3].includes(statusCode) ? statusCode : 0,
        paymentId: body.payment_id,
      });
      if (result.outcome === 'amount_mismatch') return res.status(400).send('Amount mismatch');
      if (result.outcome === 'unknown_order') return res.status(404).send('Unknown order');
      return res.status(200).send('OK');
    }

    const topup = await walletRepository.findTopupByOrderId(body.order_id);

    if (!topup) {
      return res.status(404).send('Unknown order');
    }

    // Amount + currency must match what WE created
    if (
      Number(body.payhere_amount) !== Number(topup.amount) ||
      body.payhere_currency !== topup.currency
    ) {
      console.warn('PayHere notify: amount mismatch');
      return res.status(400).send('Amount mismatch');
    }

    if (statusCode === 2) {
      await walletRepository.markTopupPaid({
        orderId: topup.orderId,
        paymentId: body.payment_id,
      });
    } else if (statusCode === -1) {
      await walletRepository.markTopupStatus({
        orderId: topup.orderId,
        status: 'cancelled',
      });
    } else if (statusCode === -2 || statusCode === -3) {
      await walletRepository.markTopupStatus({
        orderId: topup.orderId,
        status: 'failed',
      });
    }
    // statusCode 0 = pending -> do nothing yet

    return res.status(200).send('OK');
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  getWallet,
  getTransactions,
  createTopup,
  getTopupStatus,
  createPayhereNotify,
};
