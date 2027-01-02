import {
  ArrowUpRight,
  ShieldCheck,
  CalendarDays,
  Smartphone,
} from 'lucide-react';

import BookingAction from '../../../../layout/BookingAction';
import Header from '../../../../layout/Header';
import Footer from '../../../../layout/Footer';
import { useWebsiteContent } from '../../viewmodels/WebsiteContentProvider';

const buttonPrimary =
  'inline-flex min-h-12 items-center justify-center gap-2 rounded-[10px] bg-[#B6FF00] px-5 py-3.5 text-[13px] font-semibold tracking-[0.3px] text-black transition-all duration-200 hover:-translate-y-1 hover:bg-[#A5E600]';

const BACKGROUND = '#0A0A0A';
const podFeatures = [
  {
    label: 'SECURE ENTRY',
    title: 'Smart Access Experience',
    description:
      'Use secure digital access for your reserved session. Your booking and entry information stay connected.',
    icon: ShieldCheck,
  },
  {
    label: 'YOUR SCHEDULE',
    title: 'Flexible Online Booking',
    description:
      'View available fixed sessions, choose your preferred date and time slot, and review your reservation online.',
    icon: CalendarDays,
  },
  {
    label: 'STAY CONNECTED',
    title: 'Digital Customer Experience',
    description:
      'The FitPod mobile app and online customer platform bring your bookings, session information and support together.',
    icon: Smartphone,
  },
];

const bookingSteps = [
  {
    number: '01',
    title: 'Choose & reserve',
    description:
      'Select individual or group, then choose an available fixed time slot.',
  },
  {
    number: '02',
    title: 'Review your session',
    description:
      'Check your date, session duration and booking summary.',
  },
  {
    number: '03',
    title: 'Arrive & access',
    description:
      'Follow your smart-entry instructions and enjoy your private pod.',
  },
];

