'use strict';

const { createGeminiProvider } = require('./services/geminiProvider');
const { createChatbotService } = require('./services/chatbotService');
const { createChatbotRateLimiter } = require('./services/chatbotRateLimiter');
const { createChatbotAgeConfirmationService } = require('./services/chatbotAgeConfirmationService');
const { createChatbotRouter } = require('./routes/chatbotRoutes');
const { createChatbotSettingsRepository } = require('./repositories/chatbotSettingsRepository');
const { createChatbotCategoryRepository } = require('./repositories/chatbotCategoryRepository');
const { createChatbotKnowledgeRepository } = require('./repositories/chatbotKnowledgeRepository');
const { createPublishedFaqSource } = require('./repositories/publishedFaqSource');
const { createChatbotAdminService } = require('./services/chatbotAdminService');
const { createAdminChatbotRouter } = require('./routes/adminChatbotRoutes');
const { DEFAULTS } = require('./services/chatbotService');

const SYNTHETIC_TEST_QUESTION = 'Does Demo Facility Alpha provide lockers?';
const SYNTHETIC_TEST_KNOWLEDGE = Object.freeze({
  id: 'synthetic-demo-facility-public-v1',
  version: 1,
  sourceType: 'synthetic',
  question: 'Demo Facility Alpha visitor facilities',
  answer: 'Demo Facility Alpha provides lockers for visitors.',
  access_level: 'PUBLIC',
  is_active: true,
  category_active: true,
  approved_by: 'server-synthetic-approval',
  approved_at: '2026-12-25T00:00:00.000Z',
  rank: 0.2,
});

const createChatbotModule = ({ db, authenticateCustomer, provider,
  allowCustomerLiveInference = false, allowAdminSyntheticInference = false, allowAdminKnowledgeInference = false,
  runtimeEnvironment = process.env.NODE_ENV, faqAccessResolver = null,
  websiteContentRepository: contentRepository, externalKnowledgeAuthorizer = null,
  walletBalanceService = null, rateLimiter, requireAdmin } = {}) => {
  const executor = db || require('../../shared/db/db');
  const authMiddleware = authenticateCustomer || require('../customer-identity/middleware/customerAuth');
  const faqRepository = contentRepository || (faqAccessResolver
    ? require('../website-content/repositories/websiteContentRepository') : { getPublishedContent: async () => null });
  const settingsRepository = createChatbotSettingsRepository({ db: executor });
  const categoryRepository = createChatbotCategoryRepository({ db: executor });
  const knowledgeRepository = createChatbotKnowledgeRepository({ db: executor });
  const faqSource = createPublishedFaqSource({ websiteContentRepository: faqRepository, resolveAccess: faqAccessResolver });
  const limits = rateLimiter || createChatbotRateLimiter();
  const ageConfirmationService = createChatbotAgeConfirmationService();
  const service = createChatbotService({ settingsRepository, knowledgeRepository, faqSource, runtimeEnvironment,
    provider: provider || createGeminiProvider(),
    walletBalanceService,
    allowLiveInference: allowCustomerLiveInference === true
      && (runtimeEnvironment === 'development' || runtimeEnvironment === 'production'),
    allowAdminLiveInference: allowAdminKnowledgeInference === true && runtimeEnvironment === 'development',
    externalKnowledgeAuthorizer: externalKnowledgeAuthorizer || (async ({ sourceId, publishedVersion, accessLevel }) => {
      if (accessLevel !== 'PUBLIC') return null;
      return knowledgeRepository.getExternalAiAuthorization({ id: sourceId, publishedVersion });
    }), rateLimiter: limits });
  const router = createChatbotRouter({ service, customerAuth: authMiddleware, rateLimiter: limits,
    ageConfirmationService });
  const adminSyntheticService = createChatbotService({
    settingsRepository: { getPublicSettings: async () => ({ ...DEFAULTS, enabled: true,
      fallbackMessage: 'Synthetic test information is unavailable.' }) },
    knowledgeRepository: {
      getExactMatches: async () => [],
      searchPublished: async ({ accessLevels }) => accessLevels.includes('PUBLIC') ? [SYNTHETIC_TEST_KNOWLEDGE] : [],
    },
    provider: provider || createGeminiProvider(),
    allowLiveInference: allowAdminSyntheticInference === true && runtimeEnvironment === 'development',
    allowAdminLiveInference: allowAdminSyntheticInference === true && runtimeEnvironment === 'development',
    externalKnowledgeAuthorizer: async ({ sourceId, publishedVersion, accessLevel }) =>
      sourceId === SYNTHETIC_TEST_KNOWLEDGE.id && publishedVersion === SYNTHETIC_TEST_KNOWLEDGE.version
        && accessLevel === 'PUBLIC'
        ? { authorized: true, sourceId, publishedVersion, accessLevel } : null,
    rateLimiter: limits,
  });
  const adminService = createChatbotAdminService({ settingsRepository, categoryRepository, knowledgeRepository,
    chatbotService: service, adminSyntheticService, syntheticTestQuestion: SYNTHETIC_TEST_QUESTION });
  const adminRouter = requireAdmin ? createAdminChatbotRouter({ service: adminService, requireAdmin }) : null;
  return Object.freeze({ router, adminRouter, service, adminService, settingsRepository, categoryRepository,
    knowledgeRepository, rateLimiter: limits, ageConfirmationService });
};

module.exports = { createChatbotModule };
