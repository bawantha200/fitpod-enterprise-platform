'use strict';

const { Socket } = require('node:net');

function protectReleaseQualification(target) {
  Object.assign(process.env, {
    PAYHERE_SANDBOX: 'true',
    PAYHERE_SANDBOX_CHECKOUT_PAUSED: 'true',
    FITPOD_CAFE_CARD_REFUNDS: '',
    FITPOD_PASSWORD_RECOVERY: 'false',
    CHATBOT_ALLOW_CUSTOMER_LIVE_INFERENCE: 'false',
    CHATBOT_ALLOW_ADMIN_KNOWLEDGE_INFERENCE: 'false',
    CHATBOT_ALLOW_ADMIN_SYNTHETIC_INFERENCE: 'false',
    FITPOD_ADMIN_SETUP_DATABASE_URL: '',
  });

  // This dedicated backend process can only initiate TCP connections to its pinned database.
  const connect = Socket.prototype.connect;
  Socket.prototype.connect = function connectQualificationSocket(...args) {
    const first = Array.isArray(args[0]) ? args[0][0] : args[0];
    const options = first && typeof first === 'object' ? first : { port: first, host: args[1] };
    if (options.host !== target.host || Number(options.port) !== 5432 || options.path) {
      throw Object.assign(new Error('Outbound connection is disabled in release qualification.'), {
        code: 'FITPOD_QUALIFICATION_EGRESS_BLOCKED',
      });
    }
    return connect.apply(this, args);
  };
}

module.exports = { protectReleaseQualification };
