import { useState } from 'react';
import { ArrowDown, ArrowRight, Image as ImageIcon } from 'lucide-react';
import { Link } from 'react-router-dom';
import Header from '../../../../layout/Header';
import Footer from '../../../../layout/Footer';
import MenuItemImage from '../../../../../shared/components/MenuItemImage';
import { formatCurrency } from '../../../../../shared/utils/formatCurrency.js';
import useCafeMenuViewModel from '../../viewmodels/useCafeMenuViewModel';

const cafeImages = {
  hero: 'https://images.unsplash.com/photo-1505252585461-04db1eb84625?auto=format&fit=crop&w=1800&q=85',
  introduction: 'https://images.unsplash.com/photo-1490645935967-10de6ba17061?auto=format&fit=crop&w=1200&q=85',
  atmosphere: 'https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=1800&q=85',
};

function EditorialImage({ src, alt, className = '', eager = false }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className={`relative overflow-hidden bg-[#20231f] ${className}`}>
      {failed ? (
        <div className="flex h-full min-h-48 items-center justify-center text-white/45" aria-label={alt} role="img">
          <ImageIcon size={34} aria-hidden="true" />
        </div>
      ) : (
        <img
          src={src}
          alt={alt}
          loading={eager ? 'eager' : 'lazy'}
          fetchPriority={eager ? 'high' : 'auto'}
          decoding="async"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      )}
    </div>
  );
}

