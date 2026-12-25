import { useState } from 'react';

export function BarChart({ data, height = 120, format = (v) => v }) {
  const max = Math.max(...data.map((d) => d.value), 1);
  return (
    <div>
      <div className="flex items-end gap-1.5" style={{ height }}>
        {data.map((d, i) => (
          <div key={`${d.label}-${i}`} className="flex h-full flex-1 items-end" title={`${d.label}: ${format(d.value)}`}>
            <div
              className={`w-full rounded-t-sm ${i === data.length - 1 ? 'bg-adm-lime' : 'bg-adm-bar'}`}
              style={{ height: `${Math.max((d.value / max) * 100, 2)}%` }}
            />
          </div>
        ))}
      </div>
      <div className="mt-2 flex gap-1.5">
        {data.map((d, i) => (
          <span key={`${d.label}-${i}`} className="flex-1 truncate text-center text-[10px] text-adm-muted">{d.label}</span>
        ))}
      </div>
    </div>
  );
}

// series: [{ name, color, values }]
export function LineChart({ labels, series, height = 200, format = (v) => v }) {
  const [hover, setHover] = useState(null);
  const W = 600;
  const max = Math.max(...series.flatMap((s) => s.values), 1) * 1.22;
  const x = (i) => (labels.length > 1 ? 18 + (i / (labels.length - 1)) * (W - 36) : W / 2);
  const y = (v) => height - (v / max) * height;
  const step = Math.max(1, Math.ceil(labels.length / 6));
  const boundary = i => i === 0 ? 0 : i === labels.length ? W : (x(i-1) + x(i)) / 2;

  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-4">
        {series.map((s) => (
          <span key={s.name} className="flex items-center gap-1.5 text-[11px] text-adm-muted">
            <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />
            {s.name}
          </span>
        ))}
      </div>
      <div className="relative" onMouseLeave={() => setHover(null)}>
        <svg viewBox={`0 0 ${W} ${height}`} preserveAspectRatio="none" className="w-full overflow-visible" style={{ height }} role="img" aria-label="Trend chart">
          {[0.25, 0.5, 0.75].map((g) => (
            <line key={g} x1="0" x2={W} y1={height * g} y2={height * g} stroke="#303030" strokeWidth="1" vectorEffect="non-scaling-stroke" />
          ))}
          {series.map((s) => (
            <g key={s.name}>
              <polyline
                fill="none"
                stroke={s.color}
                strokeWidth="2.5"
                strokeLinejoin="round"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
                points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')}
              />
              {s.values.map((v, i) => <g key={i} fill={s.color}>
                <circle cx={x(i)} cy={y(v)} r="3.5" />
                {labels.length <= 8 && series.length === 1 && <text x={x(i)} y={y(v)-9} textAnchor="middle" fontSize="12">{format(v)}</text>}
              </g>)}
            </g>
          ))}
          {hover !== null && <line x1={x(hover)} x2={x(hover)} y1="0" y2={height} stroke="#555" strokeWidth="1" vectorEffect="non-scaling-stroke" />}
          {labels.map((l, i) => (
            <rect key={l + i} x={boundary(i)} y="0" width={boundary(i+1)-boundary(i)} height={height} fill="transparent" onMouseEnter={() => setHover(i)} />
          ))}
        </svg>
        {hover !== null && (
          <div
            className="pointer-events-none absolute top-0 z-10 rounded-lg border border-adm-line bg-adm-side px-2.5 py-2 text-[11px] shadow-lg"
            style={{ left: `${(x(hover) / W) * 100}%`, transform: `translateX(${hover > labels.length / 2 ? '-105%' : '5%'})` }}
          >
            <p className="mb-1 font-semibold text-white">{labels[hover]}</p>
            {series.map((s) => (
              <p key={s.name} className="text-adm-muted">
                <span style={{ color: s.color }}>●</span> {s.name}: {format(s.values[hover])}
              </p>
            ))}
          </div>
        )}
      </div>
      <div className="mt-2 flex justify-between text-[10px] text-adm-muted">
        {labels.map((l, i) => (i % step === 0 ? <span key={l + i}>{l}</span> : <span key={l + i} className="invisible w-0">.</span>))}
      </div>
    </div>
  );
}

export function HBarList({ items, format = (v) => v, empty = 'No data yet', accent = false }) {
  if (!items.length) return <p className="py-4 text-center text-xs text-adm-muted">{empty}</p>;
  const max = Math.max(...items.map((i) => i.value)) || 1;
  return (
    <ul className="space-y-3">
      {items.map((i) => (
        <li key={i.label}>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-xs">
            <span className="truncate text-white">{i.label}</span>
            <span className="shrink-0 text-adm-muted tabular-nums">{format(i.value)}</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-adm-panel">
            <div className={`h-full rounded-full ${accent ? 'bg-adm-lime' : 'bg-adm-bar'}`} style={{ width: `${(i.value / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
