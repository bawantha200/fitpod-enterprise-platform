import { useEffect, useSyncExternalStore } from 'react';
import websiteContentApi from '../../customer/features/website/services/websiteContentApi';

const noLogo = () => null;

export default function usePublishedPortalLogo() {
  const logo = useSyncExternalStore(websiteContentApi.subscribeToPublishedLogo, websiteContentApi.getPublishedLogo, noLogo);

  useEffect(() => {
    void websiteContentApi.getPublishedContents();
    function revalidate() {
      if (document.visibilityState === 'visible') void websiteContentApi.refreshPublishedContents();
    }
    window.addEventListener('focus', revalidate);
    return () => window.removeEventListener('focus', revalidate);
  }, []);

  return logo;
}
