const shared = require('../../../shared/db/db');
const { getBookingPool } = require('../../../shared/db/bookingPools');
const requireEmail = require('../../payments/services/requireCanonicalPaymentEmail');

// Keep the identity lock until booking commit/rollback. The restricted booking
// role cannot read users.email or acquire a row lock on users.
async function lockContact(client, bookingPool, customerId, userId, { identityPool, includeName = false } = {}) {
  const separate = Boolean(identityPool) || (bookingPool !== shared && bookingPool === getBookingPool());
  const identity = separate ? await (identityPool ?? shared).connect() : client;
  async function release() {
    if (!separate) return;
    try {
      await identity.query('ROLLBACK'); // The identity transaction only reads.
      identity.release();
    } catch (error) {
      identity.release(error);
    }
  }
  try {
    if (separate) await identity.query('BEGIN');
    const { rows: [contact] } = await identity.query(
      `SELECT u.email${includeName ? ', u.name' : ''} FROM customer_profiles cp JOIN users u ON u.id = cp.user_id
       WHERE cp.id = $1 AND u.deleted_at IS NULL
         AND ($2::uuid IS NULL OR u.id = $2)
       FOR SHARE OF u`, [customerId, userId ?? null]);
    requireEmail(contact?.email);
    return { email: contact.email, name: contact.name, release };
  } catch (error) {
    await release();
    throw error;
  }
}

module.exports = { lockContact };
