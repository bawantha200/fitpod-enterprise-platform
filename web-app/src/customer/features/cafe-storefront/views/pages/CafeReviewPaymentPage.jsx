/** Confirm the server quote, then verify settlement before navigating. */
import { Navigate, useNavigate } from 'react-router-dom';
import CafePaymentCards from '../components/CafePaymentCards';
import useCafeFunds from '../../viewmodels/useCafeFunds';
import BackLink from '../components/BackLink';
import CafeCheckoutRecovery from '../components/CafeCheckoutRecovery';
import useCafeReviewPaymentViewModel from '../../viewmodels/useCafeReviewPaymentViewModel';
import { CAFE_ORDER_PATHS } from '../../constants/cafeCustomerConfig';
import { PAYMENT_METHOD_LABELS } from '../../../../../shared/models/cafe/cafeOrder.js';
import { formatPickup } from '../../../../../shared/utils/cafeTime.js';
import { formatCurrency } from '../../../../../shared/utils/cafeFormatters.js';

/** One "label ..... value" row of the details card. */
function DetailRow({ label, value, valueClass = '' }) {
  return (
    <div className="flex items-start justify-between py-1.5 text-sm">
      <dt className="text-[#a0a0a0]">{label}</dt>
      <dd className={`ml-4 flex-1 text-right font-semibold ${valueClass}`}>{value}</dd>
    </div>
  );
}

export default function CafeReviewPaymentPage() {
  return <CafeCheckoutRecovery><CafeReviewPaymentContent /></CafeCheckoutRecovery>;
}

