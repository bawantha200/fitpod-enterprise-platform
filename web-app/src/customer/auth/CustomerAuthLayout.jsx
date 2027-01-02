import Footer from '../layout/Footer';
import Header from '../layout/Header';
import { homeHeroBackground } from '../features/website/models/homeHeroBackground';
import { useWebsiteContent } from '../features/website/viewmodels/WebsiteContentProvider';

export default function CustomerAuthLayout({ titleId, children }) {
  const home = useWebsiteContent('home')?.sections;

  return (
    <div className="flex min-h-dvh flex-col bg-[#080908] text-white">
      <Header />
      <main className="flex-1 px-3 pt-[98px] pb-6 sm:px-6 md:px-8 md:pt-[122px] md:pb-12">
        <div className="mx-auto grid max-w-[460px] items-start md:max-w-[1200px] md:grid-cols-2 md:gap-7 lg:gap-10 xl:gap-16">
          <section aria-labelledby="customer-auth-intro" className="hidden min-w-0 md:block">
            <div
              className="relative isolate aspect-[16/10] overflow-hidden rounded-3xl border border-white/10 bg-[#182019] bg-cover bg-center md:[background-image:var(--auth-hero-image)]"
              style={{ '--auth-hero-image': homeHeroBackground(home) }}
            >
              <div aria-hidden="true" className="absolute inset-0 -z-10 bg-linear-to-t from-black/60 via-transparent to-transparent" />
              <p className="absolute bottom-4 left-4 rounded-full border border-white/15 bg-black/80 px-3 py-2 text-[10px] font-extrabold tracking-[0.18em] text-[#B6FF00] sm:bottom-5 sm:left-5">
                PRIVATE GYM PODS
              </p>
            </div>
            <div className="mt-5 sm:mt-7">
              <h2 id="customer-auth-intro" className="text-4xl leading-[1.02] font-black tracking-tight sm:text-5xl xl:text-6xl">
                Your space.<br />
                <span className="text-[#B6FF00]">Your pace.</span>
              </h2>
              <p className="mt-3.5 max-w-sm text-sm leading-6 text-white/70 sm:mt-4 sm:text-base sm:leading-7">
                Book a private gym pod, manage your sessions, and train on your own terms.
              </p>
            </div>
          </section>

          <section aria-labelledby={titleId} className="min-w-0 rounded-2xl border border-white/10 bg-[#111311] p-4 min-[375px]:p-5 md:rounded-3xl md:px-6 md:py-8 lg:px-9">
            <div className="mx-auto max-w-[460px]">
              {children}
            </div>
          </section>
        </div>
      </main>
      <Footer legalLinks={<><span>Privacy policy (unavailable)</span><span>Terms &amp; conditions (unavailable)</span></>} />
    </div>
  );
}
