const { diagnosticPrefix, isPayHereStage } = require('../src/features/payments/payHereDiagnosticStages.cjs');

function createPayHereDiagnosticMiddleware(host, report = console.info) {
  return (req, res, next) => {
    if (!req.url.startsWith(diagnosticPrefix)) return next();

    res.setHeader('Cache-Control', 'no-store');
    if (req.socket.remoteAddress !== '127.0.0.1' || req.headers.host !== host ||
        req.headers.origin || req.headers.authorization || req.headers.cookie) {
      res.statusCode = 403;
      return res.end();
    }
    if (req.method !== 'POST' || req.headers['transfer-encoding'] ||
        (req.headers['content-length'] && req.headers['content-length'] !== '0')) {
      res.statusCode = 400;
      return res.end();
    }
    const stage = req.url.slice(diagnosticPrefix.length);
    if (!isPayHereStage(stage)) {
      res.statusCode = 404;
      return res.end();
    }

    report('PayHere checkout', stage);
    res.statusCode = 204;
    return res.end();
  };
}

module.exports = { createPayHereDiagnosticMiddleware };
