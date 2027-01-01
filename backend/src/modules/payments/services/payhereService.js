// backend/src/services/payhereService.js
const crypto = require('crypto');
const SANDBOX_NOTIFY_PATH = '/api/wallet/payhere/notify';

const md5Upper = (text) =>
  crypto.createHash('md5').update(String(text)).digest('hex').toUpperCase();

const getConfig = () => {
  const publicBaseUrl = String(process.env.PUBLIC_BASE_URL || '').replace(/\/+$/, '');
  const notifyUrl = String(process.env.PAYHERE_NOTIFY_URL
    || (publicBaseUrl ? `${publicBaseUrl}${SANDBOX_NOTIFY_PATH}` : '')).trim().replace(/\/+$/, '');
  return {
    merchantId: process.env.PAYHERE_MERCHANT_ID,
    merchantSecret: process.env.PAYHERE_MERCHANT_SECRET,
    // PayHere issues a separate merchant secret for each approved web domain/app.
    webMerchantSecret: process.env.PAYHERE_WEB_MERCHANT_SECRET,
    sandbox: String(process.env.PAYHERE_SANDBOX).toLowerCase() !== 'false',
    notifyUrl,
  };
};

function requireCheckoutOpen(config) {
  if (config.sandbox && process.env.PAYHERE_SANDBOX_CHECKOUT_PAUSED === 'true') {
    throw Object.assign(new Error('PayHere Sandbox checkout is temporarily paused.'), {
      statusCode: 503, code: 'PAYHERE_CHECKOUT_PAUSED',
    });
  }
}

function requireSandboxCallback(config) {
  const url = typeof config.notifyUrl === 'string' ? URL.parse(config.notifyUrl) : null;
  if (config.sandbox !== true || url?.protocol !== 'https:' || url.username || url.password ||
      url.pathname !== SANDBOX_NOTIFY_PATH || url.search || url.hash) {
    throw Object.assign(new Error('PayHere is temporarily unavailable. Please try again later.'), {
      statusCode: 503, code: 'PAYHERE_UNAVAILABLE',
    });
  }
  return url.href;
}

function requireSandboxPhone(phone) {
  const number = typeof phone === 'string' ? phone.trim().replace(/[ ()-]/g, '') : '';
  // Keep legacy Sri Lankan local numbers and the international profile format.
  if (!/^(?:0\d{9}|\+[1-9]\d{6,14})$/.test(number)) {
    throw Object.assign(new Error('Add a valid phone number to your profile before using PayHere.'), { statusCode: 400 });
  }
  return number;
}

// Order ids look like: WT-261114-A3F9C1
const generateOrderId = (prefix = 'WT') => {
  const now = new Date();
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();

  return `${prefix}-${yy}${mm}${dd}-${rand}`;
};

// PayHere wants "2000.00"
const formatAmount = (amount) => Number(amount).toFixed(2);

// PayHere Checkout API hash. Keep the merchant secret on the server.
const generateCheckoutHash = ({ merchantId, merchantSecret, orderId, amount, currency }) =>
  md5Upper(
    `${merchantId}${orderId}${formatAmount(amount)}${currency}${md5Upper(merchantSecret)}`
  );

/**
 * Verifies the notification PayHere sends to notify_url:
 * md5sig = UPPER( md5( merchant_id + order_id + payhere_amount +
 *                      payhere_currency + status_code + UPPER(md5(merchant_secret)) ) )
 */
const verifyNotification = (body = {}) => {
  const { merchantId, merchantSecret, webMerchantSecret } = getConfig();

  const {
    merchant_id,
    order_id,
    payhere_amount,
    payhere_currency,
    status_code,
    md5sig,
  } = body;

  const secret = /^(WB|CW|BW)-/.test(String(order_id || ''))
    ? webMerchantSecret
    : merchantSecret;

  if (!secret || !md5sig) return false;
  if (String(merchant_id) !== String(merchantId)) return false;

  const local = md5Upper(
    `${merchant_id}${order_id}${payhere_amount}${payhere_currency}${status_code}${md5Upper(
      secret
    )}`
  );

  const a = Buffer.from(local);
  const b = Buffer.from(String(md5sig).toUpperCase());

  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

module.exports = {
  SANDBOX_NOTIFY_PATH,
  getConfig,
  requireCheckoutOpen,
  requireSandboxCallback,
  requireSandboxPhone,
  generateOrderId,
  formatAmount,
  generateCheckoutHash,
  verifyNotification,
};
