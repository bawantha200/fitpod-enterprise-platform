import BookingAction from './BookingAction';
import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useWebsiteContent } from '../features/website/viewmodels/WebsiteContentProvider';

const GREEN = '#B6FF00';
const BORDER = '#303030';
const MUTED = '#A0A0A0';

const Footer = ({ legalLinks } = {}) => {
  const sections = useWebsiteContent('shared-footer')?.sections;
  const exploreLinks = sections?.explore?.links || [
    { id: 'home', label: 'Home' }, { id: 'about', label: 'About Us' },
    { id: 'services', label: 'Services' }, { id: 'ourPod', label: 'Our Pod' },
  ];
  const discoverLinks = sections?.discover?.links || [
    { id: 'cafe', label: 'Cafe' }, { id: 'contact', label: 'Contact Us' },
    { id: 'booking', label: 'Book Your Pod' }, { id: 'login', label: 'Sign In' },
  ];
  const footerRoutes = {
    home: '/', about: '/about', services: '/services', ourPod: '/our-pod',
    cafe: '/cafe', contact: '/contact', login: '/login',
  };
  const messageLines = sections?.getInTouch?.messageLines || [
    'Have questions about FitPod?', "We'd love to hear from you.",
  ];
  if (legalLinks) {
    return (
      <footer className="border-t border-white/10 bg-[#0A0A0A] px-5 py-6 text-sm text-white/65 sm:px-8">
        <div className="mx-auto flex max-w-[1200px] flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} FitPod.</p>
          <nav className="flex flex-wrap gap-x-6 gap-y-2" aria-label="Legal">
            {legalLinks}
          </nav>
        </div>
      </footer>
    );
  }
  return (
    <footer
      className="border-t px-6 py-12 md:px-10 lg:px-16"
      style={{ backgroundColor: '#0A0A0A', borderColor: BORDER }}
    >
      <div className="mx-auto max-w-[1440px]">
        <div className="grid gap-12 md:grid-cols-2 lg:grid-cols-4">
          <div>
            <Link to="/" className="text-3xl font-black">
              {sections?.brand?.wordmark || 'fitpod'}
            </Link>

            <p
              className="mt-5 max-w-xs text-sm leading-7"
              style={{ color: MUTED }}
            >
              {sections?.brand?.description || 'Your private fitness space. Train your way, at your pace.'}
            </p>
          </div>

          <div>
            <h4 className="mb-5 text-sm font-bold">{sections?.explore?.heading || 'Explore'}</h4>
            <div className="flex flex-col gap-3 text-sm" style={{ color: MUTED }}>
              {exploreLinks.map(({ id, label }) => <Link key={id} to={footerRoutes[id]} className="hover:text-[#B6FF00]">{label}</Link>)}
            </div>
          </div>

          <div>
            <h4 className="mb-5 text-sm font-bold">{sections?.discover?.heading || 'Discover'}</h4>
            <div className="flex flex-col gap-3 text-sm" style={{ color: MUTED }}>
              {discoverLinks.map(({ id, label }) => id === 'booking'
                ? <BookingAction key={id} className="self-start text-left hover:text-[#B6FF00]">{label}</BookingAction>
                : <Link key={id} to={footerRoutes[id]} className="hover:text-[#B6FF00]">{label}</Link>)}
            </div>
          </div>

          <div>
            <h4 className="mb-5 text-sm font-bold">{sections?.getInTouch?.heading || 'Get in touch'}</h4>

            <p className="text-sm leading-7" style={{ color: MUTED }}>
              {messageLines[0]}
              <br />
              {messageLines[1]}
            </p>

            <Link
              to="/contact"
              className="mt-4 inline-flex items-center gap-2 text-sm font-bold"
              style={{ color: GREEN }}
            >
              {sections?.getInTouch?.ctaLabel || 'Contact Us'} <ArrowRight size={16} />
            </Link>
          </div>
        </div>

        <div
          className="mt-14 flex flex-col justify-between gap-4 border-t pt-7 text-xs sm:flex-row"
          style={{ borderColor: BORDER, color: MUTED }}
        >
          <p>© {new Date().getFullYear()} {sections?.bottomRow?.copyrightWording || 'FitPod. All rights reserved.'}</p>
          <p>{sections?.bottomRow?.slogan || 'YOUR SPACE. YOUR PACE.'}</p>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
