const { randomUUID } = require('node:crypto');
const { createImageStorageService } = require('./imageStorageService');
const { getCloudinaryAccountIdentity } = require('../config/cloudinary');

const createImageAssetLifecycleService = ({ db, assetRepository, operationRepository, referenceRepository,
  storage = createImageStorageService(), getAccount = getCloudinaryAccountIdentity,
  generateOperationId = randomUUID, generatePublicId = randomUUID, enableDestructiveDeletion = false } = {}) => {
  if (!db || typeof db.connect !== 'function' || !assetRepository || !operationRepository) {
    throw new TypeError('Database and image repositories are required.');
  }
  const transaction = async (fn) => {
    const client = await db.connect();
    try { await client.query('BEGIN'); const value = await fn(client); await client.query('COMMIT'); return value; }
    catch (error) { try { await client.query('ROLLBACK'); } catch (_rollbackError) {} throw error; }
    finally { client.release(); }
  };

  const prepareUpload = async ({ module, category, actorId, targetRecordId, targetKey, fieldPath, expectedContentVersion } = {}) => {
    const operation = { id: generateOperationId(), publicId: generatePublicId(), providerAccount: getAccount(),
      type: 'upload', module, category, actorId, targetRecordId, targetKey, fieldPath, expectedContentVersion };
    await transaction((client) => operationRepository.prepare(operation, client));
    return Object.freeze({ operationId: operation.id });
  };

  const executePreparedUpload = async ({ operationId, buffer, filename, declaredMimeType } = {}) => {
    const claimId = generateOperationId();
    const operation = await transaction(async (client) => {
      const claimed = await operationRepository.claim(operationId, claimId, client);
      if (!claimed || claimed.operation_type !== 'upload') return null;
      await operationRepository.setStatus(operationId, 'submitting', null, client);
      return claimed;
    });
    if (!operation) throw Object.assign(new Error('The image operation is unavailable.'), { code: 'IMAGE_OPERATION_UNAVAILABLE', statusCode: 409 });
    let providerSucceeded = false;
    try {
      const result = await storage.uploadPreparedImage({ buffer, filename, declaredMimeType,
        module: operation.owner_module, category: operation.media_category,
        publicId: operation.provider_public_id, requestId: operation.id });
      providerSucceeded = true;
      await transaction(async (client) => {
        await assetRepository.create({ providerAccount: operation.provider_account,
          providerEnvironment: operation.provider_environment, publicId: result.publicId, assetId: result.assetId,
          secureUrl: result.secureUrl, module: operation.owner_module, category: operation.media_category,
          resourceType: result.resourceType, deliveryType: result.deliveryType, format: result.format,
          bytes: result.bytes, width: result.width, height: result.height, version: result.version }, client);
        await operationRepository.setStatus(operation.id, 'completed', null, client);
      });
      return result;
    } catch (error) {
      const uncertain = providerSucceeded || error?.code === 'IMAGE_UPLOAD_OUTCOME_UNKNOWN';
      try { await transaction(async (client) => {
        await operationRepository.setStatus(operation.id, uncertain ? 'outcome_unknown' : 'provider_rejected',
          typeof error?.code === 'string' ? error.code : 'IMAGE_UPLOAD_FAILED', client);
      }); } catch (_writeError) { /* Preserve original failure; submitting state remains recoverable. */ }
      throw error;
    }
  };

  const markUnattachedAssetForDeletion = async ({ assetId } = {}) => {
    if (!enableDestructiveDeletion) return null;
    const prepared = await transaction(async (client) => {
      const asset = await assetRepository.findById(assetId, client, { forUpdate: true });
      if (!asset || asset.lifecycle_status !== 'unattached') return null;
      if (asset.owner_module !== 'M06' || !referenceRepository) return null;
      if (await referenceRepository.hasReferences(assetId, client)) return null;
      await assetRepository.updateStatus(assetId, 'deletion_pending', client);
      const operation = { id: generateOperationId(), providerAccount: asset.provider_account, type: 'delete',
        publicId: asset.provider_public_id, assetId, module: asset.owner_module, category: asset.media_category };
      return operationRepository.prepare(operation, client);
    });
    return prepared;
  };

  const executePreparedDeletion = async ({ operationId } = {}) => {
    const claimId = generateOperationId();
    const operation = await transaction(async (client) => {
      const candidate = await operationRepository.get(operationId, client);
      if (!candidate || candidate.operation_type !== 'delete' || candidate.operation_status !== 'prepared') return null;
      if (!candidate.asset_id) return null;
      const asset = await assetRepository.findById(candidate.asset_id, client, { forUpdate: true });
      if (!asset || asset.lifecycle_status !== 'deletion_pending'
        || (candidate.owner_module === 'M06' && referenceRepository && await referenceRepository.hasReferences(asset.id, client))) return null;
      const claimed = await operationRepository.claim(operationId, claimId, client);
      if (!claimed) return null;
      await operationRepository.setStatus(operationId, 'submitting', null, client);
      return { operation: claimed, asset };
    });
    if (!operation) throw Object.assign(new Error('The image deletion operation is unavailable.'), { code: 'IMAGE_OPERATION_UNAVAILABLE', statusCode: 409 });
    let providerReturned = false;
    try {
      const result = await storage.deleteImage({ publicId: operation.asset.provider_public_id,
        assetId: operation.asset.provider_asset_id, resourceType: operation.asset.resource_type,
        deliveryType: operation.asset.delivery_type, requestId: operation.operation.id });
      providerReturned = true;
      await transaction(async (client) => {
        await assetRepository.updateStatus(operation.asset.id, result.alreadyAbsent || result.deleted ? 'deleted' : 'reconciliation_required', client);
        await operationRepository.setStatus(operation.operation.id,
          result.deleted || result.alreadyAbsent ? 'completed' : 'outcome_unknown', null, client);
      });
      return result;
    } catch (error) {
      const uncertain = providerReturned || error?.code === 'IMAGE_DELETE_OUTCOME_UNKNOWN';
      await transaction(async (client) => {
        await assetRepository.updateStatus(operation.asset.id, uncertain ? 'reconciliation_required' : 'active', client);
        await operationRepository.setStatus(operation.operation.id, uncertain ? 'outcome_unknown' : 'provider_rejected',
          typeof error?.code === 'string' ? error.code : 'IMAGE_DELETE_FAILED', client);
      });
      throw error;
    }
  };

  return { prepareUpload, executePreparedUpload, markUnattachedAssetForDeletion, executePreparedDeletion };
};

module.exports = { createImageAssetLifecycleService };
