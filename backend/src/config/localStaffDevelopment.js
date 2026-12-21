const gates = ['API', 'RBAC', 'MANAGEMENT', 'WRITERS'];

function configureLocalStaffDevelopment({ enabled, origin }) {
  for (const gate of gates) process.env[`FITPOD_SHARED_STAFF_${gate}`] = 'false';
  if (!enabled) return;
  if (origin !== 'https://localhost:5173') throw new Error('Staff requires the secure development origin.');

  process.env.FITPOD_SHARED_STAFF_ORIGIN = origin;
  process.env.FITPOD_SHARED_STAFF_ADMIN_ORIGIN = origin;
  for (const gate of gates) process.env[`FITPOD_SHARED_STAFF_${gate}`] = 'true';
}

module.exports = { configureLocalStaffDevelopment };
