// backend/src/controllers/walletController.js
const pool = require('../../../shared/db/db'); // path eka oyage folder ekata anuwa check karanna
const walletRepository = require('../repositories/walletRepository');
const lifecycle = require('../services/walletLifecycle');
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
    const enabled = lifecycle.enabled();
    if (enabled) await lifecycle.ready(pool);
    const details = await pool.query(`SELECT w.id, w.updated_at${enabled ? ', w.status, w.balance' : ''}
      FROM wallets w JOIN customer_profiles cp ON cp.id=w.customer_id WHERE cp.user_id=$1`,[user.id]);
    const wallet = details.rows[0];
    const balance = enabled
      ? (wallet?.balance != null && Number.isFinite(Number(wallet.balance)) ? Number(wallet.balance) : null)
      : await walletRepository.getBalance(user.id);
    return res.json({ success: true, data: { balance, walletId: wallet?.id, updatedAt: wallet?.updated_at, status: wallet?.status, requestKey: require('node:crypto').randomUUID(), currency: 'LKR' } });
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
    if (req.query.page === '1' || req.query.cursor) {
      const data = await require('../repositories/walletHistory').historyPage(user.id, req.query);
      return res.json({ success:true, data });
    }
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

    if (!['number','string'].includes(typeof req.body?.amount) || !/^[1-9]\d{0,6}$/.test(String(req.body.amount)) || amount < 1 || amount > MAX_TOPUP) {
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

    const requestKey = req.body.requestKey;
    if (typeof requestKey !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(requestKey)) {
      return res.status(400).json({ success:false, message:'A top-up request key is required.' });
    }

    const attempt = await walletRepository.createTopup({
      orderId: payhere.generateOrderId(isWeb ? 'WB' : 'WT'), requestKey,
      userId: user.id,
      amount,
      currency: 'LKR',
      simpleLan,
    });
    const { orderId } = attempt;
    if (attempt.replayed) {
      // Never issue another gateway handoff for an ambiguous or terminal attempt.
      return res.status(200).json({ success:true, data:{ orderId, status:attempt.status, replayed:true, amount:attempt.amount } });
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
  res.set('Cache-Control','private, no-store');
  try {
    const user = await getUser(req);
    if (res.locals?.simpleLan && req.params.orderId === 'pending') {
      const { rows: [profile] } = await pool.query('SELECT id FROM customer_profiles WHERE user_id = $1', [user.id]);
      const pending = profile && await walletRepository.findPendingTopup(profile.id);
      return res.json({ success: true, data: pending
        ? { status: 'pending', orderId: pending.orderId, amount: pending.amount }
        : null });
    }
    const { customerTopup } = require('../repositories/customerTopup');
    const data = await customerTopup(user.id, req.params.orderId);
    if (!data) return res.status(404).json({ success:false, message:'Top-up not found.' });
    return res.json({ success:true, data });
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

    if (!payhere.getConfig().merchantId ||
        !['merchant_id','order_id','payhere_amount','payhere_currency','status_code','md5sig']
          .every(field => typeof body[field] === 'string' && body[field].length > 0) ||
        !payhere.verifyNotification(body)) {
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
      if (result.outcome === 'verification_unavailable') return res.status(503).send('Verification unresolved');
      if (result.outcome === 'verification_conflict') return res.status(409).send('Verification unresolved');
      return res.status(200).send('OK');
    }

    const topup = await walletRepository.findTopupByOrderId(body.order_id);

    if (!topup) {
      return res.status(404).send('Unknown order');
    }

    const settlement = require('../services/walletSettlement');
    if (!['2','0','-1','-2','-3'].includes(body.status_code)) return res.status(400).send('Invalid status');
    if (statusCode === 2) {
      const result = await settlement.reconcile(body.order_id, body);
      if (result === 'mismatch') return res.status(400).send('Amount mismatch');
      if (result === 'settled' || result === 'review') return res.status(200).send('OK');
      return res.status(result === 'conflict' ? 409 : 503).send('Verification unresolved');
    }
    if (!settlement.amountMatches(body.payhere_amount, topup.amount) || body.payhere_currency !== 'LKR') {
      return res.status(400).send('Amount mismatch');
    }
    if (statusCode === -3) {
      const result = await walletRepository.review(topup, 'CHARGEBACK');
      if (result !== 'review') return res.status(503).send('Review unavailable');
    } else if (statusCode === -1 || statusCode === -2) {
      await walletRepository.markTopupStatus({
        orderId: topup.orderId, status: statusCode === -1 ? 'cancelled' : 'failed',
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
