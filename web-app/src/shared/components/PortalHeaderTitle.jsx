import { useEffect, useState } from 'react';
import { formatPortalClock, startPortalClock } from './portalClock';

function PortalClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => startPortalClock(setNow), []);
  const { date, time } = formatPortalClock(now);
  return (
    <time dateTime={now.toISOString()} className="portal-header-clock mt-0.5 flex flex-wrap items-center gap-x-1 text-[11px] leading-tight text-adm-muted tabular-nums">
      <span className="min-w-0">{date}</span>
      <span className="whitespace-nowrap"><span aria-hidden="true">· </span>{time}</span>
    </time>
  );
}

export default function PortalHeaderTitle({ title }) {
  return (
    <div className="min-w-0 py-1">
      <h1 className="truncate text-sm leading-tight font-medium" title={title}>{title}</h1>
      <PortalClock />
    </div>
  );
}
