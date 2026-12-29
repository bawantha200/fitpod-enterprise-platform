const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const express = require("express");
const { requestLine, isRequestLine } = require("../src/shared/http/developmentRequestLog");

test("protected request diagnostics discard request values and reject extra fields", () => {
  const req = { method: "GET", originalUrl: "/api/auth/me?private", headers: { cookie: "private" } };
  const line = requestLine(req, { statusCode: 500, authFailureCode: "42501" }, 12.3);
  assert.equal(line, "HTTP request GET /api/auth/me 500 12ms db_permission_42501");
  assert.ok(isRequestLine(line));
  assert.ok(!isRequestLine(line + " private"));
  assert.ok(!isRequestLine(line.replace("/me", "/private")));
  req.originalUrl = "/private";
  assert.equal(requestLine(req, { statusCode: 500, authFailureCode: "private" }, 1),
    "HTTP request GET other 500 1ms internal");
});

test("customer login and session verification with isolated database responses", async t => {
  process.env.DATABASE_URL = "postgres://127.0.0.1:1/isolated";
  process.env.JWT_SECRET = randomUUID();
  process.env.JWT_EXPIRES_IN = "5m";
  const pool = require("../src/shared/db/db");
  const user = { id: randomUUID(), email: "test@example.org", name: "Test", user_type: "CUSTOMER", account_status: "ACTIVE" };
  const password = randomUUID();
  const password_hash = await require("bcryptjs").hash(password, 4);
  let revoked = false;
  let unavailable = false;
  t.mock.method(pool, "query", async (sql, [value]) => {
    if (unavailable) throw Object.assign(new Error("private"), { code: "42501" });
    if (sql.includes("revoked_auth_sessions")) return { rowCount: Number(revoked) };
    if (sql.includes("FROM customer_profiles")) return { rows: [{ id: randomUUID() }] };
    if (sql.includes("FROM users") && value === user.email) return { rows: [{ ...user, password_hash }] };
    if (sql.includes("FROM users") && value === user.id) return { rows: [user] };
    throw new Error("Unexpected query");
  });
  const app = express();
  app.locals.customerAuthOnly = true;
  app.use(express.json());
  app.use("/api/auth", require("../src/modules/customer-identity/routes/authRoutes"));
  const server = app.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await require("node:events").once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port + "/api";
  const login = await fetch(base + "/auth/login", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: user.email, password }),
  });
  assert.equal(login.status, 200);
  const { token } = (await login.json()).data;
  const me = () => fetch(base + "/auth/me", { headers: { Authorization: "Bearer " + token } });
  const result = await me();
  assert.equal(result.status, 200);
  assert.equal((await result.json()).data.id, user.id);
  revoked = true;
  assert.equal((await me()).status, 401);
  unavailable = true;
  const failure = await me();
  assert.equal(failure.status, 500);
  assert.equal((await failure.json()).message, "Failed to fetch user");
});
