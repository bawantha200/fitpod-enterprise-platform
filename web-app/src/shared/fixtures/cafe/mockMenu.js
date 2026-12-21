/**
 * mockMenu.js  (Model layer)
 * ------------------------------------------------------------------
 * TEMPORARY fake cafe menu (categories + items) so screens can be
 * built before the backend exists. It follows the Figma design
 * (Smoothies, Bowls, Coffee; "Protein smoothie" Rs. 650, "Energy
 * bowl" Rs. 900) and is the same menu as the customer mobile app.
 * The Admin menu screens add, edit and remove items in this data.
 *
 * Menu item shape:
 *   { id, name, categoryId, price (Rs.), sizeMl, description, isAvailable,
 *     isRemoved, emoji, imageUrl }
 *   isAvailable = shown greyed out when false; isRemoved = hidden everywhere
 *   (an admin "Remove"; the item is kept so old orders stay valid).
 *   emoji stands in for a photo; imageUrl is the photo's web address
 *   (null until a photo is uploaded).
 * ------------------------------------------------------------------
 */

/** Returns a FRESH copy every time, so changes never leak between runs. */
export function createMockMenu() {
  return {
    categories: [
      { id: 'c1', name: 'Smoothies' },
      { id: 'c2', name: 'Bowls' },
      { id: 'c3', name: 'Coffee' },
    ],
    items: [
      { id: 'm1', name: 'Protein smoothie', categoryId: 'c1', price: 650, sizeMl: 350, description: 'Banana, oats & whey', isAvailable: true, emoji: '🥤' },
      { id: 'm2', name: 'Energy bowl', categoryId: 'c2', price: 900, sizeMl: 400, description: 'Fruit, granola & yogurt', isAvailable: true, emoji: '🥣' },
      { id: 'm3', name: 'Berry Power', categoryId: 'c1', price: 700, sizeMl: 350, description: 'Mixed berries, yogurt & honey', isAvailable: true, emoji: '🍇' },
      { id: 'm4', name: 'Acai bowl', categoryId: 'c2', price: 950, sizeMl: 400, description: 'Acai, banana, berries & granola', isAvailable: true, emoji: '🫐' },
      { id: 'm5', name: 'Peanut butter bowl', categoryId: 'c2', price: 850, sizeMl: 400, description: 'Oats, peanut butter, banana & seeds', isAvailable: true, emoji: '🥜' },
      { id: 'm6', name: 'Banana Oat', categoryId: 'c1', price: 680, sizeMl: 350, description: 'Banana and oats blended with milk', isAvailable: true, emoji: '🍌' },
      { id: 'm7', name: 'Mango Protein', categoryId: 'c1', price: 750, sizeMl: 400, description: 'Mango, whey & coconut milk', isAvailable: true, emoji: '🥭' },
      { id: 'm8', name: 'Iced cold brew', categoryId: 'c3', price: 450, sizeMl: 350, description: 'Slow-steeped cold brew over ice', isAvailable: true, emoji: '🧊' },
      { id: 'm9', name: 'Iced latte', categoryId: 'c3', price: 550, sizeMl: 350, description: 'Espresso, milk & ice', isAvailable: true, emoji: '🥛' },
      { id: 'm10', name: 'Americano', categoryId: 'c3', price: 400, sizeMl: 250, description: 'Double espresso with hot water', isAvailable: true, emoji: '☕' },
      { id: 'm11', name: 'Avocado Shake', categoryId: 'c1', price: 720, sizeMl: 350, description: 'Creamy avocado shake', isAvailable: false, emoji: '🥑' },
    ].map((item) => ({ imageUrl: null, isRemoved: false, ...item })),
  };
}
