/**
 * cafeCart.js  (Model layer)
 * ------------------------------------------------------------------
 * The rules of the shopping cart, as plain functions with no React.
 * A cart is a list of lines:
 *   { menuItemId, name, unitPrice, categoryId, emoji, imageUrl, description, sizeMl, quantity }
 * Every function returns a NEW list (the old one is never changed),
 * or the very same list when nothing changed.
 * ------------------------------------------------------------------
 */

/** The most of one item a customer can order at once. */
export const MAX_QUANTITY_PER_ITEM = 20;

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

/** Adds `quantity` of a menu item (or more of it if it is already in the cart). */
export function addToLines(lines, item, quantity = 1) {
  if (!item.isAvailable || !Number.isInteger(quantity) || quantity < 1) return lines;

  const existing = lines.find((line) => line.menuItemId === item.id);
  if (existing) {
    const newQuantity = clamp(existing.quantity + quantity, 1, MAX_QUANTITY_PER_ITEM);
    if (newQuantity === existing.quantity) return lines;
    return lines.map((line) => (line.menuItemId === item.id ? { ...line, quantity: newQuantity } : line));
  }
  return [
    ...lines,
    {
      menuItemId: item.id,
      name: item.name,
      unitPrice: item.price,
      categoryId: item.categoryId,
      emoji: item.emoji,
      imageUrl: item.imageUrl ?? null,
      description: item.description,
      sizeMl: item.sizeMl,
      quantity: clamp(quantity, 1, MAX_QUANTITY_PER_ITEM),
    },
  ];
}

/** Changes a quantity by +1 or -1. Going below 1 takes the line out of the cart. */
export function changeLineQuantity(lines, menuItemId, change) {
  const existing = lines.find((line) => line.menuItemId === menuItemId);
  if (!existing || !Number.isInteger(change)) return lines;
  const newQuantity = existing.quantity + change;
  if (newQuantity < 1) return lines.filter((line) => line.menuItemId !== menuItemId);
  const clamped = Math.min(newQuantity, MAX_QUANTITY_PER_ITEM);
  if (clamped === existing.quantity) return lines;
  return lines.map((line) => (line.menuItemId === menuItemId ? { ...line, quantity: clamped } : line));
}

/** Takes a line out of the cart. */
export function removeLine(lines, menuItemId) {
  return lines.some((line) => line.menuItemId === menuItemId)
    ? lines.filter((line) => line.menuItemId !== menuItemId)
    : lines;
}

/** Total price of the cart. */
export const calculateCartTotal = (lines) => lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0);

/** How many drinks are in the cart (all quantities added up). */
export const countCartItems = (lines) => lines.reduce((sum, line) => sum + line.quantity, 0);
