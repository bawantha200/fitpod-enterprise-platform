const websiteContentRepository = require('../repositories/websiteContentRepository');
const pool = require('../../../shared/db/db');
const { createWebsiteContentRepository } = websiteContentRepository;
const { FIELD_PATHS, createWebsiteContentImageReferenceRepository } = require('../repositories/websiteContentImageReferenceRepository');
const { createImageAssetRepository } = require('../../../shared/repositories/imageAssetRepository');
const { getDefaultContent, hasContentKey } = require('../content/websiteContentContracts');
const { validateContent, validateExpectedVersion } = require('../validators/websiteContentValidators');

const createServiceError = (statusCode, code, message, details) => Object.assign(new Error(message), { statusCode, code, details });

const getPathValue = (content, fieldPath) => {
  const segments = fieldPath.replace(/\[(\d+)\]/g, '.$1').split('.');
  return segments.reduce((value, segment) => value?.[segment], content);
};

const createWebsiteContentService = (contentRepository = websiteContentRepository, options = {}) => {
  const integrated = contentRepository === websiteContentRepository && options.imageReferences !== false;
  const db = options.db || (integrated ? pool : null);
  const assetRepository = options.assetRepository || (integrated ? createImageAssetRepository({ db }) : null);
  const referenceRepository = options.referenceRepository || (integrated ? createWebsiteContentImageReferenceRepository({ db }) : null);

  const inTransaction = async (callback) => {
    if (!db || !assetRepository || !referenceRepository) return callback(contentRepository, null);
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const result = await callback(createWebsiteContentRepository(client), client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch (_rollbackError) {}
      throw error;
    } finally { client.release(); }
  };

  const getManagedAssetByPath = async (contentKey, content, executor) => {
    const assetByPath = {};
    for (const fieldPath of FIELD_PATHS[contentKey] || []) {
      const value = getPathValue(content, fieldPath);
      if (typeof value !== 'string') continue;
      const asset = await assetRepository.findManagedWebsiteImageByUrl(value, executor || db);
      if (asset) assetByPath[fieldPath] = asset.id;
      else {
        let parsed;
        try { parsed = new URL(value); } catch (_error) { continue; }
        if (parsed.hostname.toLowerCase() === 'res.cloudinary.com') {
          const message = 'Cloudinary images must be uploaded through the approved Admin image endpoint.';
          throw createServiceError(400, 'UNREGISTERED_MANAGED_IMAGE', message, [
            { field: fieldPath.replace(/\[(\d+)\]/g, '.$1'), message },
          ]);
        }
      }
    }
    return assetByPath;
  };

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
        const saved = await inTransaction(async (repo, executor) => {
          const row = await repo.saveDraft(contentKey, content, expectedVersion);
          if (row && executor && Object.hasOwn(FIELD_PATHS, contentKey)) {
            const assetByPath = await getManagedAssetByPath(contentKey, content, executor);
            await referenceRepository.replaceReferences({ websiteContentId: row.id, contentKey, assetByPath,
              referenceType: 'draft', contentVersion: row.version }, executor);
          }
          return row;
        });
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
        const published = await inTransaction(async (repo, executor) => {
          const row = await repo.publishDraft(contentKey, expectedVersion);
          if (row && executor && Object.hasOwn(FIELD_PATHS, contentKey)) {
            const assetByPath = await getManagedAssetByPath(contentKey, row.published_content, executor);
            await referenceRepository.replaceReferences({ websiteContentId: row.id, contentKey, assetByPath,
              referenceType: 'published', contentVersion: row.published_version }, executor);
          }
          return row;
        });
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
