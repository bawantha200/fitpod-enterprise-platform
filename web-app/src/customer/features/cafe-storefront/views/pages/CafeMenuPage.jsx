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
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search } from 'lucide-react';
import CafeItemCard from '../components/CafeItemCard';
import CartSummaryBar from '../components/CartSummaryBar';
import CategoryTabs from '../components/CategoryTabs';
import ItemDetailsDialog from '../components/ItemDetailsDialog';
import useCafeCart from '../../viewmodels/useCafeCart';
import useCafeMenuViewModel from '../../viewmodels/useCafeMenuViewModel';
import { CAFE_ORDER_PATHS } from '../../constants/cafeCustomerConfig';
import { useWebsiteContent } from '../../../website/viewmodels/WebsiteContentProvider';

export function CafeMarketingIntroduction({ content: suppliedContent } = {}) {
  const publicContent = useWebsiteContent('cafe')?.sections;
  const content = suppliedContent || publicContent || {};
  const hero = content.hero || {};
  const introduction = content.menuIntroduction || {};
  return (
    <>
      <section aria-labelledby="cafe-marketing-title" className="mb-10 grid gap-6 rounded-2xl border border-[#303030] bg-[#171717] p-5 sm:grid-cols-2 sm:p-8">
        <div className="self-center">
          <p className="text-[10px] font-extrabold tracking-wider text-[#b6ff00]">{hero.eyebrow || 'THE FITPOD NATURAL NUTRITION CAFE'}</p>
          <h1 id="cafe-marketing-title" className="mt-2 text-3xl font-extrabold tracking-tight sm:text-4xl">
            {hero.headingLine1 || 'GOOD ENERGY.'} {hero.headingLine2 || 'NATURALLY.'}
          </h1>
          <p className="mt-3 text-sm leading-6 text-[#a0a0a0]">{hero.description || 'Fresh ingredients. Thoughtful choices. A little time to refuel, before or after your workout.'}</p>
          <p className="mt-5 text-xs font-bold tracking-wider text-[#b6ff00]">{hero.overlayEyebrow || 'MOVE. REFUEL. REPEAT.'}</p>
          <p className="mt-1 text-lg font-semibold text-white">{hero.overlayHeading || 'Your feel-good stop.'}</p>
        </div>
        <img src={hero.image || 'https://images.unsplash.com/photo-1547592180-85f173990554?w=1800'}
          alt={hero.imageAlt || 'Fresh natural drinks'} className="h-56 w-full rounded-xl object-cover sm:h-full" />
      </section>
      <div className="mb-6">
        <p className="text-[10px] font-extrabold tracking-wider text-[#b6ff00]">{introduction.eyebrow || 'FRESHLY MADE FOR YOU'}</p>
        <h2 className="mt-2 text-3xl font-extrabold tracking-tight text-white sm:text-4xl">{introduction.heading || 'Explore our menu.'}</h2>
        <p className="mt-2 text-sm text-[#a0a0a0]">{introduction.description || 'Discover refreshing drinks made to complement your FitPod experience.'}</p>
      </div>
    </>
  );
}

