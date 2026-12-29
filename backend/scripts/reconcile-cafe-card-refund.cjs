'use strict';

// Explicit sandbox worker. Inherit only the approved restricted environment.
// Never load .env, run on API startup, or log gateway or database errors.
async function run() {
  if (process.argv.length > 2) {
    if (process.argv.length !== 3 || process.argv[2] !== '--check-sandbox' ||
        process.stdin.isTTY || process.env.NODE_ENV === 'production') throw Error();
    let input = '';
    process.stdin.setEncoding('utf8');
    for await (const chunk of process.stdin) {
      input += chunk;
      if (input.length > 65536) throw Error();
    }
    const installed = await require('./refund-sandbox.cjs').check(JSON.parse(input));
    console.log(installed ? 'SANDBOX_CHECK_INSTALLED' : 'SANDBOX_CHECK_PENDING');
    return;
  }
  const refunds = require('../src/modules/cafe/services/cafeCardRefund');
  const { closeBookingPools } = require('../src/shared/db/bookingPools');
  try {
    if (!refunds.enabled()) throw new Error();
    await refunds.processNext();
  } finally {
    await closeBookingPools();
  }
}

run().catch(() => {
  console.error('Cafe sandbox refund check could not finish. Review the queue before further action.');
  process.exitCode = 1;
});
