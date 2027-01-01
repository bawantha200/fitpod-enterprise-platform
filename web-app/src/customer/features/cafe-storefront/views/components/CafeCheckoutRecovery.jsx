import { useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import { CAFE_ORDER_PATHS } from '../../constants/cafeCustomerConfig';
import { cafeCartStore } from '../../store/cafeCartStore';
import { recoveryWarning, recoverySaveWarning } from '../../viewmodels/useCafeReviewPaymentViewModel';

export default function CafeCheckoutRecovery({ children, orders = false, canDiscard = false }) {
  const recovery = useSyncExternalStore(cafeCartStore.subscribe, cafeCartStore.recovery, cafeCartStore.recovery);
  if (!recovery) return children ?? null;
  const warning = recovery.problem === 'malformed'
    ? 'Your saved checkout is damaged. Check My Orders and contact support before ordering again.'
    : recovery.problem === 'changed' ? 'Your saved cart changed or disappeared. Checkout is blocked. Check My Orders and contact support before ordering again.'
    : recovery.problem ? 'Cannot read your saved cart. Retry loading it or contact support. Check My Orders before ordering again.'
    : recovery.failed ? recoverySaveWarning : recoveryWarning;

  const discard = () => {
    if (window.confirm('Have you checked My Orders? Discarding empties this cart. It does not cancel any order. Ordering again could create a duplicate.')) {
      cafeCartStore.discardUnresolved(recovery);
    }
  };
  return (
    <section className="mx-auto my-4 max-w-xl rounded-xl border border-amber-400/40 p-5">
      <p role="alert" className="text-sm text-amber-200">{warning}</p>
      {recovery.problem && <button type="button" onClick={cafeCartStore.retryRestore}>Retry loading cart</button>}
      {recovery.busy && <p role="alert">Checkout is still processing in another tab. Your cart was not discarded. Check My Orders when processing finishes.</p>}
      {!orders && <Link className="mt-4 inline-block font-bold text-[#b6ff00]" to={CAFE_ORDER_PATHS.orders}>My Orders</Link>}
      {orders && canDiscard && !recovery.problem && <button type="button" className="mt-4 text-sm underline" onClick={discard}>Discard saved cart</button>}
    </section>
  );
}
