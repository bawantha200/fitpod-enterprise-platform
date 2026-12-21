/**
 * BackLink.jsx  (View component)
 * A small "<- text" link at the top of a page.
 */
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';

export default function BackLink({ to, children }) {
  return (
    <Link to={to} className="mb-6 inline-flex items-center gap-2 text-sm font-medium text-[#a0a0a0] transition hover:text-white focus-visible:outline-2 focus-visible:outline-[#b6ff00]">
      <ArrowLeft size={18} aria-hidden="true" />
      {children}
    </Link>
  );
}
