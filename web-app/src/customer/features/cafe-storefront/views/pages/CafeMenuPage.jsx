/**
 * CafeMenuPage.jsx  (View)
 * ------------------------------------------------------------------
 * The customer cafe menu (Figma: "Cafe menu"): browse the menu, search,
 * filter by category, and add drinks right from the cards. Covers the
 * use cases Browse Cafe Menu, Search Menu Items, View Menu Item
 * Details and Select Menu Items.
 * All logic is in useCafeMenuViewModel and useCafeCart - this file only
 * draws the page.
 * ------------------------------------------------------------------
 */
import CafePresentation from '../components/CafePresentation';

export default function CafeMenuPage() {
  return <CafePresentation authenticated />;
}
