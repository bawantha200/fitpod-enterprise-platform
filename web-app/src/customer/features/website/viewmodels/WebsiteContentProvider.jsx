import { createContext, useContext, useEffect, useState } from 'react';
import { Outlet } from 'react-router-dom';
import websiteContentApi from '../services/websiteContentApi';

const WebsiteContentContext = createContext({});

export function WebsiteContentProvider({ children, initialContents = {} }) {
  const [contents, setContents] = useState(initialContents);

  useEffect(() => {
    let isMounted = true;
    const apply = (publishedContents) => { if (isMounted) setContents(publishedContents); };
    websiteContentApi.getPublishedContents().then(apply);
    const refresh = () => {
      if (document.visibilityState === 'visible') websiteContentApi.refreshPublishedContents().then(apply);
    };
    const timer = window.setInterval(refresh, 30_000);
    window.addEventListener('focus', refresh);

    return () => { isMounted = false; window.clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, []);

  return (
    <WebsiteContentContext.Provider value={contents}>
      {children}
    </WebsiteContentContext.Provider>
  );
}

export function CustomerWebsiteContentBoundary() {
  return <WebsiteContentProvider><Outlet /></WebsiteContentProvider>;
}

// The hook is colocated with its provider to keep the public content context together.
// eslint-disable-next-line react-refresh/only-export-components
export function useWebsiteContent(contentKey) {
  return useContext(WebsiteContentContext)[contentKey];
}
