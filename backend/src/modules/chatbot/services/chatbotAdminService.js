'use strict';

const { DEFAULTS } = require('./chatbotService');

const fail = (statusCode, code, message) => { throw Object.assign(new Error(message), { statusCode, code }); };
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const cleanText = (value, max, { optional = false } = {}) => {
  if (optional && (value === null || value === undefined || value === '')) return null;
  if (typeof value !== 'string' || value.trim().length < 1 || value.length > max
    || /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(value)) fail(400, 'CHATBOT_INVALID_INPUT', 'One or more chatbot fields are invalid.');
  return value.trim();
};
const brandingText = (value, max) => {
  const text = cleanText(value, max);
  if (/[<>\u0000-\u001f\u007f]/.test(text)) fail(400, 'CHATBOT_INVALID_INPUT', 'Branding fields must contain plain text.');
  return text;
};
const expectedVersion = (value) => {
  if (!Number.isSafeInteger(value) || value < 1) fail(400, 'CHATBOT_INVALID_VERSION', 'A current chatbot version is required.');
  return value;
};
const entryId = (value) => {
  if (!uuidPattern.test(value || '')) fail(400, 'CHATBOT_INVALID_INPUT', 'Knowledge identifier is invalid.');
  return value;
};
const accessLevels = new Set(['PUBLIC', 'AUTHENTICATED_CUSTOMER']);
const sourceModules = new Set(['M01', 'M02', 'M03', 'M04', 'M06']);

function settingsInput(value, allowVersion = true) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(400, 'CHATBOT_INVALID_INPUT', 'Settings are invalid.');
  const allowed = new Set(['enabled', 'displayName', 'launcherText', 'subtitle', 'welcomeMessage', 'suggestedQuestions', 'fallbackMessage', 'signInGuidance', 'supportContact', ...(allowVersion ? ['expectedVersion'] : [])]);
  if (Object.keys(value).some((key) => !allowed.has(key))) fail(400, 'CHATBOT_INVALID_INPUT', 'Settings contain unsupported fields.');
  if (typeof value.enabled !== 'boolean') fail(400, 'CHATBOT_INVALID_INPUT', 'Enabled must be true or false.');
  if (!Array.isArray(value.suggestedQuestions) || value.suggestedQuestions.length > 8) fail(400, 'CHATBOT_INVALID_INPUT', 'Suggested questions are invalid.');
  const suggestedQuestions = value.suggestedQuestions.map((question) => cleanText(question, 160));
  const support = value.supportContact;
  if (!support || typeof support !== 'object' || Array.isArray(support)
    || Object.keys(support).some((key) => !['label', 'email', 'phone', 'url'].includes(key))) {
    fail(400, 'CHATBOT_INVALID_INPUT', 'Support contact is invalid.');
  }
  const supportContact = {};
  for (const key of ['label', 'email', 'phone', 'url']) {
    if (support[key] !== undefined && support[key] !== '') supportContact[key] = cleanText(support[key], 200);
  }
  if (supportContact.url) {
    try { const url = new URL(supportContact.url); if (url.protocol !== 'https:' || url.username || url.password) throw new Error(); }
    catch { fail(400, 'CHATBOT_INVALID_INPUT', 'Support URL must be a safe HTTPS URL.'); }
  }
  return {
    expectedVersion: allowVersion ? expectedVersion(value.expectedVersion) : undefined,
    settings: {
      enabled: value.enabled,
      displayName: brandingText(value.displayName, 40),
      launcherText: brandingText(value.launcherText, 24),
      subtitle: brandingText(value.subtitle, 80),
      welcomeMessage: cleanText(value.welcomeMessage, 500),
      suggestedQuestions,
      fallbackMessage: cleanText(value.fallbackMessage, 500),
      signInGuidance: cleanText(value.signInGuidance, 300),
      supportContact,
    },
  };
}

