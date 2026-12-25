'use strict';
const assert = require('node:assert/strict');
const { checkServerIdentity } = require('node:tls');
const endpoint = 'ep-damp-dawn-ao6lvqmh.c-2.ap-southeast-1.aws.neon.tech';
// The concurrency probe may register one second socket before either connects.
function isolate(socket, peer) {
  const tcp = require('node:net').Socket.prototype;
  const udp = require('node:dgram').Socket.prototype;
  const connect = tcp.connect;
  const deny = () => { throw Error('Qualification outbound connection denied'); };
  const unused = new Set(peer ? [socket,peer] : [socket]);
  tcp.connect = function(port,host) {
    if (host !== endpoint || Number(port) !== 5432 || !unused.delete(this)) return deny();
    return connect.call(this,5432,endpoint);
  };
  udp.connect = udp.send = udp.sendto = deny;
}

// pg prefers PLUS but can negotiate plain SCRAM. Observe the selected mechanism
// before pg clears the session, and require successful authentication as well.
function requireBoundTls(c) {
  let bound = false;
  const abort = () => c.connection.stream.destroy(new Error('Channel binding required'));
  c.connection.once('authenticationCleartextPassword',abort);
  c.connection.once('authenticationMD5Password',abort);
  c.connection.once('authenticationSASL', msg => {
    if (!msg.mechanisms.includes('SCRAM-SHA-256-PLUS')) abort();
  });
  c.connection.once('authenticationSASLFinal', () => {
    bound = c.saslSession?.mechanism === 'SCRAM-SHA-256-PLUS';
  });
  return () => {
    const tls = c.connection.stream;
    assert.ok(bound && tls.authorized && tls.getProtocol() && c.connectionParameters.host === endpoint &&
      !checkServerIdentity(endpoint,tls.getPeerCertificate()), 'Verified TLS with channel binding required');
  };
}


module.exports = { isolate, requireBoundTls };
