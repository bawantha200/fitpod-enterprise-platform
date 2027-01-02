'use strict';

const instant = value => value instanceof Date || typeof value === 'number' || typeof value === 'string'
  ? new Date(value).getTime() : NaN;

// Only consume viewer-specific evidence from the trusted booking repository.
function eligibility(b, now, start, end) {
  if (b.status === 'CANCELLED') return 'CANCELLED';
  if (['EXPIRED', 'COMPLETED'].includes(b.status) || now >= end) return 'EXPIRED';
  if (b.payment_status !== 'COMPLETED') return 'PAYMENT_PENDING';
  const authorized = b.booking_type === 'SOLO' ? b.is_organizer === true :
    b.booking_type === 'SHARED' && b.participant_status === 'PAID' && b.viewer_payment_status === 'SUCCESS';
  if (!authorized || !b.pod_id || b.deleted_at != null || b.cancelled_at != null ||
      b.status !== 'CONFIRMED' || b.passcode_status !== 'ACTIVE' ||
      ![now, start, end].every(Number.isFinite) || start >= end) return 'ACCESS_DENIED';
  return now < start ? 'NOT_YET' : 'ACTIVE';
}

function accessWindow(b) {
  return {
    start: Math.max(instant(b.start_time), instant(b.passcode_valid_from)),
    end: Math.min(instant(b.end_time), instant(b.passcode_valid_until)),
  };
}

module.exports = { instant, eligibility, accessWindow };
