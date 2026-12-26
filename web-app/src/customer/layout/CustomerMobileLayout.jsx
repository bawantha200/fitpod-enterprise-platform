import { Link, useLocation } from 'react-router-dom';
import { House, CalendarDays, Plus, Coffee, User, UserRound, Wallet, Bell } from 'lucide-react';
import './mobile.css';

const home = '/customer/home';
const tabs = [
  ['Home', House, home], ['Bookings', CalendarDays, '/customer/bookings'],
  ['Create booking', Plus, '/customer/booking/new'], ['Cafe', Coffee, '/cafe-order'], ['Profile', User],
];

export default function CustomerMobileLayout({ show, panel }) {
  const { pathname, hash } = useLocation();
  const bookings = /^\/customer\/bookings(?:\/|$)/i.test(pathname);
  const cafe = pathname === '/cafe-order' || pathname.startsWith('/cafe-order/');
  const wallet = pathname === '/wallet';
  return <>
    {!bookings && !pathname.startsWith('/customer/invitations') && !/^\/customer\/booking\/new\/?$/i.test(pathname) && <header className="phone-header">
      <Link to={home} className="phone-brand"><span>.</span>FitPod</Link>
      {!wallet && <Link to="/wallet" aria-label="Wallet"><Wallet /></Link>}
      <Link aria-label="Group invitations" to="/customer/invitations"><Bell /></Link>
      {wallet && <button aria-label="Open profile" onClick={() => show('Profile')}><UserRound /></button>}
    </header>}
    <nav aria-label="Customer" className="phone-tabs">
      {tabs.map(([label, Icon, to]) => {
        if (!to) return <button key={label} onClick={() => show(label)} aria-pressed={panel === label}>
          <Icon />{label}</button>;
        const create = Icon === Plus;
        return <Link key={label} to={to} aria-label={label}
          aria-current={(bookings ? to === '/customer/bookings' : cafe ? to === '/cafe-order' : to === pathname + hash) && !panel ? 'page' : undefined}>
          {create ? <span><Icon /></span> : <><Icon />{label}</>}
        </Link>;
      })}
    </nav>
  </>;
}
