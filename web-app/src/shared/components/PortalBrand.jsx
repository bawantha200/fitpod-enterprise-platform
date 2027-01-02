import { useState } from 'react';
import './portalBrand.css';

function PortalLogo({ src, compact }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="portal-brand-logo">
      {src && !failed ? (
        <img src={src} alt={compact ? '.FitPod' : ''} onError={() => setFailed(true)} />
      ) : (
        <span className="portal-brand-fallback" role={compact ? 'img' : undefined}
          aria-label={compact ? '.FitPod' : undefined} aria-hidden={compact ? undefined : true}>
          <span>.</span>F
        </span>
      )}
    </span>
  );
}

export default function PortalBrand({ id, logo, compact = false }) {
  return (
    <div id={id} className="portal-brand flex shrink-0 items-center gap-2.5">
      <PortalLogo key={logo} src={logo} compact={compact} />
      {!compact && <span className="portal-brand-wordmark"><span>.</span>FitPod</span>}
    </div>
  );
}
