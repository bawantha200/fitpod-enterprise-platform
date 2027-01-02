import { useState } from 'react';
import { ArrowDown, ArrowRight, ClipboardList, Image as ImageIcon, Search, ShoppingBag } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { createInitialCafeContent } from '../../../../../shared/models/website-content/websiteContentContract.js';
import { useWebsiteContent } from '../../../website/viewmodels/WebsiteContentProvider';
import useCustomerSession from '../../../../auth/useCustomerSession';
import { customerLoginPath } from '../../../../auth/returnPath';
import useCafeCart from '../../viewmodels/useCafeCart';
import useCafeMenuViewModel from '../../viewmodels/useCafeMenuViewModel';
import CafeItemCard from './CafeItemCard';
import CartSummaryBar from './CartSummaryBar';
import CategoryTabs from './CategoryTabs';
import ItemDetailsDialog from './ItemDetailsDialog';
import { CAFE_ORDER_PATHS } from '../../constants/cafeCustomerConfig';

function MarketingImage({ src, alt, className = '' }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return <div className={`grid min-h-40 place-items-center bg-[#20231f] text-white/45 ${className}`} role="img" aria-label={alt || 'Café image unavailable'}><ImageIcon size={34} aria-hidden="true" /></div>;
  }
  return <img src={src} alt={alt || ''} loading="lazy" decoding="async" onError={() => setFailed(true)} className={`h-full w-full object-cover ${className}`} />;
}

