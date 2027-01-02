'use strict';

const { openMerchantApi } = require('../../payments/services/walletSettlement');

// Call only after separate authorization for the isolated Sandbox. No startup registration.
async function createSandboxBookingRefundGateway() {
  const request = await openMerchantApi({ sandboxOnly: true });
  if (!request) throw new Error('PayHere Sandbox refund authorization unavailable.');
  return {
    async lookup(row) {
      const result = await request('payment/search?order_id=' + encodeURIComponent(row.merchant_order_id));
      return result?.status === 1 && Array.isArray(result.data) && result.data.length === 1
        ? result.data[0] : null;
    },
    submit(row) {
      // Booking currently permits only the full captured amount. The worker compares it
      // with the authoritative capture before invoking the full refund request.
      return request('payment/refund', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ payment_id: row.gateway_transaction_id, description: 'Customer booking cancellation' }),
      });
    },
  };
}

module.exports = { createSandboxBookingRefundGateway };
