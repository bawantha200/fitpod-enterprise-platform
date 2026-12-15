// Demo cafe sales history (units sold per menu item per day).
// In the real system this comes from Module 04 (cafe orders). Deterministic, so charts stay stable.
import { TODAY, toISO } from './inventoryHelpers';

const BASE_UNITS = { c1: 5, c2: 3, c3: 6, c4: 4, c5: 2.5, c6: 2 };
const WEEKDAY = [1.25, 0.85, 0.9, 0.95, 1.0, 1.2, 1.35]; // Sun..Sat

const makeRng = (seed) => {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
};

export const SALES_DAYS = 90;

function buildSales() {
  const rand = makeRng(2026);
  const rows = [];
  for (let i = SALES_DAYS - 1; i >= 0; i -= 1) {
    const d = new Date(TODAY);
    d.setDate(d.getDate() - i);
    const items = {};
    Object.entries(BASE_UNITS).forEach(([id, base]) => {
      items[id] = Math.max(0, Math.round(base * WEEKDAY[d.getDay()] * (0.75 + rand() * 0.5)));
    });
    rows.push({ date: toISO(d), items });
  }
  return rows;
}

export const sales = buildSales();