const ServicesPage = () => {
  const content = useWebsiteContent('services')?.sections;
  const serviceIcons = { ShieldCheck, CalendarDays, Smartphone };
  const currentFeatures = content?.connectedExperience?.cards?.map((item) => ({
    label: item.eyebrow, title: item.title, description: item.description,
    icon: serviceIcons[item.icon] || Smartphone,
  })) || podFeatures;
  const currentSteps = content?.bookingProcess?.steps || bookingSteps;
  return (
    
    <div
      className="min-h-screen overflow-hidden text-white"
      style={{ backgroundColor: BACKGROUND }}
    >
<Header />

      <main className="pt-[88px] overflow-hidden bg-[#0A0A0A]">

        {/* HERO SECTION */}
        <section className="px-6 py-20 sm:px-10 lg:px-16 lg:py-24">
          <div className="mx-auto flex w-full max-w-[1312px] flex-col items-start gap-12">

            <div className="flex flex-col items-start gap-6">
              <p className="text-xs font-semibold tracking-[0.2em] text-[#B6FF00]">
                {content?.hero?.eyebrow || 'FITNESS, WITHOUT THE FRICTION'}
              </p>

              <h1 className="text-4xl font-bold leading-[1.1] tracking-tight text-white sm:text-5xl">
                {content?.hero?.headingLine1 || 'YOUR SESSION.'}
                <br />
                {content?.hero?.headingLine2 || 'YOUR WAY.'}
              </h1>

              <p className="max-w-[660px] text-base leading-6 text-[#A0A0A0]">
                {content?.hero?.description || 'Private space, thoughtful technology and flexible online booking. Everything works together so you can focus on your workout.'}
              </p>
            </div>

            <div className="h-[260px] w-full overflow-hidden rounded-2xl bg-[#171717] sm:h-[360px] lg:h-[460px]">
              <img
                src={content?.hero?.image || 'https://images.unsplash.com/photo-1534438327276-14e5300c3a48?auto=format&fit=crop&w=1600&q=85'}
                alt={content?.hero?.imageAlt || 'Modern gym workout space'}
                className="h-full w-full object-cover"
              />
            </div>

          </div>
        </section>

        {/* PRIVATE GYM POD RENTAL */}
        <section className="px-6 py-20 sm:px-10 lg:px-16 lg:py-24">
          <div className="mx-auto flex w-full max-w-[1312px] flex-col items-start gap-12">

            <div className="flex flex-col items-start gap-6">
              <p className="text-xs font-semibold tracking-[0.2em] text-[#B6FF00]">
                {content?.podRental?.eyebrow || '01 / PRIVATE GYM POD RENTAL'}
              </p>

              <h2 className="text-4xl font-bold leading-[1.1] tracking-tight text-white sm:text-5xl">
                {content?.podRental?.headingLine1 || 'The whole pod.'}
                <br />
                {content?.podRental?.headingLine2 || 'Not just a place in it.'}
              </h2>

              <p className="max-w-[660px] text-base leading-6 text-[#A0A0A0]">
                {content?.podRental ? `${content.podRental.descriptionBeforePolicy} 60-minute ${content.podRental.descriptionAfterPolicy}` : 'Reserve a fully equipped, air-conditioned gym pod for a private 60-minute workout. No shared floor with strangers.'}
              </p>
            </div>

            <div className="grid w-full grid-cols-1 gap-4 md:grid-cols-2">

              <div className="flex flex-col items-start gap-6 rounded-2xl border border-[#303030] bg-[#171717] p-6 sm:p-7">
                <p className="text-xs font-semibold tracking-[0.2em] text-[#B6FF00]">
                  {content?.podRental?.cards?.[0]?.eyebrow || 'INDIVIDUAL'}
                </p>

                <h3 className="text-2xl font-semibold leading-7 text-white">
                  {content?.podRental?.cards?.[0]?.title || 'Time to focus on you.'}
                </h3>

                <p className="text-base leading-6 text-[#A0A0A0]">
                  {content?.podRental?.cards?.[0]?.description || 'Reserve the pod for a personal workout. Strength, cardio or resistance: follow your own routine in your own space.'}
                </p>
              </div>

              <div className="flex flex-col items-start gap-6 rounded-2xl border border-[#303030] bg-[#171717] p-6 sm:p-7">
                <p className="text-xs font-semibold tracking-[0.2em] text-[#B6FF00]">
                  {content?.podRental?.cards?.[1]?.eyebrow || 'GROUP'}
                </p>

                <h3 className="text-2xl font-semibold leading-7 text-white">
                  {content?.podRental?.cards?.[1]?.title || 'Your people. Your energy.'}
                </h3>

                <p className="text-base leading-6 text-[#A0A0A0]">
                  {content?.podRental?.cards?.[1]?.description || 'Choose a group booking and train with selected friends. Share the session without sharing your space with strangers.'}
                </p>
              </div>

            </div>
          </div>
        </section>

        {/* CONNECTED EXPERIENCE */}
        <section className="bg-[#171717] px-6 py-20 sm:px-10 lg:px-16 lg:py-24">
          <div className="mx-auto flex w-full max-w-[1312px] flex-col items-start gap-12">

            <div className="flex flex-col items-start gap-6">
              <p className="text-xs font-semibold tracking-[0.2em] text-[#B6FF00]">
                {content?.connectedExperience?.eyebrow || '02 / A CONNECTED EXPERIENCE'}
              </p>

              <h2 className="text-4xl font-bold leading-[1.1] tracking-tight text-white sm:text-5xl">
                {content?.connectedExperience?.headingLine1 || 'Smart where it matters.'}
                <br />
                {content?.connectedExperience?.headingLine2 || 'Simple where it should be.'}
              </h2>
            </div>

            <div className="grid w-full grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">

              {currentFeatures.map((feature) => {
                const Icon = feature.icon;

                return (
                  <div
                    key={feature.title}
                    className="flex flex-col items-start gap-6 rounded-2xl border border-[#303030] bg-[#171717] p-6 sm:p-7"
                  >
                    <Icon
                      size={25}
                      strokeWidth={1.6}
                      className="text-[#B6FF00]"
                    />

                    <p className="text-xs font-semibold tracking-[0.2em] text-[#B6FF00]">
                      {feature.label}
                    </p>

                    <h3 className="text-2xl font-semibold leading-7 text-white">
                      {feature.title}
                    </h3>

                    <p className="text-base leading-6 text-[#A0A0A0]">
                      {feature.description}
                    </p>
                  </div>
                );
              })}

            </div>
          </div>
        </section>

        {/* BOOKING PROCESS */}
        <section className="px-6 py-20 sm:px-10 lg:px-16 lg:py-24">
          <div className="mx-auto flex w-full max-w-[1312px] flex-col items-start gap-12">

            <div className="flex flex-col items-start gap-6">
              <p className="text-xs font-semibold tracking-[0.2em] text-[#B6FF00]">
                {content?.bookingProcess?.eyebrow || 'FROM BOOKING TO YOUR FIRST REP'}
              </p>

              <h2 className="text-4xl font-bold leading-[1.1] tracking-tight text-white sm:text-5xl">
                {content?.bookingProcess?.headingLine1 || 'A little planning.'}
                <br />
                {content?.bookingProcess?.headingLine2 || 'A lot more possibility.'}
              </h2>
            </div>

            <div className="grid w-full grid-cols-1 gap-4 md:grid-cols-3">

              {currentSteps.map((step) => (
                <div
                  key={step.number}
                  className="flex flex-col items-start gap-6 rounded-2xl border border-[#303030] bg-[#171717] p-6 sm:p-7"
                >
                  <p className="text-xs font-semibold tracking-[0.2em] text-[#B6FF00]">
                    {step.number}
                  </p>

                  <h3 className="text-2xl font-semibold leading-7 text-white">
                    {step.title}
                  </h3>

                  <p className="text-base leading-6 text-[#A0A0A0]">
                    {step.description}
                  </p>
                </div>
              ))}

            </div>

            <p className="text-sm leading-5 text-[#A0A0A0]">
              Every workout is 60 minutes. A 15-minute cleaning and
              ventilation buffer separates sessions.
            </p>

          </div>
        </section>

        {/* CTA SECTION */}
        <section className="bg-[#263018] px-6 py-20 sm:px-10 lg:px-16 lg:py-24">
          <div className="mx-auto flex w-full max-w-[1312px] flex-col items-start gap-10">

            <p className="text-xs font-semibold tracking-[0.2em] text-[#B6FF00]">
              {content?.closingCta?.eyebrow || 'MAKE ROOM FOR YOUR NEXT CHAPTER'}
            </p>

            <h2 className="text-5xl font-bold leading-[1.1] tracking-tight text-white sm:text-6xl">
              {content?.closingCta?.headingLine1 || 'YOUR SPACE IS'}
              <br />
              {content?.closingCta?.headingLine2 || 'WAITING.'}
            </h2>

            <BookingAction className={buttonPrimary}>
              {content?.closingCta?.buttonLabel || 'Book Your Pod'}
              <ArrowUpRight size={16} />
            </BookingAction>

          </div>
        </section>

      </main>

      <Footer />
    </div>
      

  );
};

export default ServicesPage;
