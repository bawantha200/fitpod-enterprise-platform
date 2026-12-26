'use strict';

const { createGeminiProvider } = require('./services/geminiProvider');
const { createChatbotService } = require('./services/chatbotService');
const { createChatbotRateLimiter } = require('./services/chatbotRateLimiter');
const { createChatbotRouter } = require('./routes/chatbotRoutes');
const { createChatbotSettingsRepository } = require('./repositories/chatbotSettingsRepository');
const { createChatbotCategoryRepository } = require('./repositories/chatbotCategoryRepository');
const { createChatbotKnowledgeRepository } = require('./repositories/chatbotKnowledgeRepository');
const { createPublishedFaqSource } = require('./repositories/publishedFaqSource');
const { createChatbotAdminService } = require('./services/chatbotAdminService');
const { createAdminChatbotRouter } = require('./routes/adminChatbotRoutes');

const createChatbotModule = ({ db, authenticateCustomer, provider,
  allowLiveInference = false, faqAccessResolver = null, websiteContentRepository: contentRepository,
  rateLimiter, requireAdmin } = {}) => {
  const executor = db || require('../../shared/db/db');
  const authMiddleware = authenticateCustomer || require('../customer-identity/middleware/customerAuth');
  const faqRepository = contentRepository || (faqAccessResolver
    ? require('../website-content/repositories/websiteContentRepository') : { getPublishedContent: async () => null });
  const settingsRepository = createChatbotSettingsRepository({ db: executor });
  const categoryRepository = createChatbotCategoryRepository({ db: executor });
  const knowledgeRepository = createChatbotKnowledgeRepository({ db: executor });
  const faqSource = createPublishedFaqSource({ websiteContentRepository: faqRepository, resolveAccess: faqAccessResolver });
  const limits = rateLimiter || createChatbotRateLimiter();
  const service = createChatbotService({ settingsRepository, knowledgeRepository, faqSource,
    provider: provider || createGeminiProvider(), allowLiveInference, rateLimiter: limits });
  const router = createChatbotRouter({ service, customerAuth: authMiddleware, rateLimiter: limits });
  const adminService = createChatbotAdminService({ settingsRepository, categoryRepository, knowledgeRepository, chatbotService: service });
  const adminRouter = requireAdmin ? createAdminChatbotRouter({ service: adminService, requireAdmin }) : null;
  return Object.freeze({ router, adminRouter, service, adminService, settingsRepository, categoryRepository, knowledgeRepository, rateLimiter: limits });
};

module.exports = { createChatbotModule };
