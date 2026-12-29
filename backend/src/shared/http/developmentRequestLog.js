"use strict";

// Only fixed labels and bounded numbers may cross the protected launcher pipe.
const paths = ["/api/auth/login", "/api/auth/me", "/api/auth/logout", "/api/auth/google",
  "/api/auth/google/nonce", "/api/auth/google/link", "/api/health"];
const methods = ["GET", "POST", "OPTIONS", "PATCH", "DELETE", "PUT", "HEAD"];
const causes = new Map([
  ["42501", "db_permission_42501"], ["42P01", "db_table"], ["42703", "db_column"],
  ["28P01", "db_auth"], ["ETIMEDOUT", "timeout"], ["ECONNREFUSED", "db_connection"],
  ["ENOTFOUND", "dns"], ["ECONNRESET", "connection_reset"],
]);
const pattern = new RegExp(
  "^HTTP request (" + [...methods, "OTHER"].join("|") + ") (" + [...paths, "other"].join("|") +
  ") [1-5][0-9]{2} [0-9]{1,9}ms (none|rejected|internal|" + [...causes.values()].join("|") + ")$"
);

function requestLine(req, res, elapsed) {
  const path = req.originalUrl.split("?")[0];
  const method = methods.includes(req.method) ? req.method : "OTHER";
  const route = paths.includes(path) ? path : "other";
  const cause = causes.get(res.authFailureCode) ||
    (res.statusCode >= 500 ? "internal" : res.statusCode >= 400 ? "rejected" : "none");
  return "HTTP request " + method + " " + route + " " + res.statusCode + " " + Math.round(elapsed) + "ms " + cause;
}

module.exports = { requestLine, isRequestLine: line => pattern.test(line) };
