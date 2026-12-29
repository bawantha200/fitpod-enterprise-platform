import { useEffect, useRef, useState } from 'react';
import api from '../../services/cafeCustomerOrderApi';
import { cancellationInfo, cancellationReasons } from '../../models/cancellation';

export default function CafeCancellation({ order, reload }) {
  const [preview, setPreview] = useState(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const lock = useRef(false);
  const info = cancellationInfo(preview || order);
  function close() {
    if (lock.current) return;
    setPreview(null);
    setFailed(false);
    setReason('');
    if (failed) reload();
  }
  async function confirm() {
    if (!preview || !reason || lock.current || failed) return;
    lock.current = true;
    setBusy(true);
    try {
      const result = await api.cancelCustomerOrder(preview, reason);
      if (result.id !== preview.id || result.status !== 'cancelled') throw new Error();
      setPreview(null);
      reload();
    } catch {
      setFailed(true);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const warning = 'Cancellation could not be confirmed. Refresh the order before trying again.';

  if (!info.summary) return info.message ? <p role="status" className="my-3 text-sm text-white">{info.message}</p> : null;
  return <>
    <button type="button" className="my-2 min-h-11 rounded-xl border border-[#B6FF00] px-5 font-bold text-[#B6FF00]"
      onClick={() => setPreview(order)}>Cancel Order</button>
    {preview && <dialog aria-label="Cancel order" ref={node => { if (node && !node.open) node.showModal(); }}
      onCancel={event => { event.preventDefault(); close(); }}
      className="m-auto max-h-[85dvh] w-[92vw] max-w-md overflow-y-auto rounded-2xl border border-[#393939] bg-[#121212] p-5 text-white backdrop:bg-black/80">
      <h2 className="text-xl font-bold">Cancel order #{preview.orderNumber}?</h2>
      <ul className="my-4 break-words">{preview.items.map((item,i) => <li key={i}>{item.quantity} x {item.name}</li>)}</ul>
      <p>Total {info.summary}</p>
      <p className="my-4 text-[#B6FF00]">{info.refund}</p>
      {failed ? <p role="alert">{warning}</p> :
        <label>Cancellation reason
          <select className="mt-2 block w-full rounded-lg border border-neutral-600 bg-black p-3" disabled={busy}
            value={reason} onChange={event => setReason(event.target.value)}>
            <option value="">Choose a reason</option>
            {cancellationReasons.map(value => <option key={value}>{value}</option>)}
          </select>
        </label>}
      <button type="button" className="mt-4 min-h-12 w-full" disabled={busy} onClick={close}>{failed ? 'Refresh order' : 'Keep Order'}</button>
      {!failed && <button type="button" className="min-h-12 w-full rounded-xl bg-[#B6FF00] font-bold text-black disabled:opacity-50"
        onClick={confirm} disabled={!reason || busy}>{busy ? 'Cancelling...' : 'Confirm Cancellation'}</button>}
    </dialog>}
  </>;
}

export function CafeRefundDetail({ transaction }) {
  const [message, setMessage] = useState('');
  const { cafeOrderId, referenceId } = transaction;
  useEffect(() => {
    if (!cafeOrderId || !referenceId) return;
    let stopped = false;
    let timer;
    async function check() {
      try {
        const data = await api.getCustomerOrder(cafeOrderId);
        if (stopped || data.id !== cafeOrderId || data.paymentReference !== referenceId) return;
        setMessage(data.status === 'cancelled' ? cancellationInfo(data).message : '');
        if (['REFUND_REQUESTED','REFUND_PENDING','REFUND_PROCESSING'].includes(data.cardRefundStatus)) {
          timer = setTimeout(check, 15000);
        }
      } catch {
        if (!stopped) setMessage('Refund status unavailable. Check My Orders.');
      }
    }
    check();
    return () => { stopped = true; clearTimeout(timer); };
  }, [cafeOrderId, referenceId]);
  return message ? <p role="status" className="p-3 text-sm text-[#B6FF00]">{message}</p> : null;
}
