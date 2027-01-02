import { useState } from 'react';
import { CalendarDays, Clock3, LockKeyhole, X } from 'lucide-react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import Dialog from '../../shared/components/Dialog';
import useCustomerSession from '../auth/useCustomerSession';
import { customerLoginPath } from '../auth/returnPath';
import { useWebsiteContent } from '../features/website/viewmodels/WebsiteContentProvider';
import { BookingIntentContext, NEW_BOOKING_PATH } from './bookingIntent';

const benefits = [
  [CalendarDays, 'Book your private fitness pod.'],
  [Clock3, 'Train on your schedule.'],
  [LockKeyhole, 'Enjoy secure, personal access.'],
];
const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B6FF00]';

export default function BookingIntentBoundary() {
  const session = useCustomerSession();
  const location = useLocation();
  const navigate = useNavigate();
  const [openedAt, setOpenedAt] = useState(null);
  const [imageFailed, setImageFailed] = useState(false);
  const pod = useWebsiteContent('our-pod')?.sections?.hero;
  const dismiss = () => setOpenedAt(null);
  const ready = session.status !== 'initializing';
  function open() {
    if (session.status === 'authenticated') navigate(NEW_BOOKING_PATH);
    else if (ready) setOpenedAt(location.key);
  }
  return (
    <BookingIntentContext.Provider value={{ open, ready }}>
      <Outlet />
      {openedAt === location.key && session.status === 'unauthenticated' && (
        <Dialog id="booking-sign-in" labelledBy="booking-sign-in-title" describedBy="booking-sign-in-description" onDismiss={dismiss}
          className="inset-0 m-auto w-[min(54rem,calc(100%-1.5rem))] max-h-[calc(100dvh-1.5rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] overflow-y-auto overscroll-contain rounded-3xl shadow-2xl backdrop:backdrop-blur-sm">
          <div className="relative grid overflow-hidden rounded-3xl border border-white/15 bg-[#151714] md:grid-cols-[2fr_3fr]">
            <div className="relative min-h-24 bg-[#232b1e] min-[420px]:min-h-32 md:min-h-full">
              <img src={!imageFailed && pod?.image ? pod.image : '/images/registration-gym.jpg'} alt=""
                onError={() => setImageFailed(true)} className="absolute inset-0 size-full object-cover opacity-75" />
              <div className="absolute inset-0 bg-linear-to-t from-black/50 to-transparent" />
            </div>
            <button type="button" aria-label="Close booking dialog" onClick={dismiss}
              className={`absolute top-3 right-3 grid size-11 place-items-center rounded-full border border-white/20 bg-black/70 ${focus}`}>
              <X aria-hidden="true" size={20} />
            </button>
            <section className="min-w-0 p-5 md:p-9">
              <p className="text-xs font-bold tracking-[0.16em] text-[#B6FF00]">YOUR SPACE. YOUR PACE.</p>
              <h2 id="booking-sign-in-title" tabIndex={-1} data-dialog-focus className="mt-2 text-[clamp(1.65rem,5vw,2.4rem)] leading-tight font-bold tracking-tight outline-none">Your next workout starts here.</h2>
              <p id="booking-sign-in-description" className="mt-3 text-sm leading-relaxed text-white/70">Sign in to FitPod to reserve your own private fitness space and take control of your workout.</p>
              <ul className="my-5 space-y-2.5 text-sm text-white/85">
                {benefits.map(([Icon, label]) => <li key={label} className="flex items-center gap-3"><Icon aria-hidden="true" size={17} className="shrink-0 text-[#B6FF00]" />{label}</li>)}
              </ul>
              <div className="grid gap-2">
                <Link onClick={dismiss} to={customerLoginPath(NEW_BOOKING_PATH)}
                  className={`grid min-h-11 place-items-center rounded-xl bg-[#B6FF00] px-3 text-center text-sm font-bold text-black hover:bg-white ${focus}`}>Sign In to Book Your Pod</Link>
                <Link onClick={dismiss} to={`/register?next=${encodeURIComponent(NEW_BOOKING_PATH)}`}
                  className={`grid min-h-11 place-items-center rounded-xl border border-white/20 px-3 text-sm font-semibold hover:bg-white/10 ${focus}`}>Sign Up</Link>
                <button onClick={dismiss} type="button" className={`min-h-11 rounded-xl text-sm text-white/70 hover:text-white ${focus}`}>Maybe later</button>
              </div>
            </section>
          </div>
        </Dialog>
      )}
    </BookingIntentContext.Provider>
  );
}