function entryInput(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(400, 'CHATBOT_INVALID_INPUT', 'Knowledge fields are invalid.');
  const allowed = new Set(['categoryId', 'question', 'answer', 'keywords', 'aliases', 'accessLevel', 'sourceModule', 'sourceReference', 'expiresAt', 'isActive']);
  if (Object.keys(value).some((key) => !allowed.has(key))) fail(400, 'CHATBOT_INVALID_INPUT', 'Knowledge contains unsupported fields.');
  if (!uuidPattern.test(value.categoryId || '')) fail(400, 'CHATBOT_INVALID_INPUT', 'A valid category is required.');
  if (!accessLevels.has(value.accessLevel)) fail(400, 'CHATBOT_INVALID_INPUT', 'Access level is invalid.');
  if (!sourceModules.has(value.sourceModule)) fail(400, 'CHATBOT_INVALID_INPUT', 'Source module is invalid.');
  const list = (items, name) => {
    if (!Array.isArray(items) || items.length > 20) fail(400, 'CHATBOT_INVALID_INPUT', `${name} are invalid.`);
    return items.map((item) => cleanText(item, 200));
  };
  let expiresAt = null;
  if (value.expiresAt !== null && value.expiresAt !== undefined && value.expiresAt !== '') {
    if (typeof value.expiresAt !== 'string' || !Number.isFinite(Date.parse(value.expiresAt))) fail(400, 'CHATBOT_INVALID_INPUT', 'Expiry date is invalid.');
    expiresAt = new Date(value.expiresAt).toISOString();
  }
  if (value.isActive !== undefined && typeof value.isActive !== 'boolean') fail(400, 'CHATBOT_INVALID_INPUT', 'Active state must be true or false.');
  return {
    categoryId: value.categoryId,
    question: cleanText(value.question, 300),
    answer: cleanText(value.answer, 4000),
    keywords: list(value.keywords, 'Keywords'),
    aliases: list(value.aliases, 'Aliases'),
    accessLevel: value.accessLevel,
    sourceModule: value.sourceModule,
    sourceReference: cleanText(value.sourceReference, 200, { optional: true }),
    expiresAt,
    isActive: value.isActive !== false,
  };
}