export default function CafeMenuPage() {
  const navigate = useNavigate();
  const menu = useCafeMenuViewModel();
  const cart = useCafeCart();
  const content = useWebsiteContent('cafe')?.sections || {};
  const experience = content.cafeExperience || {};
  const closing = content.closingCta || {};
  const [detailsItem, setDetailsItem] = useState(null);

  return (
    <section>
      <CafeMarketingIntroduction content={content} />
      <section id="cafe-menu" aria-labelledby="cafe-menu-title">
      <div className="relative mt-6 max-w-md">
        <label htmlFor="cafe-search" className="sr-only">
          Search the menu
        </label>
        <Search size={18} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#a0a0a0]" />
        <input
          id="cafe-search"
          type="search"
          value={menu.searchText}
          onChange={(event) => menu.setSearchText(event.target.value)}
          placeholder="Search drinks and bowls"
          className="h-12 w-full rounded-xl border border-[#303030] bg-[#222222] pl-10 pr-3 text-sm text-white placeholder:text-[#a0a0a0] focus-visible:outline-2 focus-visible:outline-[#b6ff00]"
        />
      </div>

      <div className="mt-4">
        <CategoryTabs tabs={menu.categoryTabs} selectedId={menu.selectedCategoryId} onSelect={menu.setSelectedCategoryId} />
      </div>

      <div className="mt-6">
        {menu.isLoading ? (
          <p className="text-sm text-[#a0a0a0]">Loading the menu...</p>
        ) : menu.loadError ? (
          <div className="max-w-md rounded-2xl border border-[#303030] bg-[#171717] p-6">
            <p role="alert" className="text-sm text-[#ff6b6b]">
              {menu.loadError}
            </p>
            <button type="button" onClick={menu.reload} className="mt-4 rounded-lg bg-[#b6ff00] px-4 py-2 text-sm font-semibold text-black">
              Try again
            </button>
          </div>
        ) : menu.visibleItems.length === 0 ? (
          <div>
            <p className="text-sm text-[#a0a0a0]">No drinks match your search.</p>
            {menu.hasActiveFilters && (
              <button type="button" onClick={menu.resetFilters} className="mt-3 rounded-lg border border-[#b6ff00] px-4 py-2 text-xs font-bold text-[#b6ff00]">
                Clear filters
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
            {menu.visibleItems.map((item) => (
              <CafeItemCard
                key={item.id}
                item={item}
                quantityInCart={cart.quantityOf(item.id)}
                onOpen={setDetailsItem}
                onChangeQuantity={(drink, change) => (change > 0 ? cart.addItem(drink, 1) : cart.changeQuantity(drink.id, -1))}
              />
            ))}
          </div>
        )}
      </div>

      {cart.itemCount > 0 && <CartSummaryBar itemCount={cart.itemCount} total={cart.total} onView={() => navigate(CAFE_ORDER_PATHS.cart)} />}

      {detailsItem && (
        <ItemDetailsDialog item={detailsItem} categoryName={menu.categoryNames[detailsItem.categoryId]} onClose={() => setDetailsItem(null)} />
      )}
      </section>

      <section className="mt-12 grid gap-6 rounded-2xl border border-[#303030] bg-[#171717] p-5 sm:grid-cols-2 sm:items-center sm:p-8">
        <img src={experience.image || 'https://images.unsplash.com/photo-1490645935967-10de6ba17061?w=1200'}
          alt={experience.imageAlt || 'Fresh natural ingredients'} className="h-56 w-full rounded-xl object-cover" />
        <div>
          <p className="text-[10px] font-extrabold tracking-wider text-[#b6ff00]">{experience.eyebrow || 'FUEL YOUR FITNESS JOURNEY'}</p>
          <h2 className="mt-2 text-3xl font-extrabold text-white">{experience.headingLine1 || 'Feel good,'} {experience.headingLine2 || 'from within.'}</h2>
          <p className="mt-3 text-sm leading-6 text-[#a0a0a0]">{experience.paragraphOne || 'Fitness and nourishment belong together. The FitPod cafe brings fresh juices, smoothies and natural drinks into the same considered experience.'}</p>
          <p className="mt-3 text-sm leading-6 text-[#a0a0a0]">{experience.paragraphTwo || 'Simple ingredients. A slower moment. Better energy for whatever comes next.'}</p>
          <a href="#cafe-menu" className="mt-5 inline-flex rounded-lg border border-[#b6ff00] px-4 py-2 text-sm font-bold text-[#b6ff00]">{experience.ctaLabel || 'Explore Our Drinks ↓'}</a>
        </div>
      </section>
      <section className="mt-8 rounded-2xl bg-[#b6ff00] p-6 text-black sm:p-8">
        <p className="text-xs font-extrabold tracking-wider">{closing.eyebrow || 'MOVE. REFUEL. REPEAT.'}</p>
        <h2 className="mt-2 text-3xl font-extrabold">{closing.headingLine1 || 'YOUR NEXT'} {closing.headingLine2 || 'FEEL-GOOD MOMENT.'}</h2>
        <a href="#cafe-menu" className="mt-4 inline-flex rounded-lg bg-black px-4 py-2 text-sm font-bold text-white">{closing.buttonLabel || 'Explore Our Menu'}</a>
      </section>
    </section>
  );
}
