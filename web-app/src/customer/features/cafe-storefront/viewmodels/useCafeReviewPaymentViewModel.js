import { useRef, useState } from 'react';
import api from '../services/cafeCustomerOrderApi.js';
import { calculateCartTotal, countCartItems } from '../models/cafeCart';
import { cafeCartStore } from '../store/cafeCartStore';
import { cafeCheckoutStore } from '../store/cafeCheckoutStore';
import { openCheckout } from '../services/cafePayhere';

// Only errors issued before insertion or by a rolled-back create transaction.
function definiteRejection(failure) {
  if (failure?.status === 400) return ['Validation failed','Checkout details are required.',
    'Order total exceeds the supported amount.'].includes(failure.message);
  return failure?.status === 409 && ['Choose a future pickup time.',
    'Promotion unavailable for this cart.',
    'One or more menu items are unavailable. Refresh the menu and try again.'].includes(failure.message);
}

function checkoutProblem(code) {
  switch (code) {
    case 'PHONE_REQUIRED': return 'Enter a valid contact number (7–15 digits) for PayHere, then confirm again.';
    case 'CONTACT_REQUIRED': return 'A name and email are required. Check your customer profile.';
    case 'STOCK_UNAVAILABLE': return 'An item or ingredient is unavailable. Review the menu before retrying.';
    case 'PICKUP_EXPIRED': return 'Your pickup time has passed. Choose a future pickup time.';
    case 'PROMOTION_UNAVAILABLE': return 'The promotion is no longer available. Review your cart.';
    case 'PAYMENT_CONFIG': return 'Online payment setup is unavailable. Please try again later.';
    case 'PAYMENT_CHANGED': return 'Payment status changed. Check My orders before retrying.';
    case 'CHECKOUT_INVALID': return 'Review the order total and payment method before retrying.';
    default: return 'Payment could not be verified. Check My orders before retrying.';
  }
}
export const recoveryWarning = 'Your previous order may already exist. Please check My Orders before trying again.';
export const recoverySaveWarning = 'Your previous order may already exist. We could not reliably save checkout protection. Do not retry checkout, even after restarting. Please check My Orders.';

