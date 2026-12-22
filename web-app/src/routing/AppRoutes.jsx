import { useLayoutEffect } from 'react';
import { Routes, useLocation } from 'react-router-dom';
import { getAppRouteElements } from './routeElements';

export default function AppRoutes() {
  const { pathname } = useLocation();
  useLayoutEffect(() => window.syncPortalDocument?.(), [pathname]);
  return <Routes>{getAppRouteElements()}</Routes>;
}
