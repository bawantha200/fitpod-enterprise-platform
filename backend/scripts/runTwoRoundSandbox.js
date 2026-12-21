const { createTwoRoundSandbox, createSandboxApp } = require('../tests/twoRoundSandbox');
const { dispatchTwoRound } = require('../src/modules/booking/repositories/twoRoundGroupRepository');

async function main() {
  const args = process.argv.slice(2);
  const attach = args[0] === '--attach' && args.length <= 2 && (args[1] || true);
  const paidCancellationDev = args.length === 1 && args[0] === '--paid-cancellation-dev';
  if (args.length && !attach && !paidCancellationDev) {
    throw new Error('Usage: node scripts/runTwoRoundSandbox.js [--attach [schema] | --paid-cancellation-dev]');
  }
  if (paidCancellationDev && process.env.NODE_ENV === 'production') {
    throw new Error('Paid cancellation development mode is disabled in production.');
  }
  const port = attach ? 5052 : 5051;
  const sandbox = await createTwoRoundSandbox(process.env.TEST_GROUP_DEMO_PASSWORD, { attach });
  const app = createSandboxApp(sandbox.executor, { paidCancellationDev });
  const server = app.listen(port, '127.0.0.1', () => {
    console.log(`Isolated Two-Round Group Booking API is listening locally on port ${port}.`);
    if (paidCancellationDev) console.log('Paid booking cancellation is enabled in the sandbox. No Wallet refunds will be processed.');
    if (attach) console.log('Using the existing sandbox schema. Keep its original launcher running. Sign in again with the existing test password.');
  });
  let running;
  const timer = attach ? null : setInterval(() => {
    if (!running) running = dispatchTwoRound(sandbox.executor)
      .catch((error) => console.error('Sandbox dispatcher failed.', { code: error.code }))
      .finally(() => { running = null; });
  }, 1000);
  const cleanup = async () => {
    clearInterval(timer);
    await new Promise((resolve) => server.close(resolve));
    await running;
    await sandbox.close();
  };
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => {
    cleanup().catch(() => { process.exitCode = 1; });
  });
  server.once('error', (error) => {
    clearInterval(timer);
    sandbox.close().catch(() => {});
    console.error('Isolated sandbox could not listen.', error.code || error.name);
    process.exitCode = 1;
  });
}

if (require.main === module) main().catch((error) => {
  console.error('Isolated sandbox could not start.', error.code || (error.message.startsWith('Attach requires')
    || error.message.startsWith('The existing sandbox') || error.message.startsWith('Paid cancellation development')
    || error.message.startsWith('Usage:') ? error.message : error.name));
  process.exitCode = 1;
});