export default function CafePage() {
  const menu = useCafeMenuViewModel();

  return (
    <div className="min-h-screen bg-[#090a09] text-white">
      <Header />
      <main>
        <section className="px-5 pb-12 pt-32 sm:px-8 sm:pb-16 sm:pt-36 lg:px-12">
          <div className="mx-auto max-w-[1440px]">
            <p className="text-[11px] font-bold uppercase tracking-[0.24em] text-[#b6ff00]">The FitPod natural nutrition café</p>
            <div className="mt-5 grid items-end gap-5 md:grid-cols-[minmax(0,1fr)_minmax(16rem,26rem)] md:gap-10">
              <h1 className="max-w-4xl text-5xl font-extrabold uppercase leading-[0.98] tracking-[-0.045em] sm:text-6xl lg:text-7xl">
                Good energy.<br />Naturally.
              </h1>
              <p className="max-w-md text-sm leading-7 text-white/60 sm:text-base">
                Fresh ingredients. Thoughtful choices. A little time to refuel, before or after your workout.
              </p>
            </div>
            <EditorialImage
              src={cafeImages.hero}
              alt="A colourful nourishing bowl and a fresh café drink"
              eager
              className="mt-8 h-[300px] rounded-[1.5rem] sm:mt-10 sm:h-[420px] lg:h-[540px]"
            />
            <a href="#cafe-introduction" className="mt-5 inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.15em] text-white/55 hover:text-[#b6ff00]">
              Discover the café <ArrowDown size={15} aria-hidden="true" />
            </a>
          </div>
        </section>

        <section id="cafe-introduction" className="bg-[#151715] px-5 py-14 sm:px-8 sm:py-20 lg:px-12 lg:py-24">
          <div className="mx-auto grid max-w-[1264px] items-center gap-8 md:grid-cols-2 md:gap-12 lg:gap-20">
            <EditorialImage
              src={cafeImages.introduction}
              alt="A fresh bowl made with colourful fruit and vegetables"
              className="h-[280px] rounded-2xl sm:h-[380px]"
            />
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#b6ff00]">Fuel your fitness journey</p>
              <h2 className="mt-4 max-w-lg text-4xl font-extrabold leading-tight tracking-tight sm:text-5xl">Feel good,<br />from within.</h2>
              <p className="mt-5 max-w-xl text-sm leading-7 text-white/60 sm:text-base">
                Fitness and nourishment belong together. The FitPod Café brings fresh juices, smoothies and nourishing food into the same considered experience.
              </p>
              <p className="mt-4 max-w-xl text-sm leading-7 text-white/60 sm:text-base">
                Simple ingredients. A slower moment. Better energy for whatever comes next.
              </p>
              <Link to="/cafe-order" className="mt-7 inline-flex items-center gap-2 rounded-full border border-white/20 px-5 py-3 text-sm font-semibold transition hover:border-[#b6ff00] hover:text-[#b6ff00] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#b6ff00]">
                Explore our café menu <ArrowRight size={16} aria-hidden="true" />
              </Link>
            </div>
          </div>
        </section>

        <section className="px-5 py-16 sm:px-8 sm:py-20 lg:px-12" aria-labelledby="cafe-menu-title">
          <div className="mx-auto max-w-[1264px]">
            <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#b6ff00]">A taste of what’s available</p>
            <div className="mt-3 flex flex-wrap items-end justify-between gap-5">
              <h2 id="cafe-menu-title" className="max-w-2xl text-4xl font-extrabold leading-tight tracking-tight sm:text-5xl">Fresh choices.<br />Feel-good rituals.</h2>
              <Link to="/cafe-order" className="inline-flex items-center gap-2 text-sm font-bold text-[#b6ff00] hover:text-white">
                Order online <ArrowRight size={16} aria-hidden="true" />
              </Link>
            </div>
            <p className="mt-4 max-w-2xl text-sm leading-6 text-white/55">Menu items and prices come from the current Café catalogue. Availability may change.</p>

            {menu.isLoading ? (
              <p role="status" className="mt-8 text-sm text-white/60">Loading the Café menu…</p>
            ) : menu.loadError ? (
              <div className="mt-8 rounded-2xl border border-white/10 bg-[#151715] p-6">
                <p role="alert" className="text-sm text-[#ff8c8c]">{menu.loadError}</p>
                <button type="button" onClick={menu.reload} className="mt-4 rounded-full bg-[#b6ff00] px-5 py-2.5 text-sm font-bold text-black hover:bg-white">Try again</button>
              </div>
            ) : menu.visibleItems.length || menu.categoryTabs.length > 1 ? (
              <>
                <div className="mt-7 flex gap-2 overflow-x-auto pb-2" role="group" aria-label="Filter public menu by category">
                  {menu.categoryTabs.map((category) => (
                    <button key={category.id} type="button" aria-pressed={menu.selectedCategoryId === category.id}
                      onClick={() => menu.setSelectedCategoryId(category.id)}
                      className={`shrink-0 rounded-full border px-4 py-2 text-xs font-semibold transition ${menu.selectedCategoryId === category.id
                        ? 'border-[#b6ff00] bg-[#b6ff00] text-black' : 'border-white/15 text-white/65 hover:border-[#b6ff00] hover:text-white'}`}>
                      {category.name}
                    </button>
                  ))}
                </div>
                {menu.visibleItems.length ? <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {menu.visibleItems.map((item) => (
                  <article key={item.id} className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#151715]">
                    <MenuItemImage item={item} className="h-52 w-full rounded-none border-0" />
                    <div className="p-5">
                      <p className="text-[10px] font-bold uppercase tracking-[0.17em] text-[#b6ff00]">{menu.categoryNames[item.categoryId]}</p>
                      <div className="mt-2 flex items-start justify-between gap-4">
                        <h3 className="text-lg font-bold">{item.name}</h3>
                        <span className="shrink-0 text-sm font-bold text-[#b6ff00]">{formatCurrency(item.price)}</span>
                      </div>
                      <p className="mt-2 min-h-12 text-sm leading-6 text-white/55">{item.description || 'A fresh FitPod Café favourite.'}</p>
                    </div>
                  </article>
                  ))}
                </div> : <p className="mt-8 rounded-2xl border border-white/10 bg-[#151715] p-6 text-sm text-white/60">No items are currently available in this category.</p>}
              </>
            ) : (
              <p className="mt-8 rounded-2xl border border-white/10 bg-[#151715] p-6 text-sm text-white/60">The Café menu is currently empty. Please check back soon.</p>
            )}
          </div>
        </section>

        <section className="bg-[#151715] px-5 py-14 sm:px-8 sm:py-20 lg:px-12">
          <div className="mx-auto max-w-[1264px]">
            <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#b6ff00]">Stay a little longer</p>
            <h2 className="mt-3 max-w-2xl text-4xl font-extrabold tracking-tight sm:text-5xl">A space to reset.</h2>
            <p className="mt-4 max-w-xl text-sm leading-7 text-white/60 sm:text-base">Warm textures, natural light and a quieter kind of energy. Your post-workout pause is part of the experience.</p>
            <EditorialImage src={cafeImages.atmosphere} alt="Warm café interior with natural light and seating" className="mt-8 h-[280px] rounded-2xl sm:h-[420px]" />
          </div>
        </section>

        <section className="bg-[#26351a] px-5 py-14 sm:px-8 sm:py-20 lg:px-12">
          <div className="mx-auto flex max-w-[1264px] flex-wrap items-center justify-between gap-7">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#b6ff00]">Move. Refuel. Repeat.</p>
              <h2 className="mt-3 max-w-2xl text-4xl font-extrabold uppercase leading-tight sm:text-5xl">Your next feel-good moment.</h2>
            </div>
            <Link to="/cafe-order" className="inline-flex items-center gap-2 rounded-full bg-[#b6ff00] px-6 py-3.5 text-sm font-extrabold text-black transition hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">
              Explore our Café menu <ArrowRight size={17} aria-hidden="true" />
            </Link>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
