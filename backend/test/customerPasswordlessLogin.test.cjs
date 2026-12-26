const isolation = require("./trackBIsolation.cjs");
const assert = require("node:assert/strict");
const { test } = require("node:test");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { getMe, login } = require("../src/modules/customer-identity/services/authService");

test("expired and non-customer sessions cannot open customer routes", async () => {
  const guard = require("../src/modules/customer-identity/middleware/customerAuth");
  isolation.setFakePool({ query: async () => assert.fail("invalid session reached customer data") });
  for (const [userType, expiresIn] of [["CUSTOMER", -10], ["STAFF", 600], ["ADMIN", 600]]) {
    const token = jwt.sign({ userId: "fixture-user", userType }, process.env.JWT_SECRET, { expiresIn });
    const response = { status(code) { this.code = code; return this; }, json() {} };
    await guard({ headers: { authorization: "Bearer " + token } }, response, () => assert.fail("guard passed"));
    assert.equal(response.code, 401);
  }
});

test("password login rejects missing or unusable credentials with the same response and bcrypt work", async (t) => {
  const compare = t.mock.method(bcrypt, "compare");
  for (const rows of [[], [{ password_hash: null, account_status: "ACTIVE" }],
    [{ password_hash: null, account_status: "SUSPENDED" }], [{ password_hash: "invalid", account_status: "ACTIVE" }]]) {
    isolation.setFakePool({ query: async () => ({ rows }) });
    await assert.rejects(login({ email: "customer@example.invalid", password: "fixture-password", customerOnly: true }),
      { statusCode: 401, message: "Invalid email or password" });
  }
  assert.equal(compare.mock.callCount(), 4);
  const hashes = compare.mock.calls.map(call => call.arguments[1]);
  assert.equal(new Set(hashes).size, 1);
  assert.equal(bcrypt.getRounds(hashes[0]), 10);
});

test("a customer with a password can still sign in and receives a valid customer session", async () => {
  const password = "fixture-password";
  const password_hash = await bcrypt.hash(password, 4);
  const user = { id: "fixture-user", name: "Customer", email: "customer@example.invalid", user_type: "CUSTOMER",
    account_status: "ACTIVE", password_hash };
  isolation.setFakePool({
    async query(sql) {
      if (sql.includes("FROM customer_profiles")) return { rows: [{ id: "fixture-profile" }] };
      assert.match(sql, /user_type = 'CUSTOMER'/);
      return { rows: [user] };
    },
  });
  const session = await login({ email: user.email, password, customerOnly: true });
  assert.equal(jwt.verify(session.token, process.env.JWT_SECRET).userId, user.id);
  assert.equal(session.user.profile.id, "fixture-profile");
  await assert.rejects(login({ email: user.email, password: "wrong", customerOnly: true }),
    { statusCode: 401, message: "Invalid email or password" });
  isolation.setFakePool({ query: async sql => ({ rows: sql.includes("FROM customer_profiles") ? [] : [user] }) });
  await assert.rejects(login({ email: user.email, password, customerOnly: true }), { statusCode: 409 });
});

test("the customer profile still returns stored email state and rejects a revoked session", async () => {
  const authorization = `Bearer ${jwt.sign({ userId: "fixture-user" }, process.env.JWT_SECRET)}`;
  const customer = { id: "fixture-user", email: null, pendingContactEmail: "customer@example.invalid",
    emailVerificationStatus: "unverified", user_type: "CUSTOMER", account_status: "ACTIVE" };
  let revoked = false;
  isolation.setFakePool({
    async query(sql, params) {
      if (sql.includes("FROM revoked_auth_sessions")) return { rowCount: revoked ? 1 : 0 };
      assert.equal(revoked, false);
      assert.deepEqual(params, [customer.id]);
      return { rows: [{ ...customer }] };
    },
  });
  const profile = await getMe(authorization);
  assert.equal(profile.email, null);
  assert.equal(profile.pendingContactEmail, customer.pendingContactEmail);
  assert.equal(profile.emailVerificationStatus, "unverified");
  revoked = true;
  await assert.rejects(getMe(authorization), { statusCode: 401 });
});