function PublicCafePresentation() {
  const authenticated = false;
  const published = useWebsiteContent('cafe');
  const navigate = useNavigate();
  const publicMode = !authenticated;
  const marketing = publicMode && published?.sections ? published.sections : createInitialCafeContent().sections;
  const menu = useCafeMenuViewModel();
  const cart = useCafeCart();
  const [detailsItem, setDetailsItem] = useState(null);
  const customer = useCustomerSession();
  const orderHref = customer.status === 'authenticated' ? CAFE_ORDER_PATHS.menu : customerLoginPath(CAFE_ORDER_PATHS.menu);
  const hero = marketing.hero;
  const introduction = marketing.menuIntroduction;
  const experience = marketing.cafeExperience;
  const closing = marketing.closingCta;

  return (
    <main className={`min-w-0 scroll-smooth overflow-x-hidden text-white ${authenticated ? 'bg-[#0b0d0c]' : 'bg-[#090a09]'}`}>
      {publicMode && <section className="px-5 pb-16 pt-28 sm:px-8 sm:pb-24 sm:pt-36 lg:px-12">
        <div className="mx-auto max-w-[1440px]">
          <p className="text-[11px] font-bold uppercase tracking-[0.24em] text-[#b6ff00]">{hero.eyebrow}</p>
          <div className="mt-5 grid items-center gap-10 lg:grid-cols-[0.82fr_1.18fr] lg:gap-14">
            <h1 className="max-w-4xl text-5xl font-extrabold uppercase leading-[0.98] tracking-[-0.045em] sm:text-6xl lg:text-7xl">{hero.headingLine1}<br /><span className="text-[#b6ff00]">{hero.headingLine2}</span></h1>
            <p className="max-w-md text-sm leading-7 text-white/60 sm:text-base">{hero.description}</p>
            <div className="mt-8 flex flex-wrap items-center gap-3"><a href="#cafe-menu" className="inline-flex min-h-12 items-center gap-2 rounded-lg bg-[#b6ff00] px-5 text-sm font-extrabold text-black transition hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b6ff00] motion-reduce:transition-none">Explore menu <ArrowDown size={16} aria-hidden="true" /></a><Link to={orderHref} className="inline-flex min-h-12 items-center gap-2 rounded-lg border border-white/20 px-5 text-sm font-semibold text-white/80 transition hover:border-[#b6ff00] hover:text-[#b6ff00] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b6ff00] motion-reduce:transition-none">Order now <ArrowRight size={16} aria-hidden="true" /></Link></div>
          </div>
          <div className="relative mt-8 aspect-[16/10] overflow-hidden rounded-[1.75rem] border border-white/10 bg-[#171917] shadow-[0_24px_70px_rgba(0,0,0,0.5)] sm:mt-10 lg:aspect-[5/4]">
            <MarketingImage src={hero.image} alt={hero.imageAlt} className="absolute inset-0" />
            <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" aria-hidden="true" />
            <div className="absolute bottom-6 left-6 max-w-md sm:bottom-9 sm:left-9">
              <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#b6ff00]">{hero.overlayEyebrow}</p>
              <p className="mt-2 text-2xl font-extrabold sm:text-4xl">{hero.overlayHeading}</p>
            </div>
          </div>
          <a href="#cafe-menu" aria-label="Explore Café menu" className="mt-5 inline-flex min-h-11 items-center gap-2 text-xs font-semibold uppercase tracking-[0.15em] text-white/65 hover:text-[#b6ff00] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#b6ff00]">Explore menu <ArrowDown size={15} aria-hidden="true" /></a>
        </div>
      </section>}

      <section className={`px-5 sm:px-8 lg:px-12 ${authenticated ? 'min-h-screen bg-[#0b0d0c] py-5 lg:py-7' : 'bg-[#101210] py-16 sm:py-24'}`} id="cafe-menu" aria-labelledby="cafe-menu-title">
        <div className="mx-auto max-w-[1380px]">
          {!authenticated && <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#b6ff00]">{introduction.eyebrow}</p>}
          {authenticated && <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-5"><div><p className="text-[10px] font-bold uppercase tracking-[0.24em] text-[#b6ff00]">FitPod Café</p><h1 className="mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl">Order from the menu</h1></div><div className="flex items-center gap-2"><Link to={CAFE_ORDER_PATHS.orders} className="inline-flex min-h-10 items-center rounded-lg border border-white/15 px-3 text-xs font-semibold text-white/75 transition hover:border-[#b6ff00]/60 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b6ff00]">My orders</Link><Link to={CAFE_ORDER_PATHS.cart} className="inline-flex min-h-10 items-center rounded-lg bg-[#b6ff00] px-3 text-xs font-extrabold text-black transition hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b6ff00]">Cart{cart.itemCount ? ` (${cart.itemCount})` : ''}</Link></div></div>}
          {!authenticated && <div className="mt-3 flex flex-wrap items-end justify-between gap-5">
            <h2 id="cafe-menu-title" className="max-w-2xl text-3xl font-extrabold leading-tight tracking-tight sm:text-5xl">{authenticated ? 'Order from the menu' : introduction.heading}</h2>
            {!authenticated && <Link to={orderHref} className="inline-flex items-center gap-2 text-sm font-bold text-[#b6ff00] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#b6ff00]">Order now <ArrowRight size={16} aria-hidden="true" /></Link>}
          </div>}
          {authenticated && <h2 id="cafe-menu-title" className="sr-only">Menu catalogue</h2>}
          {!authenticated && <p className="mt-4 max-w-2xl text-sm leading-6 text-white/55">{introduction.description}</p>}

          <div className={`relative ${authenticated ? 'mt-1 max-w-2xl' : 'mt-7 max-w-xl'}`}>
            <label htmlFor="cafe-search" className="sr-only">Search the menu</label>
            <Search size={18} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-white/50" />
            <input id="cafe-search" type="search" value={menu.searchText} onChange={(event) => menu.setSearchText(event.target.value)} placeholder="Search drinks and bowls" className="h-12 w-full rounded-xl border border-white/10 bg-[#222222] pl-10 pr-3 text-sm text-white placeholder:text-white/45 focus-visible:outline-2 focus-visible:outline-[#b6ff00]" />
          </div>

          {menu.isLoading ? <p role="status" className="mt-8 text-sm text-white/60">Loading the Café menu…</p> : menu.loadError ? (
            <div className="mt-8 rounded-2xl border border-white/10 bg-[#151715] p-6"><p role="alert" className="text-sm text-[#ff8c8c]">{menu.loadError}</p><button type="button" onClick={menu.reload} className="mt-4 rounded-full bg-[#b6ff00] px-5 py-2.5 text-sm font-bold text-black">Try again</button></div>
          ) : (
            <>
              <div className="mt-7"><CategoryTabs tabs={menu.categoryTabs} selectedId={menu.selectedCategoryId} onSelect={menu.setSelectedCategoryId} premium={publicMode} /></div>
              {menu.visibleItems.length ? <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{menu.visibleItems.map((item) => <CafeItemCard key={item.id} item={item} quantityInCart={cart.quantityOf(item.id)} onOpen={setDetailsItem} showOrdering={authenticated} onChangeQuantity={(drink, change) => (change > 0 ? cart.addItem(drink, 1) : cart.changeQuantity(drink.id, -1))} />)}</div> : <div className="mt-8 rounded-2xl border border-white/10 bg-[#151715] p-6 text-sm text-white/60"><p>{menu.hasActiveFilters ? 'No items are currently available in this category.' : 'The Café menu is currently empty. Please check back soon.'}</p>{menu.hasActiveFilters && <button type="button" onClick={menu.resetFilters} className="mt-3 rounded-full border border-[#b6ff00] px-4 py-2 text-xs font-bold text-[#b6ff00]">Clear filters</button>}</div>}
            </>
          )}
        </div>
      </section>

      {publicMode && <section className="px-5 py-16 sm:px-8 sm:py-24 lg:px-12" aria-labelledby="cafe-experience-title">
        <div className="mx-auto grid max-w-[1264px] items-center gap-10 md:grid-cols-[1.1fr_0.9fr] md:gap-14 lg:gap-20">
          <div className="group overflow-hidden rounded-[1.5rem] border border-white/10 bg-[#171917] shadow-[0_20px_60px_rgba(0,0,0,0.35)]"><MarketingImage src={experience.image} alt={experience.imageAlt} className="aspect-[4/3] transition duration-500 group-hover:scale-[1.03] motion-reduce:transition-none sm:aspect-[5/4]" /></div>
          <div><p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#b6ff00]">{experience.eyebrow}</p><h2 id="cafe-experience-title" className="mt-4 max-w-lg text-4xl font-extrabold leading-tight tracking-tight sm:text-5xl">{experience.headingLine1}<br />{experience.headingLine2}</h2><p className="mt-5 max-w-xl text-sm leading-7 text-white/60 sm:text-base">{experience.paragraphOne}</p><p className="mt-4 max-w-xl text-sm leading-7 text-white/60 sm:text-base">{experience.paragraphTwo}</p><a href="#cafe-menu" className="mt-7 inline-flex items-center gap-2 rounded-full border border-white/20 px-5 py-3 text-sm font-semibold hover:border-[#b6ff00] hover:text-[#b6ff00] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#b6ff00]">{experience.ctaLabel} <ArrowRight size={16} aria-hidden="true" /></a></div>
        </div>
      </section>}

      {publicMode && <section className="bg-[#26351a] px-5 py-14 sm:px-8 sm:py-20 lg:px-12"><div className="mx-auto flex max-w-[1264px] flex-wrap items-center justify-between gap-7"><div><p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#b6ff00]">{closing.eyebrow}</p><h2 className="mt-3 max-w-2xl text-4xl font-extrabold uppercase leading-tight sm:text-5xl">{closing.headingLine1}<br />{closing.headingLine2}</h2></div><a href="#cafe-menu" className="inline-flex items-center gap-2 rounded-full bg-[#b6ff00] px-6 py-3.5 text-sm font-extrabold text-black hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">{closing.buttonLabel}<ArrowRight size={17} aria-hidden="true" /></a></div></section>}
      {authenticated && cart.itemCount > 0 && <CartSummaryBar itemCount={cart.itemCount} total={cart.total} onView={() => navigate(CAFE_ORDER_PATHS.cart)} />}
      {detailsItem && <ItemDetailsDialog item={detailsItem} categoryName={menu.categoryNames[detailsItem.categoryId]} onClose={() => setDetailsItem(null)} />}
    </main>
  );
}

function OrderCategoryNav({ tabs, selectedId, onSelect }) {
  return (
    <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" role="group" aria-label="Menu categories">
      {tabs.map((tab) => {
        const selected = tab.id === selectedId;
        return <button key={tab.id} type="button" aria-pressed={selected} onClick={() => onSelect(tab.id)} className={`min-h-11 shrink-0 rounded-lg border px-4 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b6ff00] motion-reduce:transition-none ${selected ? 'border-[#b6ff00] bg-[#b6ff00] text-black shadow-[0_0_0_3px_rgba(182,255,0,0.12)]' : 'border-white/10 bg-[#161917] text-white/65 hover:border-white/25 hover:text-white'}`}>{tab.name}</button>;
      })}
    </div>
  );
}

function OrderCartPanel({ cart, navigate }) {
  return <aside className="hidden h-fit rounded-xl border border-white/10 bg-[#141715] p-5 lg:sticky lg:top-5 lg:block">
    <div className="flex items-center justify-between border-b border-white/10 pb-4"><div><p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#b6ff00]">Your order</p><h2 className="mt-1 text-lg font-bold">Cart summary</h2></div><span className="grid h-8 min-w-8 place-items-center rounded-full bg-[#b6ff00] px-2 text-xs font-extrabold text-black">{cart.itemCount}</span></div>
    {cart.lines.length ? <div className="divide-y divide-white/10">{cart.lines.map((line) => <div key={line.menuItemId} className="flex items-center justify-between gap-3 py-3 text-sm"><div className="min-w-0"><p className="truncate font-semibold">{line.name}</p><p className="text-xs text-white/45">Qty {line.quantity}</p></div><span className="shrink-0 font-semibold text-[#b6ff00]">LKR {line.price * line.quantity}</span></div>)}</div> : <p className="py-8 text-center text-sm text-white/45">Your cart is waiting for something good.</p>}
    <div className="mt-3 flex items-center justify-between border-t border-white/10 pt-4"><span className="text-sm text-white/55">Total</span><span className="text-lg font-extrabold text-[#b6ff00]">LKR {cart.total.toLocaleString('en-LK')}</span></div>
    <button type="button" disabled={!cart.itemCount} onClick={() => navigate(CAFE_ORDER_PATHS.cart)} className="mt-4 min-h-12 w-full rounded-lg bg-[#b6ff00] text-sm font-extrabold text-black transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b6ff00]">Review cart</button>
  </aside>;
}

function AuthenticatedCafeOrdering() {
  const navigate = useNavigate();
  const menu = useCafeMenuViewModel();
  const cart = useCafeCart();
  const [detailsItem, setDetailsItem] = useState(null);
  return <main className="min-w-0 overflow-x-hidden bg-[#0b0d0c] text-white">
    <div className="mx-auto grid max-w-[1500px] gap-6 px-4 py-5 sm:px-6 lg:grid-cols-[minmax(0,1fr)_300px] lg:px-8 lg:py-7">
      <section aria-labelledby="cafe-order-title" className="min-w-0">
        <header className="border-b border-white/10 pb-5"><div className="flex flex-wrap items-end justify-between gap-4"><div><p className="text-[10px] font-bold uppercase tracking-[0.24em] text-[#b6ff00]">FitPod Café · order ahead</p><h1 id="cafe-order-title" className="mt-1 text-3xl font-extrabold tracking-tight sm:text-4xl">Good fuel, ready when you are.</h1></div><div className="flex flex-wrap gap-2"><Link to={CAFE_ORDER_PATHS.orders} aria-label="View my orders" className="inline-flex h-11 items-center gap-2 rounded-lg border border-white/15 bg-[#151917] px-3.5 text-xs font-semibold text-white/75 transition hover:border-white/35 hover:bg-[#1d211e] hover:text-white active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b6ff00] motion-reduce:transition-none"><ClipboardList size={17} aria-hidden="true" /> <span>My orders</span></Link><Link to={CAFE_ORDER_PATHS.cart} aria-label={`View cart${cart.itemCount ? `, ${cart.itemCount} items` : ''}`} className="inline-flex h-11 items-center gap-2 rounded-lg bg-[#b6ff00] px-3.5 text-xs font-extrabold text-black transition hover:bg-white active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b6ff00] motion-reduce:transition-none"><ShoppingBag size={17} aria-hidden="true" /><span>Cart</span>{cart.itemCount > 0 && <span aria-label={`${cart.itemCount} items`} className="grid h-6 min-w-6 place-items-center rounded-full bg-[#111311] px-1.5 text-[11px] font-extrabold leading-none text-white">{cart.itemCount}</span>}</Link></div></div><div className="relative mt-5"><label htmlFor="authenticated-cafe-search" className="sr-only">Search the Café menu</label><Search size={18} aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-white/40" /><input id="authenticated-cafe-search" type="search" value={menu.searchText} onChange={(event) => menu.setSearchText(event.target.value)} placeholder="Search coffee, bowls and more" className="h-14 w-full rounded-xl border border-white/10 bg-[#151917] pl-11 pr-4 text-base text-white placeholder:text-white/35 shadow-inner shadow-black/20 focus-visible:border-[#b6ff00]/60 focus-visible:outline-2 focus-visible:outline-[#b6ff00]" /></div></header>
        <div className="mt-5"><OrderCategoryNav tabs={menu.categoryTabs} selectedId={menu.selectedCategoryId} onSelect={menu.setSelectedCategoryId} /></div>
        {menu.isLoading ? <div role="status" aria-label="Loading Café menu" className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{[1, 2, 3, 4, 5, 6].map((key) => <div key={key} className="animate-pulse overflow-hidden rounded-xl border border-white/10 bg-[#141715]"><div className="aspect-[4/3] bg-white/5" /><div className="space-y-3 p-4"><div className="h-4 w-2/3 rounded bg-white/10" /><div className="h-3 rounded bg-white/10" /><div className="h-4 w-1/3 rounded bg-[#b6ff00]/20" /></div></div>)}</div> : menu.loadError ? <div className="mt-6 rounded-xl border border-red-300/20 bg-red-950/20 p-6"><p role="alert" className="text-sm text-red-200">{menu.loadError}</p><button type="button" onClick={menu.reload} className="mt-4 min-h-11 rounded-lg bg-[#b6ff00] px-5 text-sm font-bold text-black">Try again</button></div> : menu.visibleItems.length ? <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{menu.visibleItems.map((item) => <CafeItemCard key={item.id} item={item} quantityInCart={cart.quantityOf(item.id)} onOpen={setDetailsItem} showOrdering premium onChangeQuantity={(drink, change) => (change > 0 ? cart.addItem(drink, 1) : cart.changeQuantity(drink.id, -1))} />)}</div> : <div className="mt-6 rounded-xl border border-white/10 bg-[#141715] p-8 text-center"><p className="text-sm text-white/60">{menu.hasActiveFilters ? 'No menu items match your search.' : 'The Café menu is currently empty.'}</p>{menu.hasActiveFilters && <button type="button" onClick={menu.resetFilters} className="mt-4 min-h-11 rounded-lg border border-[#b6ff00] px-4 text-sm font-bold text-[#b6ff00]">Clear search and category</button>}</div>}
      </section>
      <OrderCartPanel cart={cart} navigate={navigate} />
    </div>
    {cart.itemCount > 0 && <div className="lg:hidden"><CartSummaryBar itemCount={cart.itemCount} total={cart.total} onView={() => navigate(CAFE_ORDER_PATHS.cart)} /></div>}
    {detailsItem && <ItemDetailsDialog item={detailsItem} categoryName={menu.categoryNames[detailsItem.categoryId]} onClose={() => setDetailsItem(null)} />}
  </main>;
}

export default function CafePresentation({ authenticated = false }) {
  return authenticated ? <AuthenticatedCafeOrdering /> : <PublicCafePresentation />;
}