export default function useCafeReviewPaymentViewModel(funds) {
  const saved = cafeCartStore.draft();
  const unresolved = saved.unresolved === true;
  const [draft] = useState(() => cafeCheckoutStore.get());
  const { pickupAt, note = '' } = draft || {};
  const [paymentMethod, setPaymentMethod] = useState(draft?.paymentMethod);
  const [changingTo, setChangingTo] = useState(null);
  const [lines] = useState(() => cafeCartStore.getSnapshot());
  const [promoCode, setPromo] = useState(saved.promoCode || '');
  const setPromoCode = value => {
    if (cafeCartStore.draft().unresolved || lines !== cafeCartStore.getSnapshot() || saved.orderId || busy.current) return;
    cafeCartStore.remember({promoCode:value,checkoutKey:undefined});
    setPromo(value);
  };
  const [needsPhone, setNeedsPhone] = useState(false);
  const [contactPhone, setContactPhone] = useState('');
  const [quote, setQuote] = useState(null);
  const quoteKey = useRef(null);
  const [error, setError] = useState('');
  const [isSubmitting, setSubmitting] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const busy = useRef(false);
  const waiting = quote?.paymentStatus === 'PENDING' && !!quote.paymentReference;
  const closed = quote?.status === 'cancelled' || quote?.paymentStatus === 'REFUNDED';
  const recovering = !quote && !!saved.orderId;
  const locked = unresolved || recovering || isSubmitting || uncertain || waiting || closed || quote?.paymentStatus === 'PAID';
  const selectMethod = method => {
    if (cafeCartStore.draft().unresolved || busy.current || locked || !['wallet','online'].includes(method)) return;
    setError('');
    if (quote) {
      setChangingTo(method === paymentMethod ? null : method);
      return;
    }
    if (lines !== cafeCartStore.getSnapshot()) return;
    cafeCartStore.remember({paymentMethod:method,checkoutKey:undefined});
    setPaymentMethod(method);
    setNeedsPhone(false);
    setContactPhone('');
  };
  const walletBlocked = paymentMethod === 'wallet' && quote && !uncertain && !waiting &&
    quote.paymentStatus !== 'PAID' && (funds.isLoading || !Number.isFinite(funds.balance) ||
      Math.round(funds.balance * 100) < Math.round(quote.total * 100));
  const canConfirm = !unresolved && !changingTo && !walletBlocked && !!(lines.length && pickupAt && ['wallet','online'].includes(paymentMethod) && !isSubmitting && !closed);

  const confirmOrder = async (action = 'pay') => {
    if (cafeCartStore.recovery()?.problem) {
      setError('Checkout storage is unavailable. Do not retry. Check My Orders.');
      return null;
    }
    if (cafeCartStore.draft().unresolved) return null;
    if (busy.current || (action === 'cancel' ? !quote || uncertain || closed || quote.paymentStatus === 'PAID' : !canConfirm)) return null;
    busy.current = true;
    setSubmitting(true);
    setError('');
    let submittedKey;
    let releaseSubmission;
    try {
      if (lines !== cafeCartStore.getSnapshot()) throw new Error();
      if (!quote) {
        if (!recovering && !(Date.parse(pickupAt) > Date.now())) {
          setError('Choose a future pickup time in your cart.');
          return null;
        }
        const checkoutKey = cafeCartStore.draft().checkoutKey || Date.now().toString(36) + '-' + Math.random().toString(36).slice(2).padEnd(12, '0');
        await cafeCartStore.save({pickupAt,paymentMethod,promoCode,checkoutKey});
        if (lines !== cafeCartStore.getSnapshot()) throw new Error();
        if (cafeCartStore.draft().unresolved) return null;
        if (!recovering) {
          releaseSubmission = await cafeCartStore.beginSubmission(checkoutKey);
          if (!releaseSubmission) {
            setError('Checkout is unavailable or open in another tab. Check My Orders before retrying.');
            return null;
          }
          submittedKey = checkoutKey;
        }
        const order = recovering ? await api.getCustomerOrder(saved.orderId) : await api.createCustomerOrder({
          promoCode: promoCode.trim(), checkoutKey,
          items: lines.map(({ menuItemId, quantity }) => ({ menuItemId, quantity })),
          pickupAt, paymentMethod, note,
        });
        if (lines !== cafeCartStore.getSnapshot() || !cafeCartStore.validQuote(order,lines,paymentMethod,pickupAt) ||
            (recovering && saved.orderId !== order.id)) throw new Error();
        const confirmed = {orderId:order.id,paymentReference:order.paymentReference};
        if (releaseSubmission) await releaseSubmission({...confirmed,checkoutKey,order});
        else await cafeCartStore.save(confirmed);
        if (lines !== cafeCartStore.getSnapshot() || cafeCartStore.draft().unresolved) return null;
        releaseSubmission = null;
        quoteKey.current = checkoutKey;
        setQuote(order);
        if (order.status === 'cancelled' && order.paymentStatus === 'PAID') {
          cafeCartStore.remember({orderId:undefined,checkoutKey:undefined,paymentReference:undefined});
          setError('Order cancelled. Check My orders for the refund status.');
          return null;
        }
        if (order.paymentStatus === 'PAID' && order.paymentReference && order.paidAt && lines === cafeCartStore.getSnapshot()) {
          cafeCartStore.clear();
          void funds.loadWallet();
          return order;
        }
        if (order.status === 'cancelled' && order.paymentStatus === 'PENDING' && order.paymentReference) {
          setError('Payment is still unverified. Check My orders.');
        } else if (order.status === 'cancelled' || order.paymentStatus === 'REFUNDED') {
          cafeCartStore.remember({orderId:undefined,checkoutKey:undefined,paymentReference:undefined});
          setError('Checkout closed. See My orders for payment details.');
        } else if (order.paymentReference) setError('Payment status: ' + order.paymentStatus);
        return null;
      }
      const activeKey = quoteKey.current;
      if (!activeKey || activeKey !== cafeCartStore.draft().checkoutKey) throw new Error();
      const current = () => lines === cafeCartStore.getSnapshot() && !cafeCartStore.recovery()?.problem &&
        cafeCartStore.draft().checkoutKey === activeKey && !cafeCartStore.draft().unresolved;
      let message = '';
      let gatewayStarted = false;
      if (!uncertain && (!waiting || action === 'cancel') && quote.paymentStatus !== 'PAID') {
        const popup = action === 'pay' && paymentMethod === 'online' ? window.open('about:blank', '_blank') : null;
        if (action === 'pay' && paymentMethod === 'online' && !popup) {
          setError('Allow a new tab for PayHere and try again.');
          return null;
        }
        let stale = true;
        try {
          const allowed = await cafeCartStore.withCurrentQuote(lines,quote,async guarded => {
            setUncertain(true);
            let result;
            try {
              result = await api.payment(quote.id, quote.paymentReference, action,
                needsPhone && action === 'pay' ? contactPhone.trim() : undefined);
            } catch (error) {
              await guarded(() => { stale = false; });
              throw error;
            }
            await guarded(() => {
              stale = false;
              if (result.checkout) {
                setContactPhone('');
                setNeedsPhone(false);
                gatewayStarted = true;
                openCheckout(result.checkout, quote.id, popup);
              } else popup?.close();
            });
          });
          if (!allowed) throw new Error('Stale checkout');
        } catch (failure) {
          if (paymentMethod === 'wallet') void funds.loadWallet();
          popup?.close();
          if (stale || !current()) {
            setError('Checkout changed or is unavailable. Do not retry. Check My Orders.');
            return null;
          }
          if (failure?.code === 'PHONE_REQUIRED') setNeedsPhone(true);
          message = gatewayStarted ? 'PayHere could not open. Check My orders before retrying.'
            : checkoutProblem(failure?.code);
        }
      }

      // SDK events and browser redirects never establish settlement.
      for (let attempt = 0; attempt < 12; attempt++) {
        if (!current()) throw new Error();
        const order = await api.getCustomerOrder(quote.id);
        if (!current() || !cafeCartStore.validQuote(order,lines,paymentMethod,pickupAt)) throw new Error();
        if (order.id !== quote.id || order.total !== quote.total) throw new Error();
        cafeCartStore.remember({paymentReference:order.paymentReference});
        setUncertain(false);
        setQuote(order);
        if (order.status === 'cancelled' && changingTo && !order.paidAt &&
            !(order.paymentStatus === 'PENDING' && order.paymentReference)) {
          cafeCartStore.remember({paymentMethod:changingTo,checkoutKey:undefined,orderId:undefined,paymentReference:undefined});
          setPaymentMethod(changingTo);
          setChangingTo(null);
          setQuote(null);
          setContactPhone('');
          setNeedsPhone(false);
          setError('');
          return null;
        }
        setChangingTo(null);
        if (order.status === 'cancelled' && order.paymentStatus === 'PENDING' && order.paymentReference) {
          setError('Order cancelled. Payment is still unverified. Check My orders for the final result.');
          return null;
        }
        if (order.status === 'cancelled' && order.paymentStatus === 'PAID') {
          cafeCartStore.remember({orderId:undefined,checkoutKey:undefined,paymentReference:undefined});
          setError('Order cancelled. Check My orders for the refund status.');
          return null;
        }
        if (order.paymentStatus === 'PAID' && order.paymentReference && order.paidAt) {
          if (paymentMethod === 'wallet') void funds.refreshActivity();
          if (cafeCartStore.getSnapshot() === lines) {

            for (const item of order.items) cafeCartStore.changeQuantity(item.menuItemId, -item.quantity);
            cafeCheckoutStore.clear();
          }
          return order;
        }
        if (order.paymentStatus === 'PAID') {
          setError('Already paid. Check My orders for the receipt. Do not pay again.');
          return null;
        }
        if (order.status === 'cancelled' || order.paymentStatus === 'REFUNDED') {
          cafeCartStore.remember({checkoutKey:undefined,orderId:undefined,paymentReference:undefined});
        }
        if (order.paymentStatus !== 'PENDING' || !order.paymentReference) {
          if (paymentMethod === 'wallet' && order.paymentStatus === 'FAILED') void funds.loadWallet();
          setError(message || (order.paymentStatus === 'FAILED' && paymentMethod === 'wallet'
            ? 'Wallet payment failed. Check your balance and add money before retrying.'
            : 'Payment status: ' + order.paymentStatus + '. Your cart is preserved.'));
          return null;
        }
        await new Promise(resolve => setTimeout(resolve, 1500));
      }
      setError(message || 'Payment is already pending. Check My orders before paying again.');
    } catch (failure) {
      setChangingTo(null);
      if (submittedKey && releaseSubmission) {
        const rejected = definiteRejection(failure);
        try {
          await releaseSubmission(rejected ? {rejectedBeforeCreation:true} : {checkoutKey:submittedKey,unresolved:true});
        } catch {
          setError(recoverySaveWarning);
          return null;
        }
        if (!rejected) {
          setError(recoveryWarning);
          return null;
        }
      }
      if (!quote && [400,409].includes(failure?.status)) {
        setError('Review your promotion code, pickup time and available items.');
        return null;
      }
      setError('Unable to verify this checkout. Check My orders before retrying. Your cart is preserved.');
    } finally {
      busy.current = false;
      setSubmitting(false);
    }
    return null;
  };

  return {
    lines: quote?.items || lines, itemCount: countCartItems(lines), total: quote?.total ?? calculateCartTotal(lines),
    hasDraft: !!draft, pickupAt, paymentMethod, note, isSubmitting, unresolved,
    error: unresolved ? (cafeCartStore.recovery()?.failed ? recoverySaveWarning : recoveryWarning) : error,
    canConfirm, confirmOrder,
    selectMethod, locked, changingTo, keepMethod: () => setChangingTo(null),
    canCancel: quote?.status !== 'cancelled' && !changingTo && !!quote && !uncertain && !closed && quote.paymentStatus !== 'PAID' && !isSubmitting,
    label: recovering ? 'Check payment status' : closed ? 'Checkout closed' : uncertain || waiting || quote?.paymentStatus === 'PAID' ? 'Check payment'
      : quote ? (paymentMethod === 'wallet' ? 'Pay with Wallet' : quote.paymentReference ? 'Retry payment' : 'Confirm and pay') : 'Review final price',
    needsPhone: needsPhone && !waiting && !closed && quote?.paymentStatus !== 'PAID',
    contactPhone, setContactPhone,
    promoCode, setPromoCode: value => { setPromoCode(value); setError(""); }, subtotal: quote?.subtotal ?? calculateCartTotal(lines), discount: quote?.discount ?? 0,
    quoted: !!quote,
  };
}
