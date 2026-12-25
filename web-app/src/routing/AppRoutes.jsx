import { lazy, Suspense, useLayoutEffect } from 'react';
import { Routes, useLocation } from 'react-router-dom';
import { getAppRouteElements } from './routeElements';

const CustomerChatbotHost = lazy(() => import('../customer/features/chatbot/views/components/CustomerChatbotHost'));

export default function AppRoutes() {
  const { pathname } = useLocation();
  useLayoutEffect(() => window.syncPortalDocument?.(), [pathname]);
  return (
    <>
      <Routes>{getAppRouteElements()}</Routes>
      <Suspense fallback={null}>
        <CustomerChatbotHost pathname={pathname} />
      </Suspense>
    </>
  );
}
