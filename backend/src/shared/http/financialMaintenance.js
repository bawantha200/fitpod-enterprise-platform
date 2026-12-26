const financialMaintenanceEnabled = (env = process.env) => env.FITPOD_FINANCIAL_MAINTENANCE_MODE === 'true';

function sendFinancialMaintenance(res) {
  return res.set('Cache-Control', 'no-store').status(503).json({
    success: false,
    code: 'FINANCIAL_MAINTENANCE',
    message: 'Wallet and payment operations are temporarily unavailable.',
  });
}

function requireFinancialAvailability(_req, res, next) {
  if (financialMaintenanceEnabled()) return sendFinancialMaintenance(res);
  return next();
}

module.exports = { financialMaintenanceEnabled, sendFinancialMaintenance, requireFinancialAvailability };
