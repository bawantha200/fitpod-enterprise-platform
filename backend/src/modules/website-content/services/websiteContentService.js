const repository = require('../repositories/websiteContentRepository');
const { getDefaultContent, hasContentKey } = require('../content/websiteContentContracts');
const { validateContent, validateExpectedVersion } = require('../validators/websiteContentValidators');

const createServiceError = (statusCode, code, message, details) => Object.assign(new Error(message), { statusCode, code, details });

const createWebsiteContentService = (contentRepository = repository) => {
  const requireKey = (contentKey) => {
    if (!hasContentKey(contentKey)) throw createServiceError(400, 'INVALID_CONTENT_KEY', 'Unsupported content target.');
  };

  const getCurrentVersion = async (contentKey) => {
    const current = await contentRepository.getAdminContent(contentKey);
    if (!current) throw createServiceError(404, 'CONTENT_NOT_FOUND', 'Content target not found.');
    return current.version;
  };

  const rethrowDatabaseFailure = (error) => {
    if (error.statusCode) throw error;
    throw createServiceError(500, 'WEBSITE_CONTENT_ERROR', 'Unable to process website content.');
  };

  return {
    async listAdminContent() {
      try { return await contentRepository.listAdminContent(); }
      catch (error) { return rethrowDatabaseFailure(error); }
    },

    async getAdminContent(contentKey) {
      requireKey(contentKey);
      try {
        const content = await contentRepository.getAdminContent(contentKey);
        if (!content) throw createServiceError(404, 'CONTENT_NOT_FOUND', 'Content target not found.');
        return content;
      } catch (error) { return rethrowDatabaseFailure(error); }
    },

    async saveDraft(contentKey, content, expectedVersion) {
      requireKey(contentKey);
      const versionErrors = validateExpectedVersion(expectedVersion);
      if (versionErrors.length) throw createServiceError(400, 'VALIDATION_FAILED', 'Invalid expected version.', versionErrors);
      const errors = validateContent(contentKey, content);
      if (errors.length) throw createServiceError(400, 'VALIDATION_FAILED', 'Content validation failed.', errors);
      try {
        const saved = await contentRepository.saveDraft(contentKey, content, expectedVersion);
        if (saved) return saved;
        const currentVersion = await getCurrentVersion(contentKey);
        throw createServiceError(409, 'VERSION_CONFLICT', 'Content changed since it was loaded.', { currentVersion });
      } catch (error) { return rethrowDatabaseFailure(error); }
    },

    async publishDraft(contentKey, expectedVersion) {
      requireKey(contentKey);
      const versionErrors = validateExpectedVersion(expectedVersion);
      if (versionErrors.length) throw createServiceError(400, 'VALIDATION_FAILED', 'Invalid expected version.', versionErrors);
      try {
        const current = await contentRepository.getAdminContent(contentKey);
        if (!current) throw createServiceError(404, 'CONTENT_NOT_FOUND', 'Content target not found.');
        const errors = validateContent(contentKey, current.draft_content);
        if (errors.length) throw createServiceError(400, 'VALIDATION_FAILED', 'The saved draft is invalid and cannot be published.', errors);
        const published = await contentRepository.publishDraft(contentKey, expectedVersion);
        if (published) return published;
        const currentVersion = await getCurrentVersion(contentKey);
        throw createServiceError(409, 'VERSION_CONFLICT', 'Content changed since it was loaded.', { currentVersion });
      } catch (error) { return rethrowDatabaseFailure(error); }
    },

    async listPublishedContent() {
      try { return await contentRepository.listPublishedContent(); }
      catch (error) { return rethrowDatabaseFailure(error); }
    },

    async getPublishedContent(contentKey) {
      if (!hasContentKey(contentKey)) {
        throw createServiceError(404, 'PUBLISHED_CONTENT_NOT_FOUND', 'Published content not found.');
      }
      try {
        const content = await contentRepository.getPublishedContent(contentKey);
        if (!content) throw createServiceError(404, 'PUBLISHED_CONTENT_NOT_FOUND', 'Published content not found.');
        return content;
      } catch (error) { return rethrowDatabaseFailure(error); }
    },

    async initializeDefaults() {
      const targets = Object.keys(require('../content/websiteContentDefaults.json')).map((contentKey) => {
        const content = getDefaultContent(contentKey);
        const errors = validateContent(contentKey, content);
        if (errors.length) throw createServiceError(500, 'INVALID_SOURCE_DEFAULTS', `Source defaults for ${contentKey} failed validation.`, errors);
        return { contentKey, content };
      });
      try { return await contentRepository.initializeContentTargets(targets); }
      catch (error) { return rethrowDatabaseFailure(error); }
    },
  };
};

module.exports = { ...createWebsiteContentService(), createWebsiteContentService };
