import {
  Fragment,
  lazy,
  Suspense,
  useLayoutEffect,
  useSyncExternalStore,
} from 'react';

import {
  Navigate,
  Routes,
  useLocation,
} from 'react-router-dom';
import { getAppRouteElements } from './routeElements';
import { restore, snapshot, subscribe } from '../shared/services/auth/customerSession';

function CustomerSessionGate({ guestOnly, children }) {
  const session = useSyncExternalStore(subscribe, snapshot, snapshot);
  if (session.status === 'initializing') {
    return <main className="grid min-h-dvh place-items-center bg-[#050605] p-6 text-center text-white">
      {session.retry ? <div role="alert">
        <p>We couldn’t check your session. Check your connection and try again.</p>
        <button className="mt-5 rounded-xl bg-[#B6FF00] px-6 py-3 font-semibold text-black" onClick={() => restore(true)}>Retry</button>
      </div> : <p role="status">Checking your session…</p>}
    </main>;
  }
  if (guestOnly && session.status === 'authenticated') return <Navigate replace to="/customer/home" />;
  // A storage event changes the session without changing the URL. Discard
  // the previous customer's mounted pages and re-run their route guards.
  return <Fragment key={session.user?.id ?? 'guest'}>{children}</Fragment>;
}

const CustomerChatbotHost = lazy(() => import('../customer/features/chatbot/views/components/CustomerChatbotHost'));

export default function AppRoutes() {
  const { pathname } = useLocation();
useLayoutEffect(() => {
  window.syncPortalDocument?.();

  if (import.meta.env.MODE === 'customer-test') {
    document.title = 'FitPod · Neon test';
  }
}, [pathname]);

const guestOnly =
  /^\/(login|register|customer\/login)\/?$/i.test(pathname);

const routes = (
  <>
    <Routes>{getAppRouteElements()}</Routes>

    <Suspense fallback={null}>
      <CustomerChatbotHost pathname={pathname} />
    </Suspense>
  </>
);

if (
  guestOnly ||
  /^\/(customer|profile|friends|wallet|cafe-order|contact)(?:\/|$)/i.test(pathname)
) {
  return (
    <CustomerSessionGate guestOnly={guestOnly}>
      {routes}
    </CustomerSessionGate>
  );
}

return routes;
}
