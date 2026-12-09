const errorMiddleware = (err, req, res, next) => {
  res.status(err.statusCode || 500);
  console.error("Unhandled request error", { status: res.statusCode });

  res.json({
    success: false,
    message: isPayloadTooLarge ? "Request body is too large." : (err.message || "Internal Server Error"),
  });
};

module.exports = errorMiddleware;
