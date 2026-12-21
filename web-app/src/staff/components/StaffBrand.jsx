import { createInitialHeaderContent } from '../../shared/models/website-content/websiteContentContract';

const { logoReference } = createInitialHeaderContent().sections.brand;

export default function StaffBrand({ compact = false }) {
  return (
    <div className="flex shrink-0 items-center gap-2.5">
      <img src={logoReference} alt={compact ? '.FitPod' : ''} width="40" height="40"
        className="size-10 rounded-full border border-adm-lime/70 object-cover shadow-[0_0_18px_rgba(182,255,0,0.12)]" />
      {!compact && (
        <span className="text-[25px] font-extrabold tracking-[-1.4px]"><span className="text-adm-lime">.</span>FitPod</span>
      )}
    </div>
  );
}
