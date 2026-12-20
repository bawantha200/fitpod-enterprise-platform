const { createStaffRbacRepository } = require('../repositories/staffRbacRepository');
const { isUuid } = require('./sessionVerification');

function createStaffRbacService(executor) {
  const repository = createStaffRbacRepository(executor);
  return {
    async resolveOperationalAccess(userId) {
      if (!isUuid(userId)) throw new TypeError('A staff user UUID is required.');
      const access = await repository.findOperationalAccess(userId);
      return access && { staffProfileId: access.staff_profile_id, permissions: access.permissions };
    },
    readAssignmentParity: repository.readParity,
  };
}

async function reconcileLegacyStaffRoles(pool) {
  const client = await pool.connect();
  const repository = createStaffRbacRepository(client);
  let discard = false;
  try {
    await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
    await client.query("SET LOCAL statement_timeout = '60s'");
    await client.query("SET LOCAL lock_timeout = '3s'");
    await repository.lockForReconciliation();
    const boundary = await repository.checkReconciliationBoundary();
    if (boundary.beyond_compatibility || boundary.attributed_conflict) {
      throw new Error('Staff role reconciliation requires review of grants, roles or attributed conflicts.');
    }
    const before = await repository.readParity();
    const changes = await repository.reconcileAssignments();
    const after = await repository.readParity();
    if (['missing_assignments', 'extra_assignments', 'missing_eligible_admins', 'extra_eligible_admins']
      .some(key => String(after[key]) !== '0')) {
      throw new Error('Staff role reconciliation did not restore legacy parity.');
    }
    await client.query('COMMIT');
    return { before, after, ...changes };
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { discard = true; }
    throw error;
  } finally {
    client.release(discard);
  }
}

module.exports = { createStaffRbacService, reconcileLegacyStaffRoles };
