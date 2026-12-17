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

  return {
    getPublishedContents() {
      if (!publishedContentsRequest) {
        publishedContentsRequest = client.get('/website-contents')
          .then(parsePublishedWebsiteContents)
          .catch(() => ({}));
      }
      return publishedContentsRequest;
    },
  };
};

const websiteContentApi = createWebsiteContentApi();

export default websiteContentApi;
