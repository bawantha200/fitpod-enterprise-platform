import { ArrowRight } from 'lucide-react';
import { footerRouteMap } from '../../models/pageSettingsModel';

function PreviewLinks({ links }) {
  return (
    <div className="flex flex-col gap-3 text-sm text-[#A0A0A0]">
      {links.map((link) => (
        <span key={link.id} title={`Protected route: ${footerRouteMap[link.id]}`}>
          {link.label}
        </span>
      ))}
    </div>
  );
}

export default function PageSettingsFooterPreview({ content }) {
  const { brand, explore, discover, getInTouch, bottomRow } = content.sections;
  return (
    <footer className="@container border-t px-5 py-8 sm:px-7" style={{ backgroundColor: '#0A0A0A', borderColor: '#303030' }}>
      <div className="mx-auto max-w-[1440px]">
        <div className="grid gap-8 @md:grid-cols-2 @3xl:grid-cols-4 @3xl:gap-10">
          <div>
            <p className="text-3xl font-black">{brand.wordmark}</p>
            <p className="mt-4 max-w-xs whitespace-pre-wrap text-sm leading-7 text-[#A0A0A0]">{brand.description}</p>
          </div>

          {[{ id: 'explore', group: explore }, { id: 'discover', group: discover }].map(({ id, group }) => (
            <div key={id}>
              <h3 className="mb-4 text-sm font-bold">{group.heading}</h3>
              <PreviewLinks links={group.links} />
            </div>
          ))}

          <div>
            <h3 className="mb-4 text-sm font-bold">{getInTouch.heading}</h3>
            <p className="whitespace-pre-line text-sm leading-7 text-[#A0A0A0]">{getInTouch.messageLines.join('\n')}</p>
            <span className="mt-4 inline-flex items-center gap-2 text-sm font-bold text-[#B6FF00]">
              {getInTouch.ctaLabel}<ArrowRight size={16} />
            </span>
          </div>
        </div>

        <div className="mt-10 flex flex-col justify-between gap-3 border-t pt-5 text-xs text-[#A0A0A0] @sm:flex-row" style={{ borderColor: '#303030' }}>
          <p>© {new Date().getFullYear()} {bottomRow.copyrightWording}</p>
          <p>{bottomRow.slogan}</p>
        </div>
      </div>
    </footer>
  );
}
