'use strict';

const { randomUUID } = require('node:crypto');

const SESSION_TTL_MS = 30 * 60 * 1000;
const MAX_SESSIONS = 10_000;
const ageRequired = () => Object.assign(new Error('A current age confirmation is required.'), {
  statusCode: 403,
  code: 'CHATBOT_AGE_CONFIRMATION_REQUIRED',
});

const createChatbotAgeConfirmationService = ({ now = Date.now, createId = randomUUID,
  ttlMs = SESSION_TTL_MS, maxSessions = MAX_SESSIONS } = {}) => {
  const sessions = new Map();
  const prune = () => {
    const timestamp = now();
    for (const [id, session] of sessions) if (session.expiresAt <= timestamp) sessions.delete(id);
  };
  const owns = (session, customerId) => session.customerId === (typeof customerId === 'string' ? customerId : null);

  return Object.freeze({
    create({ customerId = null } = {}) {
      prune();
      if (sessions.size >= maxSessions) {
        throw Object.assign(new Error('Temporary chatbot sessions are full.'), {
          statusCode: 503, code: 'CHATBOT_UNAVAILABLE',
        });
      }
      const sessionId = createId();
      const expiresAt = now() + ttlMs;
      sessions.set(sessionId, { customerId: typeof customerId === 'string' ? customerId : null,
        expiresAt, confirmed: false });
      return Object.freeze({ sessionId, expiresAt: new Date(expiresAt).toISOString() });
    },
    confirm({ sessionId, customerId = null, confirmed } = {}) {
      prune();
      const session = sessions.get(sessionId);
      if (!session || !owns(session, customerId) || confirmed !== true) throw ageRequired();
      session.confirmed = true;
      return Object.freeze({ confirmed: true, expiresAt: new Date(session.expiresAt).toISOString() });
    },
    requireConfirmed({ sessionId, customerId = null } = {}) {
      prune();
      const session = sessions.get(sessionId);
      if (!session || !session.confirmed || !owns(session, customerId)) throw ageRequired();
      return true;
    },
    revoke({ sessionId } = {}) {
      return sessions.delete(sessionId);
    },
    get size() { prune(); return sessions.size; },
  });
};

module.exports = { createChatbotAgeConfirmationService, SESSION_TTL_MS, MAX_SESSIONS };
