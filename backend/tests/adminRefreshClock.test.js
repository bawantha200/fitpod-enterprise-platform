const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const { createStaffPersistentSessionService } = require('../src/modules/staff/services/staffPersistentSessionService');
const { verifyStaffSession, MAX_TOKEN_LIFETIME } = require('../src/modules/staff/services/sessionVerification');
const { BROWSER_PROTOCOL, BROWSER_AUDIENCE } = require('../src/modules/staff/config/adminSessionProtocol');

for (const offset of [0, 49, 206, -950]) {
  test(`Admin refresh is immediately valid with database offset ${offset} ms`, async t => {
    const seconds = 1800000000;
    const local = seconds * 1000 + 900;
    t.mock.method(Date, 'now', () => local);
    const signingKey = randomBytes(32);
    const session = {
      id: randomUUID(), user_id: randomUUID(), role_at_issue: 'ADMIN', now: new Date(local + offset),
      idle_expires_at: new Date(local + offset + MAX_TOKEN_LIFETIME * 1000),
    };
    const service = createStaffPersistentSessionService({
      transaction: run => run({}),
      findCredential: async () => session,
      lockIdentity: async () => ({ eligible: true }),
      lockSession: async () => session,
      lockCredential: async () => ({ generation: 1 }),
      eligibleSession: async () => session,
      consumeCredential: async () => {},
      createCredential: async () => {},
    }, signingKey, BROWSER_PROTOCOL);
    const { data } = await service.refresh({ digest: randomBytes(32) }, undefined, session.id);
    const verify = at => verifyStaffSession(data.accessToken, {
      audience: BROWSER_AUDIENCE, role: 'ADMIN', signingKey, requireSessionId: true,
      revocationRepository: { isRevoked: async () => false },
      deadline: { run: (_, run) => run({}) }, now: () => at,
    });
    const principal = await verify(seconds);
    assert.equal(principal?.id, session.id);
    const issued = Math.min(seconds, Math.floor(session.now.getTime() / 1000));
    assert.equal(principal.exp, issued + MAX_TOKEN_LIFETIME);
    assert.equal(await verify(issued - 1), null);
    assert.equal(await verify(principal.exp), null);
  });
}
