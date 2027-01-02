'use strict';

const { amountMatches } = require('../../payments/services/walletSettlement');

function matches(row, evidence) {
  return evidence && evidence.order_id === row.merchant_order_id &&
    String(evidence.payment_id) === row.gateway_transaction_id &&
    evidence.currency === 'LKR' && amountMatches(evidence.amount, Number(row.amount)) &&
    ['VISA', 'MASTER', 'MASTERCARD', 'AMEX'].includes(evidence.payment_method?.method);
}

function createBookingCardRefundWorker({ db, gateway }) {
  // Explicit isolated invocation only. The gateway adapter is supplied by the caller.
  async function run(paymentId) {
    if (process.env.NODE_ENV !== 'test' || process.env.FITPOD_LOCAL_PAUSE_JOBS === 'true') return 'DISABLED';
    const { rows: [target] } = await db.query(`SELECT
      inet_server_addr() = '127.0.0.1'::inet AND current_user='fitpod_booking_refund_worker'
      AND session_user=current_user AND current_setting('neon.branch_id', true) IS NULL AS allowed`);
    if (!target?.allowed) throw new Error('Isolated Booking refund role required.');
    const { rows: [row] } = await db.query(`SELECT * FROM public.booking_card_refund_jobs
      WHERE payment_id=$1 AND state IN ('REFUND_REQUESTED','REFUND_PENDING','REFUND_PROCESSING')`, [paymentId]);
    if (!row) return 'NO_WORK';
    if (row.reference_conflict) return 'REVIEW';

    async function review() {
      await db.query(`UPDATE public.booking_card_refunds SET review_required=true, checked_at=clock_timestamp()
        WHERE payment_id=$1 AND state=$2`, [paymentId, row.state]);
      return 'REVIEW';
    }

    let evidence;
    try { evidence = await gateway.lookup(row); } catch { return review(); }
    if (!matches(row, evidence)) return review();

    if (evidence.status === 'RECEIVED' && row.state === 'REFUND_REQUESTED') {
      // Committed before any request. A crash or timeout leaves this payment lookup-only.
      const claim = await db.query(`UPDATE public.booking_card_refunds
        SET state='REFUND_PENDING', submitted_at=clock_timestamp()
        WHERE payment_id=$1 AND state='REFUND_REQUESTED' AND submitted_at IS NULL`, [paymentId]);
      if (claim.rowCount !== 1) return 'NO_WORK';
      row.state = 'REFUND_PENDING';

      let response;
      try { response = await gateway.submit(row); } catch { return review(); }
      const reference = String(response?.data ?? '');
      if (response?.status === 1 && /^\d{1,64}$/.test(reference)) {
        try {
          await db.query(`UPDATE public.booking_card_refunds SET gateway_refund_reference=$2
            WHERE payment_id=$1 AND gateway_refund_reference IS NULL`, [paymentId, reference]);
        } catch (error) {
          if (error.code !== '23505') throw error;
          await db.query(`UPDATE public.booking_card_refunds SET
            reference_conflict=true, review_required=true, checked_at=clock_timestamp()
            WHERE payment_id=$1 AND state IN ('REFUND_PENDING','REFUND_PROCESSING')`, [paymentId]);
          return 'REVIEW';
        }
      }
      try { evidence = await gateway.lookup(row); } catch { return review(); }
      if (!matches(row, evidence)) return review();
      if (evidence.status === 'RECEIVED' && [0, -1].includes(response?.status)) {
        return review(); // The submission response alone cannot prove the refund failed.
      }
    }

    const status = {
      REFUNDED: 'REFUND_PROCESSED',
      'REFUND PROCESSING': 'REFUND_PROCESSING',
      'REFUND REQUESTED': 'REFUND_PENDING',
      'REFUND FAILED': 'REFUND_FAILED',
    }[evidence.status];
    if (!status || (!row.submitted_at && row.state === 'REFUND_REQUESTED')) return review();
    if (status === 'REFUND_PENDING' && row.state === 'REFUND_PROCESSING') return 'REFUND_PROCESSING';
    const result = await db.query(`UPDATE public.booking_card_refunds
      SET state=$2, checked_at=clock_timestamp(), review_required=false
    WHERE payment_id=$1 AND state=$3 AND NOT reference_conflict`,
    [paymentId, status, row.state]);
    return result.rowCount === 1 ? status : 'NO_WORK';
  }

  return { run };
}

module.exports = { createBookingCardRefundWorker };
