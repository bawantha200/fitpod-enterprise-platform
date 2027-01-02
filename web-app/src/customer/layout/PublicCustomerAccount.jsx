import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, LayoutDashboard, LogOut, Wallet } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import auth from '../../shared/services/auth/authService';
import { restore } from '../../shared/services/auth/customerSession';
import useCustomerSession from '../auth/useCustomerSession';
import { getWallet, walletBalance } from '../features/wallet/services/walletService';
import './publicAccount.css';

const money = new Intl.NumberFormat('en-LK', {
  style: 'currency', currency: 'LKR', currencyDisplay: 'code', minimumFractionDigits: 2,
});
const action = 'public-account-focus flex min-h-12 items-center gap-3 rounded-xl px-3 py-2 hover:bg-white/8';

function WalletSummary({ close, open, opening }) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(null);
  const balance = result?.opening === opening && result.attempt === attempt ? result.balance : undefined;
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const token = auth.getToken();
    const current = () => !controller.signal.aborted && auth.getToken() === token;
    getWallet(controller.signal).then(response => {
      if (current()) setResult({
        opening, attempt,
        balance: response.data?.success === false ? null : walletBalance(response.data?.data),
      });
    }).catch(() => {
      if (current()) setResult({ opening, attempt, balance: null });
    });
    return () => controller.abort();
  }, [attempt, open, opening]);

  return (
    <div className="my-1 rounded-xl border border-[#B6FF00]/20 bg-[#B6FF00]/5">
      <Link to="/wallet" onClick={close} className={action}>
        <Wallet size={19} aria-hidden="true" className="shrink-0 text-[#B6FF00]" />
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-medium text-white/75">Wallet Balance</span>
          <span role="status" className="block wrap-anywhere text-sm font-semibold tabular-nums text-[#B6FF00]">
            {balance === undefined ? <><span className="sr-only">Loading balance</span><span aria-hidden="true" className="mt-1 block h-4 w-24 rounded bg-white/15 motion-safe:animate-pulse" /></>
              : balance === null ? 'Temporarily unavailable' : money.format(balance)}
          </span>
        </span>
        <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-white/60" />
      </Link>
      {balance === null && <button type="button" className="public-account-focus min-h-11 rounded-lg px-3 text-xs font-semibold text-white/80 underline"
        onClick={() => setAttempt(value => value + 1)}>Retry balance</button>}
    </div>
  );
}

function CustomerMenu({ user, onOpen }) {
  const [open, setOpen] = useState(false);
  const [opening, setOpening] = useState(0);
  const [photo, setPhoto] = useState(null);
  const [logout, setLogout] = useState('idle');
  const pending = useRef(false);
  const root = useRef(null);
  const trigger = useRef(null);
  const dashboard = useRef(null);
  const panelId = useId();
  const navigate = useNavigate();
  const parts = user.name?.trim().split(/\s+/).filter(Boolean) ?? [];
  const surname = parts.length > 1 ? [...parts.at(-1)][0] : '';
  const initials = ((parts[0] ? [...parts[0]][0] : 'F') + surname).toUpperCase();
  const displayName = parts[0] ? parts[0] + (surname ? ` ${surname}.` : '') : 'FitPod customer';

  useEffect(() => {
    const controller = new AbortController();
    const token = auth.getToken();
    let url;
    auth.getProfilePhoto(controller.signal).then(blob => {
      if (controller.signal.aborted || auth.getToken() !== token || !blob?.type.startsWith('image/')) return;
      url = URL.createObjectURL(blob);
      setPhoto(url);
    }).catch(() => {});
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    dashboard.current?.focus({ preventScroll: true });
    function outside(event) {
      if (!root.current?.contains(event.target)) setOpen(false);
    }
    function escape(event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        trigger.current?.focus({ preventScroll: true });
      }
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  async function signOut() {
    if (pending.current) return;
    const token = auth.getToken();
    pending.current = true;
    setLogout('working');
    try {
      await auth.logout();
      if (auth.getToken()) return;
      setOpen(false);
      navigate('/', { replace: true });
    } catch {
      if (auth.getToken() === token) setLogout('failed');
    } finally {
      pending.current = false;
    }
  }

  const avatar = <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-full border border-[#B6FF00]/30 bg-[#252d1d] text-xs font-bold text-[#d4efaa]">
    {photo ? <img src={photo} alt="" className="size-full object-cover" onError={() => setPhoto(null)} /> : initials}
  </span>;

  return (
    <div ref={root} className="xl:relative" onBlur={event => {
      if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }}>
      <button ref={trigger} type="button" aria-label="Customer account" aria-expanded={open} aria-controls={open ? panelId : undefined}
        className="public-account-focus flex h-11 w-16 items-center justify-center gap-1 rounded-full border border-white/15 hover:border-[#B6FF00]/50"
        onClick={() => {
          if (!open) {
            onOpen();
            setOpening(value => value + 1);
          }
          setOpen(!open);
        }}>
        {avatar}<ChevronDown size={13} aria-hidden="true" className="text-white/65" />
      </button>
      <div id={panelId} role="group" aria-label={open ? 'Customer account menu' : undefined}
        aria-hidden={!open} inert={!open} data-open={open} className="public-account-panel">
        <div className="mb-1 flex min-w-0 items-center gap-3 border-b border-white/10 px-3 pt-2 pb-4">
          {avatar}
          <div className="min-w-0">
            <p className="truncate text-sm font-bold" title={user.name}>
              <span className="sr-only">{user.name || displayName}</span>
              <span aria-hidden="true">{displayName}</span>
            </p>
            <p className="truncate text-xs text-white/65" title={user.email}>{user.email}</p>
          </div>
        </div>
        <Link ref={dashboard} to="/customer/home" onClick={() => setOpen(false)} className={action}>
          <LayoutDashboard size={19} aria-hidden="true" className="shrink-0 text-[#B6FF00]" />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">My FitPod</span>
            <span className="block text-xs text-white/65">Your personal dashboard</span>
          </span>
          <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-white/60" />
        </Link>
        <WalletSummary close={() => setOpen(false)} open={open} opening={opening} />
        <div className="mt-2 border-t border-white/10 pt-1">
          {logout === 'failed' && <p role="alert" className="px-3 py-2 text-xs text-red-200">Sign-out could not be confirmed. Try again.</p>}
          <button type="button" onClick={signOut} disabled={logout === 'working'} className={action + ' w-full text-sm font-semibold text-red-200'}>
            <LogOut size={18} aria-hidden="true" />{logout === 'working' ? 'Signing out…' : 'Sign Out'}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function PublicCustomerAccount({ onOpen }) {
  const { status, user, retry } = useCustomerSession();
  const secondary = 'public-account-focus grid h-11 w-16 place-items-center rounded-full border border-white/20 text-xs font-semibold text-white hover:border-white/50';
  if (status === 'authenticated') return <CustomerMenu key={user.id} user={user} onOpen={onOpen} />;
  if (retry) return <button type="button" className={secondary} aria-label="Retry checking your customer session" onClick={() => restore(true)}>Retry</button>;
  if (status === 'initializing') return <span className={secondary} role="status"><span className="sr-only">Checking customer session</span><span className="size-5 rounded-full bg-white/15 motion-safe:animate-pulse" /></span>;
  return <Link className={secondary} to="/login">Sign In</Link>;
}
