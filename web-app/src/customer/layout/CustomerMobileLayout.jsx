import { Link, NavLink, useLocation } from 'react-router-dom';
import { House, CalendarDays, Plus, Coffee, User, Headphones, Wallet, Bell } from 'lucide-react';
import './mobile.css';

const home = '/customer/home';
const tabs = [
  ['Home', House, home], ['Bookings', CalendarDays, '/customer/bookings'],
  ['Create booking', Plus, '/customer/booking/new'], ['Cafe', Coffee, '/cafe-order'], ['Profile', User, '/profile'],
];

export default function CustomerMobileLayout({ panel }) {
  const { pathname } = useLocation();
  return <>
    <header className="phone-header">
      <Link to={home} className="phone-brand"><span>.</span>FitPod</Link>
      <NavLink to="/contact" aria-label="Customer Support"><Headphones /></NavLink>
      <NavLink to="/wallet" aria-label="Wallet"><Wallet /></NavLink>
      <NavLink aria-label="Group invitations" to="/customer/invitations"><Bell /></NavLink>
    </header>
    <nav aria-label="Customer" className="phone-tabs">
      {tabs.map(([label, Icon, to]) => {
        const create = Icon === Plus;
        return <Link key={label} to={to} aria-label={label}
          aria-current={!panel && (pathname === to || pathname.startsWith(to + '/') ||
            (pathname === '/friends' && to === '/profile')) ? 'page' : undefined}>
          {create ? <span><Icon /></span> : <><Icon />{label}</>}
        </Link>;
      })}
    </nav>
  </>;
}
