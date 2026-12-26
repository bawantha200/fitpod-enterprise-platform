'use strict';

// Reads the existing published FAQ snapshot only. A policy resolver must explicitly approve
// each entry and assign an access level; without one, FAQ content is excluded from chatbot use.
const createPublishedFaqSource = ({ websiteContentRepository, resolveAccess } = {}) => {
  if (!websiteContentRepository || typeof websiteContentRepository.getPublishedContent !== 'function') {
    throw new TypeError('The published website content repository is required.');
  }
  return Object.freeze({
    async search({ question, accessLevels }) {
      if (typeof resolveAccess !== 'function') return [];
      const target = await websiteContentRepository.getPublishedContent('faq');
      const items = target?.content?.sections?.questions?.items;
      if (!Array.isArray(items)) return [];
      const queryTokens = new Set(question.toLowerCase().match(/[a-z0-9]+/g) || []);
      return items.flatMap((item) => {
        const access = resolveAccess({ itemId: item?.id, publishedVersion: target.published_version });
        if (!access || access.approved !== true || !accessLevels.includes(access.accessLevel)
          || typeof item?.question !== 'string' || typeof item?.answer !== 'string') return [];
        const tokens = new Set(`${item.question} ${item.answer}`.toLowerCase().match(/[a-z0-9]+/g) || []);
        const overlap = [...queryTokens].filter((token) => tokens.has(token)).length;
        const rank = queryTokens.size ? overlap / queryTokens.size : 0;
        return [{ id: `faq:${item.id}`, question: item.question, answer: item.answer,
          accessLevel: access.accessLevel, approved: true, sourceModule: 'M06',
          sourceReference: `website_contents:faq:${item.id}`, sourceVersion: target.published_version, rank }];
      });
    },
  });
};

module.exports = { createPublishedFaqSource };
