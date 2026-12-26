import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Link, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { House, Users, CalendarDays, Plus, Coffee, Wallet, User, Headphones, Bell, PanelLeft, LogOut, X } from 'lucide-react';
import auth from '../../shared/services/auth/authService';
import './customer.css';
import CustomerMobileLayout from './CustomerMobileLayout';
import { customerLoginPath } from '../auth/returnPath';

const phoneQuery = '(max-width: 767px), (max-height: 500px) and (max-width: 960px) and (pointer: coarse)';
const media = typeof window !== 'undefined' && window.matchMedia(phoneQuery);
const isPhone = () => media.matches;
function subscribe(callback) {
  media.addEventListener('change', callback);
  return () => media.removeEventListener('change', callback);
}

const home = '/customer/home';
const items = [
  ['Home', House, home], ['My Bookings', CalendarDays, '/customer/bookings'],
  ['New Booking', Plus, '/customer/booking/new'], ['Invitations', Users, '/customer/invitations'], ['Café', Coffee, '/cafe-order'],
  ['Wallet', Wallet, '/wallet'], ['Profile', User], ['Customer Support', Headphones, '/contact'],
];

export default function CustomerLayout() {
  const { pathname, search, hash } = useLocation();
  const bookings = /^\/customer\/bookings(?:\/|$)/i.test(pathname);
  const cafe = pathname === '/cafe-order' || pathname.startsWith('/cafe-order/');
  const mobile = useSyncExternalStore(subscribe, isPhone, () => false);
  const navigate = useNavigate();
  const [compact, setCompact] = useState(false);
  const [panel, setPanel] = useState('');
  const [profile, setProfile] = useState(null);
  const dialog = useRef(null);
  let user;
  try { user = auth.getCurrentUser(); } catch { user = null; }
  useLayoutEffect(() => {
    if (bookings && pathname.split('/')[3] && !pathname.split('/')[4] && !isPhone()) return;
    if (['#plan', '#bookings', '#activity'].includes(hash)) {
      const section = document.getElementById(hash.slice(1));
      section?.focus({ preventScroll: true });
      section?.scrollIntoView();
    }
    else window.scrollTo({ top: 0, behavior: 'instant' });
  }, [pathname, hash, bookings]);

  useEffect(() => {
    if (panel) dialog.current?.showModal();
  }, [panel]);

  const customerId = user?.id;
  useEffect(() => {
    if (panel !== 'Profile' || !customerId) return;
    const request = new AbortController();
    auth.getCustomerProfile(request.signal).then(customer => {
      if (!request.signal.aborted && customer?.id === customerId) setProfile(customer);
    }).catch(() => {});
    return () => request.abort();
  }, [panel, customerId]);

  if (!auth.getToken() || user?.userType !== 'CUSTOMER') {
    return <Navigate replace to={customerLoginPath(pathname + search + hash)} />;
  }
  function show(title) {
    setPanel(title);
  }
  const name = user.name?.trim() || 'Customer';
  const emailDetails = profile && profile.id === customerId ? profile : user;
  return (
    <div className={mobile ? 'customer-shell cp-phone' : 'customer-shell cp-wide' + (compact ? ' compact' : '')}>
      {!mobile && (
      <nav aria-label="Customer">
        <Link to={home} className="cp-brand" aria-label=".FitPod home">.F<span>itPod</span></Link>
        {items.map(([label, Icon, to]) => {
          const content = <><Icon size={20} /><span>{label}</span></>;
          const props = { title: label, 'aria-label': label };
          return to ? <Link key={label} {...props} to={to}
            aria-current={(bookings ? to === '/customer/bookings' : cafe ? to === '/cafe-order' : to === pathname + hash) ? 'page' : undefined}>{content}</Link>
            : <button key={label} {...props} onClick={() => show(label)}>{content}</button>;
        })}
      </nav>)}
      <div className="cp-body">
        {mobile ? <CustomerMobileLayout show={show} panel={panel} /> : <header className="cp-bar">
          <button className="cp-toggle" aria-label="Toggle sidebar" aria-expanded={!compact}
            onClick={() => setCompact(!compact)}><PanelLeft size={19} /></button>
          <strong>{pathname.startsWith('/customer/invitations') ? 'Invitations' : bookings ? 'My Bookings' : pathname === '/customer/booking/new' ? 'New Booking' : pathname === '/wallet' ? 'Wallet' : cafe ? 'Café' : 'Home'}</strong>
          <Link className="ml-auto" to="/wallet" aria-label="Wallet"><Wallet size={20} /></Link>
          <button aria-label="Notifications" onClick={() => show('Notifications')}><Bell size={20} /></button>
          <button className="cp-avatar" aria-label="Open profile" onClick={() => show('Profile')}>{name[0].toUpperCase()}</button>
        </header>}
        <div className="cp-content"><Outlet context={{ name, show, mobile }} /></div>
      </div>
      {panel && <dialog onClose={() => setPanel('')} className="cp-card" ref={dialog} aria-label={panel}>
        <button className="float-right" aria-label="Close" onClick={() => dialog.current.close()}><X /></button>
        <h2>{panel}</h2>
        {panel === 'Profile' ? <>
          <p>{name}<br />{emailDetails.pendingContactEmail ?? emailDetails.email}</p>
          {emailDetails.emailVerificationStatus === 'unverified' && <section className="mt-4">
            <span className="text-sm font-semibold text-amber-300">Unverified</span>
            <h3 className="mt-2 font-semibold">Verify your email address</h3>
            <p>Your email address has not been verified. Please verify your email to keep your account secure.</p>
            <button type="button" disabled aria-describedby="email-verification-unavailable">Verify email</button>
            <p id="email-verification-unavailable">Email verification is currently unavailable.</p>
          </section>}
          {emailDetails.emailVerificationStatus === 'verified' && <span className="text-sm font-semibold">Verified</span>}
          <div className="grid gap-4 mt-6">
            <button onClick={() => setPanel('Friends')}>Friends</button>
            <button onClick={() => setPanel('Order history')}>Order history</button>
            <Link to="/contact">Customer Support</Link>
            <button onClick={() => { auth.logout(); navigate('/login', { replace: true }); }}><LogOut size={16} /> Sign out</button>
          </div>
        </> : <p>{panel} {panel === 'Order history' ? 'is' : 'are'} unavailable on the web. Check the FitPod app.</p>}
      </dialog>}
    </div>
  );
}
