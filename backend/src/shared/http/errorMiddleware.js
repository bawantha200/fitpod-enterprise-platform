const { databaseUnavailableResponseError, isDatabaseUnavailableError } = require('../db/databaseLifecycle');

const publicFailures = {
  WALLET_INACTIVE: 'Wallet is inactive.',
  WALLET_POLICY_UNAVAILABLE: 'Wallet policy unavailable.',
  BOOKING_NOT_READY: 'Booking setup is temporarily unavailable. Keep your selection and try again later.',
  BOOKING_PRICE_UNAVAILABLE: 'Pricing is unavailable for this time. Try another time or contact support.',
  DATABASE_UNAVAILABLE: 'Database temporarily unavailable. Please try again.',
  PAYHERE_UNAVAILABLE: 'PayHere is temporarily unavailable. Please try again later.',
  PAYHERE_CHECKOUT_PAUSED: 'PayHere Sandbox checkout is temporarily paused.',
};

const errorMiddleware = (err, req, res, next) => {
  if (res.headersSent) return next(err);
  const isPayloadTooLarge = err.type === "entity.too.large";
  const databaseUnavailable = !isPayloadTooLarge && !err.statusCode && isDatabaseUnavailableError(err);
  const responseError = databaseUnavailable ? databaseUnavailableResponseError() : err;
  res.set('Cache-Control', 'no-store');
  res.status(isPayloadTooLarge ? 413 : (responseError.statusCode || 500));
  const code = Object.hasOwn(publicFailures, responseError.code) ? responseError.code : undefined;
  const diagnostic = { status: res.statusCode };
  if (err.operation === 'CREATE_BOOKING_HOLD') diagnostic.operation = err.operation;
  if (code) diagnostic.code = code;
  if (err.bookingCheck && /^[A-Z_]{1,40}$/.test(err.bookingCheck)) diagnostic.check = err.bookingCheck;
  if (typeof err.code === 'string' && /^(?:[0-9A-Z]{5}|ECONNRESET|ETIMEDOUT|ECONNREFUSED|ENOTFOUND)$/.test(err.code)) {
    diagnostic.cause = err.code;
  }
  console.error("Unhandled request error", diagnostic);

  res.json({
    success: false,
    ...(code && code !== 'DATABASE_UNAVAILABLE' && { code }),
    message: isPayloadTooLarge ? "Request body is too large."
      : code ? publicFailures[code]
      : res.statusCode >= 500 && (res.locals?.simpleLan || err.operation === 'CREATE_BOOKING_HOLD')
        ? 'The request could not be completed. Please try again later.'
      : (responseError.message || "Request could not be completed."),
  });
};

module.exports = errorMiddleware;
