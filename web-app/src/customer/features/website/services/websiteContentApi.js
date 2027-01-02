import apiClient from '../../../../shared/services/api/apiClient';
import { validateContentTarget } from '../../../../shared/models/website-content/websiteContentContract.js';

export const WEBSITE_CONTENT_KEYS = Object.freeze([
  'home',
  'about',
  'our-pod',
  'services',
  'cafe',
  'faq',
  'contact',
  'shared-header',
  'shared-footer',
]);

const allowedKeys = new Set(WEBSITE_CONTENT_KEYS);

export const parsePublishedWebsiteContents = (response) => {
  const payload = response?.data;
  if (payload?.success !== true || !Array.isArray(payload.data)) return {};

  const contents = {};
  const seenKeys = new Set();

  payload.data.forEach((entry) => {
    const key = entry?.content_key;
    if (!allowedKeys.has(key) || seenKeys.has(key)) return;
    seenKeys.add(key);

    if (!entry.content || typeof entry.content !== 'object' || Array.isArray(entry.content)) return;
    if (Object.keys(validateContentTarget(key, entry.content)).length > 0) return;
    contents[key] = entry.content;
  });

  return contents;
};

export const createWebsiteContentApi = (client = apiClient) => {
  let publishedContentsRequest;
  let inFlight;
  let lastKnownGoodContents;
  let expiresAt = 0;
  const revalidationWindowMs = 30_000;
  const logoListeners = new Set();
  const getPublishedLogo = () => lastKnownGoodContents?.['shared-header']?.sections.brand.logoReference ?? null;

  function getPublishedContents({ force = false } = {}) {
    if (inFlight) return inFlight;
    if (!force && publishedContentsRequest && Date.now() < expiresAt) return publishedContentsRequest;
    // This is a public read. Do not send the customer bearer from the shared client.
    const request = client.get('/website-contents', { headers: { Authorization: false } })
      .then(parsePublishedWebsiteContents)
      .then((contents) => {
        if (inFlight !== request) return inFlight ?? (lastKnownGoodContents || {});
        const previousLogo = getPublishedLogo();
        if (Object.keys(contents).length) lastKnownGoodContents = contents;
        expiresAt = Date.now() + revalidationWindowMs;
        if (getPublishedLogo() !== previousLogo) logoListeners.forEach(listener => listener());
        return lastKnownGoodContents || {};
      })
      .catch(() => {
        if (inFlight === request) {
          publishedContentsRequest = null;
          expiresAt = 0;
        }
        return lastKnownGoodContents || {};
      })
      .finally(() => {
        if (inFlight === request) inFlight = null;
      });
    inFlight = publishedContentsRequest = request;
    return request;
  }

  return {
    getPublishedContents,
    refreshPublishedContents: () => getPublishedContents({ force: true }),
    invalidatePublishedContents() {
      // A read started before a confirmed publish cannot replace the new snapshot.
      inFlight = null;
      return getPublishedContents({ force: true });
    },
    getPublishedLogo,
    subscribeToPublishedLogo(listener) {
      logoListeners.add(listener);
      return () => logoListeners.delete(listener);
    },
  };
};

const websiteContentApi = createWebsiteContentApi();

export default websiteContentApi;
