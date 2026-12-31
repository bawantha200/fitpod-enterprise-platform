const { createHash, randomBytes, randomUUID } = require('node:crypto');
const jwt = require('jsonwebtoken');
const { isUuid, ISSUER, PURPOSE, MAX_TOKEN_LIFETIME } = require('./sessionVerification');
const { createStaffIdentityRepository } = require('../repositories/staffIdentityRepository');
const { BROWSER_PROTOCOL, BROWSER_AUDIENCE, browserRefreshDigest, newBrowserCredential } = require('../config/adminSessionProtocol');

const invalid = { error: 'STAFF_SESSION_INVALID' };
const mismatch = { error: 'STAFF_SESSION_MISMATCH' };
const digest = raw => createHash('sha256').update(raw).digest();
const unit = date => Math.floor(date.getTime() / 1000);

function browserSessionTiming(session) {
  return { sessionRef: session.id, serverNow: session.now,
    lastActivityAt: session.last_activity_at, idleExpiresAt: session.idle_expires_at };
}

function createStaffPersistentSessionService(repository, signingKey, protocol) {
  const browser = protocol === BROWSER_PROTOCOL;
  const identityRepository = db => createStaffIdentityRepository(db.query.bind(db));

  function findStaffCredentials(email, role, signal) {
    return repository.transaction(db => identityRepository(db).findStaffCredentials(email, role), signal, { readOnly: true });
  }

  function identity(principal, signal) {
    return repository.transaction(async db => {
      const session = await repository.eligibleSession(db, principal.id, principal.userId, { exp: principal.exp });
      if (!session) return null;
      const profile = await identityRepository(db).findPortalIdentity(principal.userId, session.role_at_issue);
      return profile;
    }, signal, { readOnly: true });
  }

  async function issueCredential(db, session, generation) {
    const raw = browser ? newBrowserCredential() : randomBytes(32).toString('base64url');
    await repository.createCredential(db, session.id, browser ? browserRefreshDigest(raw) : digest(raw), generation);
    return raw;
  }

  function response(session, raw, replacedTab) {
    // A database clock just ahead of the issuer can cross a JWT second boundary.
    const now = Math.floor(Date.now() / 1000);
    const iat = Math.min(unit(session.now), now);
    const exp = Math.min(iat + MAX_TOKEN_LIFETIME, unit(session.idle_expires_at));
    if (exp <= iat || exp <= now) return invalid;
    const user = { id: session.user_id, userType: 'STAFF', role: session.role_at_issue };
    const accessToken = jwt.sign({ userId: user.id, userType: user.userType, role: user.role,
      purpose: PURPOSE, sid: session.id, iat, exp }, signingKey, {
      algorithm: 'HS256', issuer: ISSUER, audience: browser ? BROWSER_AUDIENCE : 'fitpod-admin', subject: user.id, jwtid: randomUUID(),
    });
    return { data: { accessToken, tokenType: 'Bearer', expiresIn: exp - iat, user,
      ...(browser ? browserSessionTiming(session) : { tabSelector: session.tab_selector, idleExpiresAt: session.idle_expires_at }) },
    raw, replacedTab };
  }

  async function replaceBrowserSession(db, userId, previous, expectedRef) {
    const observed = previous && await repository.findCredential(db, previous);
    if (expectedRef && observed?.id !== expectedRef) return mismatch;
    if (!observed) return null;
    if (observed.user_id !== userId) return mismatch;
    const old = await repository.lockSession(db, observed.id, userId);
    // If explicit logout won the race, finish clearing its cookie before issuing
    // another one. The login request may have carried the cookie before revocation.
    if (!old || old.revocation_reason === 'logout') return mismatch;
    const unused = await repository.lockUnusedCredential(db, old.id);
    // Replacement retires the entire old credential family. A parallel password
    // login carrying the old cookie cannot replace that same family twice.
    if (!unused) return mismatch;
    await repository.consumeCredential(db, old.id, unused.token_digest);
    if (!old.revoked_at) await repository.revoke(db, old.id, 'logout');
    return null;
  }

  async function login({ userId, role, matchedPasswordHash }, previous, mayAdd, signal, expectedRef) {
    const result = await repository.transaction(async db => {
      const identity = await repository.lockIdentity(db, userId, matchedPasswordHash);
      if (!identity?.eligible || (role && role !== identity.role)) return invalid;
      if (identity.role !== 'ADMIN' && !await identityRepository(db).findAdminAccess(userId, identity.role)) return invalid;
      let replacedTab;
      if (browser) {
        const rejected = await replaceBrowserSession(db, userId, previous, expectedRef);
        if (rejected) return rejected;
      } else if (previous) {
        const observed = await repository.findCredential(db, previous);
        if (observed && !observed.consumed_at) {
          if (observed.user_id !== userId) return mismatch;
          const old = await repository.lockSession(db, observed.id, userId);
          const token = old && await repository.lockCredential(db, old.id, previous.digest);
          if (token && !token.consumed_at) {
            if (!old.revoked_at) await repository.revoke(db, old.id, 'logout');
            replacedTab = old.tab_selector;
          }
        }
      }
      if (!mayAdd && !replacedTab) return { error: 'STAFF_COOKIE_LIMIT' };
      const created = await repository.createSession(db, userId, randomUUID(), identity.role);
      const raw = await issueCredential(db, created, 1);
      return { session: created, raw, replacedTab };
    }, signal);
    return result.error ? result : response(result.session, result.raw, result.replacedTab);
  }

  async function refresh(cookie, signal, expectedRef) {
    const result = await repository.transaction(async db => {
      // READ COMMITTED preserves what this request saw before it waited for locks.
      const observed = await repository.findCredential(db, cookie);
      if (!observed) return invalid;
      if (browser && expectedRef && observed.id !== expectedRef) return mismatch;
      if (!(await repository.lockIdentity(db, observed.user_id))?.eligible) return invalid;
      const locked = await repository.lockSession(db, observed.id, observed.user_id);
      const token = locked && await repository.lockCredential(db, locked.id, cookie.digest);
      const session = token && await repository.eligibleSession(db, locked.id, observed.user_id);
      if (!session) return invalid;
      if (session.role_at_issue !== 'ADMIN' &&
        !await identityRepository(db).findAdminAccess(session.user_id, session.role_at_issue)) return invalid;
      if (token.consumed_at) {
        if (!observed.consumed_at) return { error: 'STAFF_REFRESH_CONFLICT' };
        await repository.revoke(db, locked.id, 'refresh_reuse');
        return invalid;
      }
      await repository.consumeCredential(db, locked.id, cookie.digest);
      const raw = await issueCredential(db, session, token.generation + 1);
      const current = await repository.eligibleSession(db, locked.id, observed.user_id);
      return current ? { session: current, raw } : invalid;
    }, signal);
    return result.error ? result : response(result.session, result.raw);
  }

  function status(cookie, signal) {
    return repository.transaction(db => repository.eligibleSession(db, null, null, cookie), signal, { readOnly: true });
  }

  function authorize(userId, sessionId, exp, signal) {
    return repository.transaction(db => repository.eligibleSession(db, sessionId, userId, { exp }), signal, { readOnly: true });
  }

  function activity(principal, signal, kind) {
    return repository.transaction(async db => {
      if (!(await repository.lockIdentity(db, principal.userId))?.eligible) return null;
      const session = await repository.lockSession(db, principal.id, principal.userId);
      if (!session) return null;
      return browser
        ? repository.recordBrowserActivity(db, session.id, principal.exp, kind === 'foreground')
        : repository.recordActivity(db, session.id, principal.exp);
    }, signal);
  }

  function logout(principal, cookie, reference, signal) {
    return repository.transaction(async db => {
      const observed = cookie && await repository.findCredential(db, cookie);
      if (cookie && !observed) return invalid;
      const target = principal ?? observed;
      if (!target) return invalid;
      if (browser && reference !== target.id) return mismatch;
      if (principal && ((!browser && reference && reference !== principal.tabSelector) ||
        (observed && (observed.id !== principal.id || observed.user_id !== principal.userId)))) return mismatch;
      const userId = principal ? principal.userId : observed.user_id;
      if (!(await repository.lockIdentity(db, userId))?.eligible) return invalid;
      const session = await repository.lockSession(db, target.id, userId);
      if (!session) return invalid;
      const token = cookie && await repository.lockCredential(db, session.id, cookie.digest);
      if (cookie && !token) return invalid;
      if (!principal && observed?.consumed_at && !session.revoked_at) return invalid;
      // A verified cookie can confirm an earlier committed logout even if its response was lost.
      if (session.revoked_at) {
        // A replaced family has no unused credentials. A delayed confirmation
        // for that family must carry no deletion of the fixed browser cookie.
        if (browser) return { clearCookie: Boolean(cookie && await repository.lockUnusedCredential(db, session.id)) };
        return { tabSelector: session.tab_selector };
      }
      if (!await repository.eligibleSession(db, session.id, userId, { exp: principal?.exp })) return invalid;
      await repository.revoke(db, session.id, 'logout');
      return browser ? { clearCookie: Boolean(cookie) } : { tabSelector: session.tab_selector };
    }, signal);
  }

  function withAccountRevocation(userId, reason, updateAccount = async () => {}) {
    if (!isUuid(userId) || !['account_suspended', 'account_deleted', 'role_changed', 'operator_revoked'].includes(reason)) {
      throw new Error('Invalid staff lifecycle operation');
    }
    return repository.transaction(async db => {
      if (!await repository.lockIdentity(db, userId)) return null;
      // Revoke before changes that can cascade physical deletion. Both writes roll back together.
      const revokedSessions = await repository.revokeAccount(db, userId, reason);
      await updateAccount(db, userId);
      return { revokedSessions };
    });
  }

  const isRevoked = (hash, { signal }) =>
    repository.transaction(db => identityRepository(db).isRevoked(hash), signal, { readOnly: true });
  const findEligibleStaff = (userId, { signal }) =>
    repository.transaction(db => identityRepository(db).findEligibleStaff(userId), signal, { readOnly: true });

  const findAdminAccess = (userId, role, { signal }) =>
    repository.transaction(db => identityRepository(db).findAdminAccess(userId, role), signal, { readOnly: true });

  return { findAdminAccess, findStaffCredentials, isRevoked, findEligibleStaff, identity, login, refresh, status, authorize, activity, logout,
    withAccountRevocation, cleanup: repository.cleanup };
}

module.exports = { createStaffPersistentSessionService, browserSessionTiming };
