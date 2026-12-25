// Small shared helpers: dates, money, stock status, CSV.
const pad = (n) => String(n).padStart(2, '0');

export const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export const TODAY = (() => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
})();
export const TODAY_ISO = toISO(TODAY);

export const dayOffset = (n) => {
  const d = new Date(TODAY);
  d.setDate(d.getDate() + n);
  return toISO(d);
};

export const daysUntil = (iso) =>
  iso ? Math.round((new Date(`${iso}T00:00:00`) - TODAY) / 86400000) : null;

export const fmtDate = (iso) =>
  iso ? new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) : '—';

export const fmtDateFull = (iso) =>
  iso ? new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

export const nowTime = () => {
  const d = new Date();
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export const fmtLKR = (n, decimals = 0) =>
  `LKR ${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;

export const fmtNum = (n, max = 2) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: max });
export const fmtQty = (n, unit) => `${fmtNum(n)} ${unit}`;
export const fmtPct = (n) => `${(Number.isFinite(n) ? n : 0).toFixed(1)}%`;

// 'out' | 'low' | 'ok'
export const stockState = (m) => (m.stock <= 0 ? 'out' : m.stock <= m.minStock ? 'low' : 'ok');

// 'none' | 'expired' | 'near' | 'ok'
export const expiryState = (m, warnDays) => {
  const d = daysUntil(m.expiry);
  if (d === null || m.stock <= 0) return 'none';
  if (d < 0) return 'expired';
  return d <= warnDays ? 'near' : 'ok';
};

export const recipeCost = (ingredients = [], materials) =>
  ingredients.reduce((sum, ing) => {
    const m = materials.find((x) => x.id === ing.materialId);
    return sum + (m ? m.unitCost * ing.qty : 0);
  }, 0);

export const sum = (arr, fn = (x) => x) => arr.reduce((s, x) => s + fn(x), 0);

export function reportCSV(columns, rows) {
  const esc = (v) => {
    const text = String(v ?? '');
    const guard = typeof v === 'string' && /^\s*[=+@-]/.test(text) ? "'" : '';
    return `"${guard}${text.replace(/"/g, '""')}"`;
  };
  const lines = [columns.map((c) => esc(c.header)).join(',')];
  rows.forEach((r) => lines.push(columns.map((c) => esc(r[c.key])).join(',')));
  return lines.join('\r\n');
}

export function downloadCSV(filename, columns, rows) {
  const blob = new Blob(['\uFEFF', reportCSV(columns, rows)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  try {
    a.click();
  } finally {
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
}
