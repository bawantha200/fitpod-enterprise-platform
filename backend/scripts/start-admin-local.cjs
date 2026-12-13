const { configureLocalAdminDevelopment } = require('../src/config/localAdminDevelopment');

try {
  configureLocalAdminDevelopment();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

const app = require('../src/app');
const session = app.locals.adminPersistentSessions;
if (session?.protocol !== 'browser-v1' || !session.service || session.origin !== process.env.ADMIN_SESSION_ORIGIN) {
  console.error('Admin browser-v1 configuration is unavailable.');
  process.exit(1);
}

const server = app.listen(5000, '127.0.0.1');
server.once('listening', () => {
  console.log('Admin browser-v1 configuration validated. Backend listening on http://127.0.0.1:5000.');
});
server.once('error', error => {
  console.error(error.code === 'EADDRINUSE'
    ? 'Backend port 5000 is already in use.'
    : 'Unable to start the localhost Admin backend.');
  process.exitCode = 1;
});
