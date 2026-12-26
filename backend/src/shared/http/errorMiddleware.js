const { databaseUnavailableResponseError, isDatabaseUnavailableError } = require('../db/databaseLifecycle');

const errorMiddleware = (err, req, res, next) => {
  if (res.headersSent) return next(err);
  const isPayloadTooLarge = err.type === "entity.too.large";
  const databaseUnavailable = !isPayloadTooLarge && !err.statusCode && isDatabaseUnavailableError(err);
  const responseError = databaseUnavailable ? databaseUnavailableResponseError() : err;
  res.set('Cache-Control', 'no-store');
  res.status(isPayloadTooLarge ? 413 : (responseError.statusCode || 500));
  console.error("Unhandled request error", { status: res.statusCode });

  res.json({
    success: false,
    message: isPayloadTooLarge ? "Request body is too large." : (responseError.message || "Internal Server Error"),
  });
};

module.exports = errorMiddleware;