const createChatbotAdminService = ({ settingsRepository, categoryRepository, knowledgeRepository,
  chatbotService, adminSyntheticService = chatbotService,
  syntheticTestQuestion = null } = {}) => {
  if (!settingsRepository || !categoryRepository || !knowledgeRepository || !chatbotService || !adminSyntheticService) {
    throw new TypeError('Chatbot Admin dependencies are required.');
  }
  return Object.freeze({
    async getSettings(actorId) {
      let row = await settingsRepository.getPublicSettings();
      if (!row) {
        const settings = { ...DEFAULTS, enabled: false, suggestedQuestions: [], supportContact: {} };
        row = await settingsRepository.initializeSettings({ settings, actorId });
        if (!row) row = await settingsRepository.getPublicSettings();
      }
      return row;
    },
    async updateSettings(input, actorId) {
      const parsed = settingsInput(input);
      const row = await settingsRepository.updateSettings({ expectedVersion: parsed.expectedVersion, settings: parsed.settings, actorId });
      if (!row) fail(409, 'CHATBOT_STALE_VERSION', 'Settings changed. Reload before saving again.');
      return row;
    },
    async listCategories() { return categoryRepository.list(); },
    async createCategory(input, actorId) {
      if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some((key) => !['categoryKey', 'displayName'].includes(key))) fail(400, 'CHATBOT_INVALID_INPUT', 'Category fields are invalid.');
      const categoryKey = cleanText(input.categoryKey, 64);
      if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(categoryKey)) fail(400, 'CHATBOT_INVALID_INPUT', 'Category key format is invalid.');
      try { return await categoryRepository.create({ categoryKey, displayName: cleanText(input.displayName, 120), actorId }); }
      catch (error) { if (error?.code === '23505') fail(409, 'CHATBOT_DUPLICATE_CATEGORY', 'That category key already exists.'); throw error; }
    },
    async updateCategory(id, input, actorId) {
      if (!uuidPattern.test(id || '') || !input || typeof input !== 'object' || Array.isArray(input)
        || Object.keys(input).some((key) => !['expectedVersion', 'displayName', 'isActive'].includes(key))) fail(400, 'CHATBOT_INVALID_INPUT', 'Category update is invalid.');
      if (typeof input.isActive !== 'boolean') fail(400, 'CHATBOT_INVALID_INPUT', 'Active state must be true or false.');
      const row = await categoryRepository.update({ id, expectedVersion: expectedVersion(input.expectedVersion), displayName: cleanText(input.displayName, 120), isActive: input.isActive, actorId });
      if (!row) fail(409, 'CHATBOT_STALE_VERSION', 'Category changed. Reload before saving again.');
      return row;
    },
    async listKnowledge(query) {
      const search = query.search === undefined || (typeof query.search === 'string' && query.search.trim() === '')
        ? '' : cleanText(query.search, 160);
      const categoryId = query.categoryId === undefined || query.categoryId === '' ? null : query.categoryId;
      if (categoryId && !uuidPattern.test(categoryId)) fail(400, 'CHATBOT_INVALID_INPUT', 'Category filter is invalid.');
      const accessLevel = query.accessLevel || null;
      if (accessLevel && !accessLevels.has(accessLevel)) fail(400, 'CHATBOT_INVALID_INPUT', 'Access filter is invalid.');
      const publicationStatus = query.status || null;
      if (publicationStatus && !['draft', 'approved', 'published', 'active', 'inactive'].includes(publicationStatus)) fail(400, 'CHATBOT_INVALID_INPUT', 'Status filter is invalid.');
      const limit = query.limit === undefined ? 50 : Number(query.limit);
      const offset = query.offset === undefined ? 0 : Number(query.offset);
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100 || !Number.isSafeInteger(offset) || offset < 0 || offset > 10000) fail(400, 'CHATBOT_INVALID_INPUT', 'Pagination is invalid.');
      return knowledgeRepository.list({ search: search || '', categoryId, accessLevel, publicationStatus, limit, offset });
    },
    async createKnowledge(input, actorId) {
      const parsed = entryInput(input);
      const category = await categoryRepository.getById(parsed.categoryId);
      if (!category || category.is_active !== true) fail(400, 'CHATBOT_INVALID_INPUT', 'Choose an active category.');
      return knowledgeRepository.createDraft({ ...parsed, actorId });
    },
    async updateKnowledge(id, input, actorId) {
      if (!uuidPattern.test(id || '') || !input || typeof input !== 'object' || Array.isArray(input)) fail(400, 'CHATBOT_INVALID_INPUT', 'Knowledge update is invalid.');
      const version = expectedVersion(input.expectedVersion);
      const { expectedVersion: _discard, ...draftInput } = input;
      const parsed = entryInput(draftInput);
      const category = await categoryRepository.getById(parsed.categoryId);
      if (!category || category.is_active !== true) fail(400, 'CHATBOT_INVALID_INPUT', 'Choose an active category.');
      const row = await knowledgeRepository.updateDraft({ id: entryId(id), expectedVersion: version, input: { ...parsed, actorId } });
      if (!row) fail(409, 'CHATBOT_STALE_VERSION', 'Knowledge changed. Reload before saving again.');
      return row;
    },
    async approveKnowledge(id, input, actorId) {
      const row = await knowledgeRepository.approveDraft({ id: entryId(id), expectedVersion: expectedVersion(input?.expectedVersion), actorId });
      if (!row) fail(409, 'CHATBOT_STALE_VERSION', 'Knowledge changed. Reload before approving again.');
      return row;
    },
    async publishKnowledge(id, input, actorId) {
      const row = await knowledgeRepository.publishApprovedDraft({ id: entryId(id), expectedVersion: expectedVersion(input?.expectedVersion), actorId });
      if (!row) fail(409, 'CHATBOT_STALE_VERSION', 'Approve the current draft version before publishing.');
      return row;
    },
    async setKnowledgeActive(id, input, actorId) {
      if (typeof input?.isActive !== 'boolean') fail(400, 'CHATBOT_INVALID_INPUT', 'Active state must be true or false.');
      const row = await knowledgeRepository.setPublishedActive({ id: entryId(id), expectedVersion: expectedVersion(input.expectedVersion), isActive: input.isActive, actorId });
      if (!row) fail(409, 'CHATBOT_STALE_VERSION', 'Published knowledge changed. Reload before updating it.');
      return row;
    },
    async authorizeExternalAi(id, input, actorId) {
      const knowledgeId = entryId(id);
      if (!uuidPattern.test(actorId || '')) fail(401, 'CHATBOT_ADMIN_IDENTITY_REQUIRED', 'Verified Admin identity is required.');
      if (!input || typeof input !== 'object' || Array.isArray(input)
        || Object.keys(input).some((key) => !['expectedVersion', 'confirmedPublicNonConfidential'].includes(key))
        || input.confirmedPublicNonConfidential !== true) {
        fail(400, 'CHATBOT_INVALID_INPUT', 'Confirm that the published information is public and suitable for external AI processing.');
      }
      const version = expectedVersion(input.expectedVersion);
      const row = await knowledgeRepository.authorizeExternalAi({ id: knowledgeId, expectedVersion: version, actorId });
      if (row) return row;
      const current = await knowledgeRepository.getById(knowledgeId);
      if (!current) fail(404, 'CHATBOT_KNOWLEDGE_NOT_FOUND', 'The chatbot knowledge entry was not found.');
      if (current.row_version !== version) fail(409, 'CHATBOT_STALE_VERSION', 'Knowledge changed. Reload before authorizing it.');
      fail(409, 'CHATBOT_EXTERNAL_AI_NOT_ELIGIBLE', 'Only active, approved, published, non-expired PUBLIC knowledge in an active category can be authorized.');
    },
    async revokeExternalAi(id, input, actorId) {
      const knowledgeId = entryId(id);
      if (!uuidPattern.test(actorId || '')) fail(401, 'CHATBOT_ADMIN_IDENTITY_REQUIRED', 'Verified Admin identity is required.');
      if (!input || typeof input !== 'object' || Array.isArray(input)
        || Object.keys(input).some((key) => key !== 'expectedVersion')) {
        fail(400, 'CHATBOT_INVALID_INPUT', 'External AI authorization request is invalid.');
      }
      const version = expectedVersion(input.expectedVersion);
      const row = await knowledgeRepository.revokeExternalAi({ id: knowledgeId, expectedVersion: version, actorId });
      if (row) return row;
      const current = await knowledgeRepository.getById(knowledgeId);
      if (!current) fail(404, 'CHATBOT_KNOWLEDGE_NOT_FOUND', 'The chatbot knowledge entry was not found.');
      fail(409, 'CHATBOT_STALE_VERSION', 'Knowledge changed or its external AI authorization was already revoked. Reload it before trying again.');
    },
    async testQuestion(input, actorId) {
      if (!uuidPattern.test(actorId || '')) fail(401, 'CHATBOT_ADMIN_IDENTITY_REQUIRED', 'Verified Admin identity is required.');
      if (!input || typeof input !== 'object' || Array.isArray(input)) fail(400, 'CHATBOT_INVALID_INPUT', 'Test request is invalid.');
      if (input.testMode !== undefined) {
        if (Object.keys(input).some((key) => !['question', 'accessLevel', 'testMode'].includes(key))
          || !['knowledge_access', 'live_ai'].includes(input.testMode)
          || !['GUEST', 'AUTHENTICATED_CUSTOMER'].includes(input.accessLevel)) {
          fail(400, 'CHATBOT_INVALID_INPUT', 'Test request is invalid.');
        }
        const question = cleanText(input.question, 1_000);
        if (/[<>]/.test(question)) fail(400, 'CHATBOT_INVALID_INPUT', 'Test question must be plain text.');
        if (!chatbotService || typeof chatbotService.answerAdminTest !== 'function') {
          fail(503, 'CHATBOT_ADMIN_TEST_UNAVAILABLE', 'Admin chatbot testing is unavailable.');
        }
        return chatbotService.answerAdminTest({ question, accessLevel: input.accessLevel, testMode: input.testMode });
      }
      if (Object.keys(input).some((key) => !['question', 'history', 'accessLevel'].includes(key))
        || typeof syntheticTestQuestion !== 'string' || input.question !== syntheticTestQuestion
        || (input.history !== undefined && (!Array.isArray(input.history) || input.history.length !== 0))
        || (input.accessLevel !== undefined && !['GUEST', 'AUTHENTICATED_CUSTOMER'].includes(input.accessLevel))) {
        fail(400, 'CHATBOT_INVALID_INPUT', 'Only the approved synthetic chatbot test is available.');
      }
      // The legacy synthetic test stays isolated and always follows guest policy.
      if (!adminSyntheticService || typeof adminSyntheticService.answerAdminTest !== 'function') {
        fail(503, 'CHATBOT_ADMIN_TEST_UNAVAILABLE', 'Admin chatbot testing is unavailable.');
      }
      const result = await adminSyntheticService.answerAdminTest({ question: syntheticTestQuestion,
        accessLevel: 'GUEST', testMode: 'live_ai' });
      return { ...result, testMode: 'synthetic' };
    },
  });
};

module.exports = { createChatbotAdminService, entryInput, settingsInput };
