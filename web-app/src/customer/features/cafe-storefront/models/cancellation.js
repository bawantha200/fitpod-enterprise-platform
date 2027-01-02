export const cancellationReasons = ['Ordered by mistake', 'Changed my mind', 'Incorrect items selected', 'Pickup time issue', 'Other'];

export function cancellationInfo(order) {
  if (!order || order.legacy || order.source !== 'mobile') return {};
  const amount = 'Rs. ' + order.total.toFixed(2);
  const card = order.paymentMethod === 'online';
  const paid = order.paymentStatus === 'PAID';
  const cardNotice = 'Your refund will be returned to your original payment method. Processing times may vary depending on PayHere and your bank.';
  if (order.status === 'cancelled') {
    let detail = 'No confirmed payment to refund.';
    if (order.paymentStatus === 'REFUNDED' && order.refundedAt) detail = amount + ' refunded to your FitPod Wallet.';
    else if (paid && card && order.cardRefundStatus) {
      const state = {
        REFUND_REQUESTED:'Refund requested', REFUND_PENDING:'Refund pending verification',
        REFUND_PROCESSING:'Refund processing', REFUND_PROCESSED:'Refund processed by PayHere',
        REFUND_FAILED:'Refund failed. Contact support with your order number.',
      }[order.cardRefundStatus];
      detail = state + ' - ' + amount + ' to original payment method.';
    } else if (paid || order.paymentStatus === 'PENDING' || !order.paymentStatus) {
      detail = 'Payment or refund not yet verified. Check payment details.';
    }
    return { message:'Order Cancelled. ' + detail };
  }
  if (order.status !== 'pending' || !(order.total > 0) || (!card && order.paymentMethod !== 'wallet') ||
      !['PENDING','PAID','FAILED','CANCELLED','EXPIRED'].includes(order.paymentStatus)) return {};
  if (order.paymentStatus === 'PENDING' && order.paymentReference) {
    return { message:'Payment verification in progress. Check payment status before cancelling.' };
  }
  if (paid && card && !order.cardCancellationAvailable) {
    return { message:'Card cancellation unavailable. Contact support about an original-method refund.' };
  }
  return {
    summary: amount + (card ? ' - PayHere Card' : ' - FitPod Wallet'),
    refund: !paid ? 'Unpaid. No refund due.' : 'Full refund: ' + amount + '. ' +
      (card ? cardNotice : 'Credited to your FitPod Wallet when cancellation succeeds.'),
  };
}
