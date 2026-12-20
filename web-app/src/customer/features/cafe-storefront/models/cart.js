import { MAX_QUANTITY_PER_ITEM } from '../../../../shared/models/cafeOrderLimits.js';

export function changeCartQuantity(lines, item, delta) {
  if (!Number.isInteger(delta) || delta === 0 || (delta > 0 && !item.isAvailable)) return lines;
  const line = lines.find((entry) => entry.item.id === item.id);
  const quantity = Math.max(0, Math.min(MAX_QUANTITY_PER_ITEM, (line?.quantity ?? 0) + delta));
  if (quantity === (line?.quantity ?? 0)) return lines;
  if (quantity === 0) return lines.filter((entry) => entry !== line);
  if (!line) return [...lines, { item, quantity }];
  return lines.map((entry) => entry === line ? { item, quantity } : entry);
}
