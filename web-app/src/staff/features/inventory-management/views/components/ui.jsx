import { useEffect } from 'react';
import { Search, X } from 'lucide-react';

const tones = {
  green: 'bg-adm-green-bg text-adm-green',
  amber: 'bg-adm-amber-bg text-adm-orange',
  red: 'bg-adm-red-bg text-adm-red',
  grey: 'bg-adm-chip text-adm-muted',
  lime: 'bg-[#2a3a10] text-adm-lime',
};

export function Badge({ tone = 'grey', children }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-1 text-[11px] font-semibold ${tones[tone]}`}>
      ● {children}
    </span>
  );
}

const variants = {
  primary: 'bg-adm-lime font-bold text-black hover:brightness-95',
  ghost: 'border border-adm-line bg-adm-chip text-white hover:bg-adm-panel',
  danger: 'border border-[#5a2a2a] bg-adm-red-bg text-adm-red hover:brightness-110',
  quiet: 'text-adm-muted hover:bg-adm-chip hover:text-white',
};

export function Button({ variant = 'ghost', size = 'md', icon: Icon, children, className = '', ...rest }) {
  const sz = size === 'sm' ? 'px-2.5 py-1.5 text-xs' : 'px-3.5 py-2.5 text-[13px]';
  return (
    <button
      type="button"
      className={`inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-adm-lime disabled:cursor-not-allowed disabled:opacity-40 ${sz} ${variants[variant]} ${className}`}
      {...rest}
    >
      {Icon && <Icon size={size === 'sm' ? 13 : 15} />}
      {children}
    </button>
  );
}

export function IconButton({ label, icon: Icon, tone = 'quiet', ...rest }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`grid h-8 w-8 place-items-center rounded-lg transition focus-visible:outline-2 focus-visible:outline-adm-lime ${
        tone === 'danger' ? 'text-adm-red hover:bg-adm-red-bg' : 'text-adm-muted hover:bg-adm-chip hover:text-white'
      }`}
      {...rest}
    >
      <Icon size={15} />
    </button>
  );
}

export function PageHeader({ eyebrow, title, subtitle, actions }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        {eyebrow && <p className="text-[11px] font-semibold uppercase tracking-wider text-adm-lime">{eyebrow}</p>}
        <h2 className="mt-1 text-2xl font-extrabold tracking-tight">{title}</h2>
        {subtitle && <p className="mt-1 max-w-xl text-[13px] text-adm-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ title, subtitle, action, children, className = '', flush = false }) {
  return (
    <section className={`min-w-0 rounded-xl border border-adm-line bg-adm-card ${className}`}>
      {(title || action) && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4">
          <div>
            <h3 className="text-sm font-semibold text-white">{title}</h3>
            {subtitle && <p className="mt-0.5 text-[11px] text-adm-muted">{subtitle}</p>}
          </div>
          {action}
        </div>
      )}
      <div className={flush ? 'mt-3' : 'p-4'}>{children}</div>
    </section>
  );
}

const noteTone = { good: 'text-adm-green', warn: 'text-adm-orange', bad: 'text-adm-red', muted: 'text-adm-muted' };

export function StatCard({ label, value, note, tone = 'good', icon: Icon }) {
  return (
    <div className="min-w-0 rounded-xl border border-adm-line bg-adm-card p-4">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs text-adm-muted">{label}</p>
        {Icon && <Icon size={15} className="shrink-0 text-adm-muted" />}
      </div>
      <p className="mt-1.5 truncate text-xl font-bold text-white">{value}</p>
      {note && <p className={`mt-1 text-[11px] ${noteTone[tone]}`}>{note}</p>}
    </div>
  );
}

export const inputCls =
  'w-full rounded-lg border border-adm-line bg-adm-chip px-3 py-2.5 text-[13px] text-white [color-scheme:dark] placeholder:text-[#6f6f6f] focus:border-adm-lime focus:outline-none';

export function Field({ label, hint, error, children, className = '' }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1.5 block text-xs font-medium text-adm-muted">{label}</span>
      {children}
      {error ? (
        <span className="mt-1 block text-[11px] text-adm-red">{error}</span>
      ) : hint ? (
        <span className="mt-1 block text-[11px] text-adm-muted">{hint}</span>
      ) : null}
    </label>
  );
}

export function SearchBox({ value, onChange, placeholder = 'Search', className = '' }) {
  return (
    <div className={`relative ${className}`}>
      <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-adm-muted" />
      <input
        aria-label={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={`${inputCls} pl-9`}
      />
    </div>
  );
}

export function Segmented({ options, value, onChange, label }) {
  return (
    <div role="tablist" aria-label={label} className="inline-flex max-w-full overflow-x-auto rounded-lg border border-adm-line bg-adm-side p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold transition focus-visible:outline-2 focus-visible:outline-adm-lime ${
            value === o.value ? 'bg-adm-chip text-adm-lime' : 'text-adm-muted hover:text-white'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Modal({ title, subtitle, onClose, children, footer, size = 'md' }) {
  useEffect(() => {
    const h = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  const w = size === 'lg' ? 'max-w-3xl' : size === 'sm' ? 'max-w-md' : 'max-w-xl';
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 sm:items-center sm:p-4"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div role="dialog" aria-modal="true" aria-label={title} className={`flex max-h-[92vh] w-full ${w} flex-col rounded-t-2xl border border-adm-line bg-adm-card sm:rounded-2xl`}>
        <div className="flex items-start justify-between gap-3 border-b border-adm-line px-5 py-4">
          <div>
            <h3 className="text-base font-bold">{title}</h3>
            {subtitle && <p className="mt-0.5 text-xs text-adm-muted">{subtitle}</p>}
          </div>
          <IconButton label="Close" icon={X} onClick={onClose} />
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-adm-line px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

export function ConfirmDialog({ title, message, confirmLabel, danger = false, disabled = false, onConfirm, onClose }) {
  return (
    <Modal
      size="sm"
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant={danger ? 'danger' : 'primary'} disabled={disabled} onClick={() => { onConfirm(); onClose(); }}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <p className="text-[13px] text-adm-muted">{message}</p>
    </Modal>
  );
}

export function Table({ columns, rows, rowKey = 'id', empty = 'Nothing to show yet.', onRowClick }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] border-collapse text-[13px]">
        <thead>
          <tr className="bg-adm-chip text-left text-xs text-adm-muted">
            {columns.map((c) => (
              <th key={c.key} scope="col" className={`px-4 py-2.5 font-medium ${c.align === 'right' ? 'text-right' : ''}`}>{c.header}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {!rows.length && <tr><td colSpan={columns.length}><EmptyState title={empty} /></td></tr>}
          {rows.map((r) => (
            <tr
              key={r[rowKey]}
              onClick={onRowClick ? () => onRowClick(r) : undefined}
              className={`border-t border-adm-line ${onRowClick ? 'cursor-pointer hover:bg-[#1c1c1c]' : ''}`}
            >
              {columns.map((c) => (
                <td key={c.key} className={`px-4 py-3 align-middle ${c.align === 'right' ? 'text-right tabular-nums' : ''} ${c.className || ''}`}>
                  {c.render ? c.render(r) : r[c.key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function EmptyState({ title, hint, action }) {
  return (
    <div className="px-4 py-10 text-center">
      <p className="text-sm font-semibold text-white">{title}</p>
      {hint && <p className="mx-auto mt-1 max-w-sm text-xs text-adm-muted">{hint}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

export function StockBar({ stock, min }) {
  const pct = Math.min(100, (stock / Math.max(min * 2, 1)) * 100);
  const color = stock <= 0 ? 'bg-adm-red' : stock <= min ? 'bg-adm-orange' : 'bg-adm-green';
  return (
    <div className="h-1.5 w-24 overflow-hidden rounded-full bg-adm-panel" aria-hidden="true">
      <div className={`h-full rounded-full ${color}`} style={{ width: `${Math.max(pct, stock > 0 ? 4 : 0)}%` }} />
    </div>
  );
}

export function Callout({ tone = 'amber', title, children }) {
  const cls = { amber: 'border-[#4a3a20] bg-adm-amber-bg', red: 'border-[#5a2a2a] bg-adm-red-bg', green: 'border-[#26452f] bg-adm-green-bg' }[tone];
  const txt = { amber: 'text-adm-orange', red: 'text-adm-red', green: 'text-adm-green' }[tone];
  return (
    <div role="status" className={`rounded-lg border p-3 ${cls}`}>
      <p className={`text-xs font-semibold ${txt}`}>{title}</p>
      {children && <p className="mt-0.5 text-xs text-adm-muted">{children}</p>}
    </div>
  );
}

export function StockBadge({ state }) {
  return state === 'out' ? <Badge tone="red">Out of stock</Badge> : state === 'low' ? <Badge tone="amber">Low stock</Badge> : <Badge tone="green">In stock</Badge>;
}
