'use strict';

const { Client } = require('pg');
const { attachClientErrorHandler } = require('./databaseLifecycle');

class BoundClient extends Client {
  constructor(...args) {
    super(...args);
    attachClientErrorHandler(this, 'Restricted');
  }

  connect(callback) {
    let bound = false;
    const reject = () => this.connection.stream.destroy(new Error('Channel binding required'));
    this.connection.once('authenticationCleartextPassword', reject);
    this.connection.once('authenticationMD5Password', reject);
    this.connection.once('authenticationSASL', message => {
      if (!message.mechanisms.includes('SCRAM-SHA-256-PLUS')) reject();
    });
    this.connection.once('authenticationSASLFinal', () => {
      bound = this.saslSession?.mechanism === 'SCRAM-SHA-256-PLUS';
    });
    const connected = super.connect().then(() => {
      if (!bound || !this.connection.stream.authorized) {
        this.connection.stream.destroy();
        throw new Error('Verified TLS with channel binding required');
      }
    });
    if (callback) {
      connected.then(() => callback(null, this), callback);
      return;
    }
    return connected;
  }
}

module.exports = { BoundClient };
