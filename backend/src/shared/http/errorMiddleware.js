const errorMiddleware = (err, req, res, next) => {
  const isPayloadTooLarge = err.type === "entity.too.large";
  res.status(isPayloadTooLarge ? 413 : (err.statusCode || 500));
  console.error("Unhandled request error", { status: res.statusCode });

  res.json({
    success: false,
    message: isPayloadTooLarge ? "Request body is too large." : (err.message || "Internal Server Error"),
  });
};

module.exports = errorMiddleware;