function CafeReviewPaymentContent() {
  const navigate = useNavigate();
  const funds = useCafeFunds();
  const vm = useCafeReviewPaymentViewModel(funds);

  // Opened without the choices from the cart (for example after a reload): go back to the cart.
  if (!vm.hasDraft || vm.lines.length === 0) return <Navigate to={CAFE_ORDER_PATHS.cart} replace />;

  const handleConfirm = async () => {
    const order = await vm.confirmOrder();
    if (order) navigate(CAFE_ORDER_PATHS.success(order.id), { replace: true });
  };

  return (
    <section className="mx-auto max-w-xl">
      <BackLink to={CAFE_ORDER_PATHS.cart}>Back to cart</BackLink>
      <h1 className="text-3xl font-extrabold tracking-tight">Review order</h1>
      <p className="mb-6 mt-2 text-sm text-[#a0a0a0]">Check your pickup and final price before paying.</p>

      {/* Amount */}
      <div className="rounded-[24px] bg-[#b6ff00] p-6 text-black">
        <p className="text-xs font-extrabold tracking-[2px] text-black/60">{vm.quoted ? 'ORDER TOTAL' : 'ESTIMATED ORDER TOTAL'}</p>
        <p className="mt-4 text-[38px] font-extrabold leading-none">{formatCurrency(vm.total)}</p>
        <p className="mt-2 text-xs font-medium text-black/60">
          {vm.itemCount} {vm.itemCount === 1 ? 'item' : 'items'} · FitPod Cafe
        </p>
      </div>

      {/* Details */}
      <div className="mt-6 rounded-[22px] border border-[#292929] bg-[#111111] p-5">
        <h2 className="mb-4 text-lg font-bold">Order details</h2>

        <ul>
          {vm.lines.map((line) => (
            <li key={line.menuItemId} className="flex items-center justify-between py-1.5 text-sm">
              <span className="mr-3 flex-1 text-[#a0a0a0]">
                {line.quantity} × {line.name}
              </span>
              <span className="font-semibold">{formatCurrency(line.unitPrice * line.quantity)}</span>
            </li>
          ))}
        </ul>

        <div className="my-4 h-px bg-[#292929]" />

        <dl>
          <DetailRow label="Pickup" value={vm.pickupAt ? formatPickup(vm.pickupAt) : '-'} />
          <DetailRow label="Subtotal" value={formatCurrency(vm.subtotal)} />
          {vm.quoted && <DetailRow label="Discount" value={formatCurrency(vm.discount)} />}
          <DetailRow label="Payment method" value={PAYMENT_METHOD_LABELS[vm.paymentMethod] ?? '-'} />
          {vm.note.trim() !== '' && <DetailRow label="Note" value={vm.note.trim()} />}
        </dl>

        <label htmlFor="cafe-promo-code" className="mt-4 block text-sm font-semibold">Promotion code (optional)</label>
        <input
          id="cafe-promo-code" disabled={vm.locked || vm.quoted}
          type="text"
          autoComplete="off"
          maxLength={80}
          value={vm.promoCode}
          onChange={(event) => vm.setPromoCode(event.target.value)}
          placeholder="Enter a promo code"
          className="mt-2 h-11 w-full rounded-lg border border-[#303030] bg-black px-3 text-sm text-white placeholder:text-[#777] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b6ff00]"
        />
        <p className="mt-2 text-xs text-[#a0a0a0]">The Café service validates the code and calculates any discount when you submit the order.</p>

        <div className="my-4 h-px bg-[#292929]" />

        <div className="flex items-center justify-between">
          <span className="text-sm font-bold">{vm.quoted ? 'Total' : vm.promoCode.trim() ? 'Estimated total before promotion validation' : 'Estimated total'}</span>
          <span className="text-base font-extrabold text-[#b6ff00]">{formatCurrency(vm.total)}</span>
        </div>
      </div>

      <CafePaymentCards funds={funds} total={vm.total} quoted={vm.quoted}
        selected={vm.changingTo || vm.paymentMethod} locked={vm.locked} onSelect={vm.selectMethod} />
      {vm.changingTo && <div className="mb-4 rounded-xl border border-[#555] p-4 text-sm">
        Switching to {PAYMENT_METHOD_LABELS[vm.changingTo]} will cancel the unpaid order. Review the new price before paying.
        <button type="button" className="block py-3 font-bold text-[#b6ff00]" disabled={vm.isSubmitting}
          onClick={() => vm.confirmOrder('cancel')}>Cancel unpaid order and switch</button>
        <button type="button" disabled={vm.isSubmitting} onClick={vm.keepMethod}>Keep current method</button>
      </div>}
      {vm.needsPhone && (
        <label className="mt-4 block text-sm font-semibold">PayHere contact number
          <input type="tel" autoComplete="tel" maxLength={24} value={vm.contactPhone}
            onChange={e => vm.setContactPhone(e.target.value)} disabled={vm.isSubmitting}
            className="mt-2 block w-full rounded-xl border border-[#666666] bg-black p-3 text-white" />
          <span className="mt-1 block text-xs">For this checkout only. Your profile will not change.</span>
        </label>
      )}
      {/* Problems and notices */}
      {vm.error !== '' && (
        <div className="mt-5">
          <p role="alert" className="text-sm text-[#ff6b6b]">
            {vm.error}
          </p>
          <button type="button" onClick={() => navigate(CAFE_ORDER_PATHS.cart)} className="mt-3 h-11 w-full rounded-lg border border-[#303030] text-xs font-bold">
            Back to cart
          </button>
        </div>
      )}
      <button
        type="button"
        onClick={handleConfirm}
        disabled={!vm.canConfirm}
        aria-label={vm.isSubmitting ? 'Submitting order' : vm.label}
        className="mt-8 flex w-full items-center justify-center gap-2 rounded-2xl bg-[#b6ff00] py-4 text-base font-extrabold text-black transition hover:bg-[#c8ff3d] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b6ff00]"
      >
        {vm.isSubmitting ? 'Submitting...' : vm.label}
      </button>
      <p className="mt-3 text-center text-[11px] text-[#777777]">{vm.quoted ? 'Confirm only if you agree to the final amount.' : 'Reviewing the price does not charge you.'}</p>
      {vm.canCancel && <button className="mt-3 w-full p-3" type="button" onClick={() => vm.confirmOrder('cancel')}>Cancel checkout</button>}
    </section>
  );
}
