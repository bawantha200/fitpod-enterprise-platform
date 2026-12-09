const errorMiddleware = (err, req, res, next) => {
  console.error(err.stack);

  const isPayloadTooLarge = err?.type === "entity.too.large";
  const statusCode = isPayloadTooLarge ? 413 : (err.statusCode || 500);

  res.status(statusCode).json({
    success: false,
    message: isPayloadTooLarge ? "Request body is too large." : (err.message || "Internal Server Error"),
  });
};

module.exports = errorMiddleware;
