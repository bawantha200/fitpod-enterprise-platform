import { useState } from 'react';
import {
  ArrowUpRight, CalendarDays, Coffee, Dumbbell, Home, Info, Mail, Menu, X,
} from 'lucide-react';
import {
  HEADER_BOOKING_CTA_ROUTE,
  isSafeHeaderLogoReference,
  headerNavigationDefinitions,
} from '../../models/pageSettingsModel';

const navigationIcons = { Home, CalendarDays, Info, Dumbbell, Coffee, Mail };

function Brand({ brand, compact = false }) {
  const [failedSource, setFailedSource] = useState('');
  const safeImageReference = isSafeHeaderLogoReference(brand.logoReference);
  return (
    <div className={`flex min-w-0 shrink-0 items-center ${compact ? 'gap-2' : 'gap-2.5'}`}>
      {!safeImageReference || failedSource === brand.logoReference
        ? <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-[#B6FF00]/70 bg-[#151515] text-sm font-black text-[#B6FF00]">F</span>
        : <img
          src={brand.logoReference}
          alt=""
          onError={() => setFailedSource(brand.logoReference)}
          className="h-10 w-10 shrink-0 rounded-full border border-[#B6FF00]/70 object-cover shadow-[0_0_18px_rgba(182,255,0,0.12)]"
        />}
      <span className="min-w-0 truncate text-[25px] font-extrabold tracking-[-1.4px] text-white">
        {brand.wordmark}<span className="ml-0.5 text-[#B6FF00]">.</span>
      </span>
    </div>
  );
}

function BookingCta({ label, mobile = false }) {
  return (
    <span
      title={`Protected destination: ${HEADER_BOOKING_CTA_ROUTE}`}
      className={mobile
        ? 'flex min-h-12 w-full min-w-0 items-center justify-center gap-2 rounded-xl bg-[#B6FF00] px-4 py-3 text-center text-sm font-extrabold text-black'
        : 'inline-flex min-w-0 items-center justify-center gap-2 rounded-full bg-[#B6FF00] px-4 py-3 text-center text-xs font-extrabold text-black'}
    >
      <span className="break-words">{label}</span><ArrowUpRight size={mobile ? 17 : 15} className="shrink-0" />
    </span>
  );
}

function DesktopPreview({ sections }) {
  const { brand, navigation, bookingCta } = sections;
  return (
    <div role="region" aria-label="Scrollable desktop header preview" tabIndex={0} className="max-w-full overflow-x-auto rounded-xl border border-white/10 bg-[#080908] text-white focus-visible:outline-2 focus-visible:outline-adm-lime">
      <div className="flex min-h-[82px] min-w-[860px] items-center gap-5 px-5">
        <Brand brand={brand} />
        <nav aria-label="Desktop preview navigation" className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto rounded-full border border-white/[0.08] bg-white/[0.035] p-1">
          {navigation.items.map((item) => (
            <span key={item.id} className="shrink-0 whitespace-nowrap rounded-full px-3 py-2.5 text-[13px] font-semibold text-white/75" title={`${item.label} · ${headerNavigationDefinitions.find(({ id }) => id === item.id)?.href}`}>
              {item.label}
            </span>
          ))}
        </nav>
        <BookingCta label={bookingCta.label} />
      </div>
    </div>
  );
}

function MobilePreview({ sections }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const { brand, navigation, bookingCta } = sections;
  return (
    <div className="mx-auto w-full max-w-[375px] overflow-hidden rounded-xl border border-white/10 bg-[#080908] text-white shadow-xl">
      <div className="flex h-[82px] items-center justify-between gap-3 border-b border-white/10 px-4">
        <Brand brand={brand} compact />
        <button
          type="button"
          onClick={() => setMenuOpen((open) => !open)}
          aria-label={menuOpen ? 'Close preview navigation menu' : 'Open preview navigation menu'}
          aria-expanded={menuOpen}
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-white"
        >
          {menuOpen ? <X size={21} /> : <Menu size={21} />}
        </button>
      </div>
      {menuOpen
        ? <nav aria-label="Mobile preview navigation" className="max-h-[420px] overflow-y-auto bg-[#0A0B09] px-4 pb-5 pt-3">
          <div className="flex flex-col gap-2">
            {navigation.items.map((item) => {
              const Icon = navigationIcons[headerNavigationDefinitions.find(({ id }) => id === item.id)?.icon];
              return <span key={item.id} title={`Protected destination: ${headerNavigationDefinitions.find(({ id }) => id === item.id)?.href}`} className="flex min-h-12 min-w-0 items-center gap-3 rounded-xl border border-white/[0.06] bg-white/[0.025] px-4 py-3 text-sm font-semibold text-white/80">
                <Icon size={18} strokeWidth={1.9} className="shrink-0" />
                <span className="break-words">{item.label}</span>
              </span>;
            })}
          </div>
          <div className="mt-3"><BookingCta label={bookingCta.label} mobile /></div>
        </nav>
        : <div className="p-5 text-center text-xs text-white/45">Menu closed · Toggle to preview mobile navigation</div>}
    </div>
  );
}

export default function PageSettingsHeaderPreview({ content }) {
  const [mode, setMode] = useState('desktop');
  return (
    <div className="space-y-3">
      <div className="flex gap-2" role="group" aria-label="Header preview mode">
        {['desktop', 'mobile'].map((previewMode) => (
          <button key={previewMode} type="button" onClick={() => setMode(previewMode)} aria-pressed={mode === previewMode} className={`rounded-lg border px-3 py-2 text-xs font-semibold capitalize ${mode === previewMode ? 'border-adm-lime bg-adm-lime/10 text-adm-lime' : 'border-adm-line bg-adm-chip text-adm-muted'}`}>
            {previewMode} preview
          </button>
        ))}
      </div>
      {mode === 'desktop' ? <DesktopPreview sections={content.sections} /> : <MobilePreview sections={content.sections} />}
      <p className="text-[11px] text-adm-muted">Preview only. Navigation is inert; the booking destination remains {HEADER_BOOKING_CTA_ROUTE} in application code.</p>
    </div>
  );
}
