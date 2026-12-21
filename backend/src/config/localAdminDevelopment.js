const { createStaffAuthorizationConfig } = require('../modules/staff/index');

function configureLocalAdminDevelopment({ https = false } = {}) {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('The localhost Admin launcher cannot run in production mode.');
  }

  try {
    if (!createStaffAuthorizationConfig({})) throw new Error();
  } catch {
    throw new Error('A valid dedicated STAFF_JWT_SIGNING_KEY is required in the backend environment.');
  }

  Object.assign(process.env, {
    NODE_ENV: 'development',
    ADMIN_PERSISTENT_SESSIONS_ENABLED: 'true',
    ADMIN_PERSISTENT_SESSION_PROTOCOL: 'browser-v1',
    ADMIN_SESSION_ORIGIN: https ? 'https://localhost:5173' : 'http://localhost:5173',
  });
}

module.exports = { configureLocalAdminDevelopment };
