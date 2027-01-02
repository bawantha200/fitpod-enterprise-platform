import { useEffect, useState } from 'react';
import auth from '../../../../shared/services/auth/authService';
import { getWalletTopup } from '../services/walletService';
import { topupFields } from '../models/topupFields';

export default function TopupDetails({ orderId }) {
  const [attempt, retry] = useState(0);
  const [response, setResponse] = useState(null);
  const owner = auth.getCurrentUser()?.id;
  useEffect(() => {
    if (!attempt || !orderId) return;
    const controller = new AbortController();
    const current = () => !controller.signal.aborted && auth.getCurrentUser()?.id === owner;
    const save = fields => {
      if (current()) setResponse({ fields, attempt, orderId, owner });
    };
    getWalletTopup(orderId, controller.signal, 8000).then(({ data }) =>
      save(data?.success ? topupFields(data.data, orderId) : null)
    ).catch(error => save(error.response?.status === 404 ? [] : null));
    return () => controller.abort();
  }, [attempt, orderId, owner]);
  if (!orderId) return null;
  const fields = response?.owner === owner && response?.orderId === orderId &&
    response?.attempt === attempt ? response.fields : undefined;
  const loading = !!attempt && fields === undefined;
  return <section className="my-3 min-w-0 rounded-xl bg-white/5 p-3 text-sm text-white" aria-label="Top-up payment details">
    <button type="button" className="py-2 font-semibold text-[#B6FF00]" disabled={loading}
      onClick={() => retry(value => value+1)}>
      {!attempt ? 'View payment details' : loading ? 'Checking payment…' : fields?.length ? 'Refresh details' : 'Retry'}
    </button>
    {fields === null && <p role="alert">Unable to verify payment. Check your connection or sign in again.</p>}
    {fields?.length === 0 && <p>No matching top-up found.</p>}
    {!!fields?.length && <div className="grid min-w-0 gap-3 sm:grid-cols-2" aria-live="polite">
      {fields.map(([label,value]) => <p key={label} className="min-w-0 break-all">
        <span className="block text-xs text-white/60">{label}</span>{value}
      </p>)}
    </div>}
  </section>;
}
