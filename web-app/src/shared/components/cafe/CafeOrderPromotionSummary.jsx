import { formatCurrency } from '../../utils/cafeFormatters.js';

/** Renders only the promotion snapshot returned by the Café order API. */
export default function CafeOrderPromotionSummary({ order }) {
  const promotion = order?.promotion;
  if (!promotion) return null;

  return (
    <section aria-label="Applied promotion" className="mt-4 rounded-lg border border-[#303030] bg-black/30 p-3 text-sm">
      <dl className="space-y-2">
        <div className="flex justify-between gap-3">
          <dt className="text-[#a0a0a0]">Order subtotal</dt>
          <dd>{formatCurrency(promotion.orderSubtotal)}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-[#a0a0a0]">Eligible subtotal</dt>
          <dd>{formatCurrency(promotion.eligibleSubtotal)}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-[#a0a0a0]">Promotion{promotion.promoCode ? ` (${promotion.promoCode})` : ''}</dt>
          <dd className="text-[#b6ff00]">−{formatCurrency(promotion.discountAmount)}</dd>
        </div>
        <div className="flex justify-between gap-3 border-t border-[#303030] pt-2 font-bold">
          <dt>Final total</dt>
          <dd>{formatCurrency(promotion.finalTotal)}</dd>
        </div>
      </dl>
    </section>
  );
}
