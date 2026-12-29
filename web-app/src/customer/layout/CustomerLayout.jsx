import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Link, Navigate, Outlet, useLocation } from 'react-router-dom';
import { House, Users, CalendarDays, Plus, Coffee, Wallet, User, Headphones, Bell, PanelLeft, X } from 'lucide-react';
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
  ['Wallet', Wallet, '/wallet'], ['Profile', User, '/profile'], ['Customer Support', Headphones, '/contact'],
];

export default function CustomerLayout({ guest }) {
  const { pathname, search, hash } = useLocation();
  const bookings = /^\/customer\/bookings(?:\/|$)/i.test(pathname);
  const wallet = pathname === '/wallet' || pathname.startsWith('/wallet/');
  const cafe = pathname === '/cafe-order' || pathname.startsWith('/cafe-order/');
  const mobile = useSyncExternalStore(subscribe, isPhone, () => false);
  const [compact, setCompact] = useState(false);
  const [panel, setPanel] = useState('');
  const [, setCustomerRevision] = useState(0);
  const refreshCustomer = useCallback(() => setCustomerRevision(version => version + 1), []);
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

  if (!auth.getToken() || user?.userType !== 'CUSTOMER') {
    return <Navigate replace to={customerLoginPath(pathname + search + hash)} />;
  }
  function show(title) {
    setPanel(title);
  }
  const name = user.name?.trim() || 'Customer';
  const activePath = pathname === '/friends' ? '/profile' : pathname.replace(/\/$/, '');
  const current = items.find(([, , path]) => activePath === path || activePath.startsWith(path + '/'));
  return (
    <div className={mobile ? 'customer-shell cp-phone' : 'customer-shell cp-wide' + (compact ? ' compact' : '')}>
      {!mobile && (
      <nav aria-label="Customer">
        <Link to={home} className="cp-brand" aria-label=".FitPod home">.F<span>itPod</span></Link>
        {items.map(item => {
          const [label, Icon, to] = item;
          const content = <><Icon size={20} /><span>{label}</span></>;
          const props = { title: label, 'aria-label': label };
          return to ? <Link key={label} {...props} to={to}
            aria-current={(bookings ? to === '/customer/bookings' : cafe ? to === '/cafe-order' : wallet ? to === '/wallet' : current ? current === item : to === pathname + hash) ? 'page' : undefined}>{content}</Link>
            : <button key={label} {...props} onClick={() => show(label)}>{content}</button>;
        })}
      </nav>)}
      <div className="cp-body">
        {mobile ? <CustomerMobileLayout panel={panel} /> : <header className="cp-bar">
          <button className="cp-toggle" aria-label="Toggle sidebar" aria-expanded={!compact}
            onClick={() => setCompact(!compact)}><PanelLeft size={19} /></button>
          <strong>{pathname.startsWith('/customer/invitations') ? 'Invitations' : bookings ? 'My Bookings' : pathname === '/customer/booking/new' ? 'New Booking' : wallet ? 'Wallet' : cafe ? 'Café' : 'Home'}</strong>
          <Link className="ml-auto" to="/wallet" aria-label="Wallet"><Wallet size={20} /></Link>
          <button aria-label="Notifications" onClick={() => show('Notifications')}><Bell size={20} /></button>
          <Link to="/profile" className="cp-avatar" aria-label="Open profile">{name[0].toUpperCase()}</Link>
        </header>}
        <div className={guest ? 'cp-content cp-public' : 'cp-content'}><Outlet context={{ name, show, mobile, refreshCustomer }} /></div>
      </div>
      {panel && <dialog onClose={() => setPanel('')} className="cp-card" ref={dialog} aria-label={panel}>
        <button className="float-right" aria-label="Close" onClick={() => dialog.current.close()}><X /></button>
        <h2>{panel}</h2>
        <p>{panel} are unavailable on the web. Check the FitPod app.</p>
      </dialog>}
    </div>
  );
}
