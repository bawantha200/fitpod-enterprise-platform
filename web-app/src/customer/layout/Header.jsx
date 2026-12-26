import { useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import {
  ArrowUpRight,
  CalendarDays,
  Coffee,
  Dumbbell,
  Home,
  Info,
  Mail,
  Menu,
  X,
} from 'lucide-react';
import { useWebsiteContent } from '../features/website/viewmodels/WebsiteContentProvider';

const navLinks = [
  { id: 'home', label: 'Home', href: '/', icon: Home, end: true },
  { id: 'bookings', label: 'Bookings', href: '/our-pod', icon: CalendarDays },
  // { label: 'Wallet', href: '/wallet', icon: Wallet },
  { id: 'about', label: 'About Us', href: '/about', icon: Info },
  { id: 'services', label: 'Services', href: '/services', icon: Dumbbell },
  { id: 'cafe', label: 'Cafe', href: '/cafe', icon: Coffee },
  { id: 'contact', label: 'Contact Us', href: '/contact', icon: Mail },
];

const Header = () => {
  const publishedContent = useWebsiteContent('shared-header')?.sections;
  const navigationLabels = Object.fromEntries(
    (publishedContent?.navigation?.items || []).map(({ id, label }) => [id, label])
  );
  const brand = publishedContent?.brand;
  const bookingLabel = publishedContent?.bookingCta?.label || 'Book Your Pod';
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const closeMobileMenu = () => setIsMobileMenuOpen(false);

  const linkClasses = ({ isActive }) =>
    `group inline-flex items-center gap-2 rounded-full px-3 py-2.5 text-[13px] font-semibold tracking-[0.01em] transition-colors duration-200 ${
      isActive
        ? 'bg-[#B6FF00]/10 text-[#B6FF00]'
        : 'text-white/75 hover:bg-white/[0.06] hover:text-[#B6FF00]'
    }`;

  return (
    <header className="absolute inset-x-0 top-0 z-50 border-b border-white/10 bg-[#080908]/95 text-white shadow-[0_12px_35px_rgba(0,0,0,0.22)] backdrop-blur-xl">
      <div className="mx-auto flex h-[82px] min-w-0 max-w-[1440px] items-center justify-between gap-3 overflow-hidden px-5 sm:gap-5 sm:px-8 xl:px-12">
        <Link
          to="/"
          onClick={closeMobileMenu}
          aria-label="FitPod home"
          className="inline-flex min-w-0 shrink items-center gap-2.5"
        >
          <img
            src={brand?.logoReference || '/images/fitpod-logo.jpg'}
            alt=""
            className="h-10 w-10 rounded-full border border-[#B6FF00]/70 object-cover shadow-[0_0_18px_rgba(182,255,0,0.12)]"
          />
          <span className="min-w-0 break-words [overflow-wrap:anywhere] text-[25px] font-extrabold tracking-[-1.4px] text-white sm:text-[27px]">
            {brand?.wordmark || 'fitpod'}<span className="ml-0.5 text-[#B6FF00]">.</span>
          </span>
        </Link>

        <nav
          aria-label="Main navigation"
          className="hidden min-w-0 max-w-[52vw] items-center gap-0.5 overflow-x-auto rounded-full border border-white/[0.08] bg-white/[0.035] p-1 xl:flex"
        >
          {navLinks.map(({ label, href, end, id }) => (
            <NavLink
              key={label}
              to={href}
              end={end}
              className={(state) => `${linkClasses(state)} shrink-0 whitespace-nowrap`}
            >
              {navigationLabels[id] || label}
            </NavLink>
          ))}
        </nav>

        <div className="hidden shrink-0 items-center gap-3 xl:flex">
          <Link
            to="/our-pod"
            className="inline-flex items-center gap-2 rounded-full bg-[#B6FF00] px-5 py-3 text-[12px] font-extrabold text-black shadow-[0_6px_22px_rgba(182,255,0,0.12)] transition hover:bg-white"
          >
            {bookingLabel} <ArrowUpRight size={15} strokeWidth={2.5} />
          </Link>
        </div>

        <button
          type="button"
          onClick={() => setIsMobileMenuOpen((open) => !open)}
          aria-label={isMobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          aria-expanded={isMobileMenuOpen}
          aria-controls="mobile-navigation"
          className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-white transition hover:border-[#B6FF00]/50 hover:text-[#B6FF00] xl:hidden"
        >
          {isMobileMenuOpen ? <X size={21} /> : <Menu size={21} />}
        </button>
      </div>

      {isMobileMenuOpen && (
        <nav
          id="mobile-navigation"
          aria-label="Mobile navigation"
          className="absolute inset-x-0 top-full max-h-[calc(100vh-82px)] overflow-y-auto border-b border-white/10 bg-[#0A0B09]/[0.98] px-5 pb-5 pt-3 shadow-2xl backdrop-blur-xl sm:px-8 xl:hidden"
        >
          {/* One link under another (single column) */}
          <div className="mx-auto flex max-w-[720px] flex-col gap-2">
            {navLinks.map(({ label, href, icon: Icon, end, id }) => (
              <NavLink
                key={label}
                to={href}
                end={end}
                onClick={closeMobileMenu}
                className={({ isActive }) =>
                  `flex min-h-12 w-full items-center gap-3 rounded-xl border px-4 py-3 text-sm font-semibold transition-colors ${
                    isActive
                      ? 'border-[#B6FF00]/25 bg-[#B6FF00]/10 text-[#B6FF00]'
                      : 'border-white/[0.06] bg-white/[0.025] text-white/80 hover:border-white/15 hover:text-white'
                  }`
                }
              >
                <Icon size={18} strokeWidth={1.9} />
                {navigationLabels[id] || label}
              </NavLink>
            ))}
          </div>

          <div className="mx-auto mt-3 max-w-[720px]">
            <Link
              to="/our-pod"
              onClick={closeMobileMenu}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#B6FF00] px-4 py-3 text-sm font-extrabold text-black transition hover:bg-white"
            >
              {bookingLabel} <ArrowUpRight size={17} />
            </Link>
          </div>
        </nav>
      )}
    </header>
  );
};

export default Header;
