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
import { requestedCustomerReturnPath } from '../customer/auth/returnPath';

function CustomerSessionGate({ guestOnly, children }) {
  const { search } = useLocation();
  const session = useSyncExternalStore(subscribe, snapshot, snapshot);
  if (session.status === 'initializing') {
    return <main className="grid min-h-dvh place-items-center bg-[#050605] p-6 text-center text-white">
      {session.retry ? <div role="alert">
        <p>We couldn’t check your session. Check your connection and try again.</p>
        <button className="mt-5 rounded-xl bg-[#B6FF00] px-6 py-3 font-semibold text-black" onClick={() => restore(true)}>Retry</button>
      </div> : <p role="status">Checking your session…</p>}
    </main>;
  }
  if (guestOnly && session.status === 'authenticated') return <Navigate replace to={requestedCustomerReturnPath(search)} />;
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
  } else {
    const path = pathname.toLowerCase().replace(/\/$/, '');
    const authTitles = {
      '/login': 'Sign In',
      '/customer/login': 'Sign In',
      '/register': 'Sign Up',
      '/forgot-password': 'Forgot Password',
      '/reset-password': 'Reset Password',
      '/admin/login': 'Admin Login',
      '/staff/login': 'Staff Login',
    };
    document.title = Object.hasOwn(authTitles, path) ? `${authTitles[path]} | FitPod` : 'FitPod';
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
  /^\/(customer|profile|friends|wallet|cafe-order)(?:\/|$)/i.test(pathname)
) {
  return (
    <CustomerSessionGate guestOnly={guestOnly}>
      {routes}
    </CustomerSessionGate>
  );
}

return routes;
}
