const { randomUUID } = require('node:crypto');
const { getCloudinaryClient } = require('../config/cloudinary');
const { validateImage: defaultValidateImage } = require('../shared/validation/imageValidation');
const { prepareImageForStorage: defaultPrepareImage } = require('../shared/validation/imageValidation');

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 15_000;
const MAX_TIMEOUT_MS = 60_000;
const reconciliationByError = new WeakMap();

const MEDIA_CATEGORIES = Object.freeze({
  M01: Object.freeze({
    'profile-pictures': 'fitpod-enterprise/development/m01/profile-pictures',
  }),
  M02: Object.freeze({
    'gym-pods': 'fitpod-enterprise/development/m02/gym-pods',
  }),
  M04: Object.freeze({
    'menu-items': 'fitpod-enterprise/development/m04/menu-items',
    products: 'fitpod-enterprise/development/m04/products',
  }),
  M06: Object.freeze({
    'website-content': 'fitpod-enterprise/development/m06/website-content',
    banners: 'fitpod-enterprise/development/m06/banners',
    branding: 'fitpod-enterprise/development/m06/branding',
  }),
});

const ERROR_MESSAGES = Object.freeze({
  IMAGE_STORAGE_NOT_CONFIGURED: 'Image storage is not configured.',
  IMAGE_STORAGE_UNAVAILABLE: 'Image storage is temporarily unavailable.',
  IMAGE_VALIDATION_UNAVAILABLE: 'Image validation is temporarily unavailable.',
  INVALID_IMAGE: 'The supplied image is invalid or unsupported.',
  IMAGE_FILE_TOO_LARGE: 'The image exceeds the maximum allowed file size.',
  UNSUPPORTED_IMAGE_FORMAT: 'Only JPEG, PNG, and WebP images are supported.',
  IMAGE_MIME_TYPE_MISMATCH: 'The declared image MIME type does not match the image data.',
  IMAGE_DIMENSIONS_EXCEEDED: 'The image dimensions exceed the allowed limits.',
  ANIMATED_IMAGE_NOT_ALLOWED: 'Animated and multi-frame images are not supported.',
  IMAGE_VALIDATION_BUSY: 'Image validation is temporarily busy. Try again shortly.',
  INVALID_MEDIA_CATEGORY: 'The requested image media category is not supported.',
  INVALID_ASSET_IDENTIFIER: 'The supplied image asset identifier is invalid.',
  IMAGE_ASSET_NOT_FOUND: 'The requested image asset was not found.',
  IMAGE_PROVIDER_AUTH_FAILED: 'Image storage authentication failed.',
  IMAGE_PROVIDER_RATE_LIMITED: 'Image storage is temporarily rate limited.',
  IMAGE_PROVIDER_TIMEOUT: 'Image storage did not respond before the request timed out.',
  IMAGE_UPLOAD_FAILED: 'The image could not be uploaded.',
  IMAGE_UPLOAD_OUTCOME_UNKNOWN: 'The upload outcome is unknown and requires reconciliation.',
  IMAGE_DELETE_FAILED: 'The image could not be deleted.',
  IMAGE_DELETE_OUTCOME_UNKNOWN: 'The deletion outcome is unknown and requires reconciliation.',
});

const ERROR_STATUSES = Object.freeze({
  IMAGE_STORAGE_NOT_CONFIGURED: 503,
  IMAGE_STORAGE_UNAVAILABLE: 503,
  IMAGE_VALIDATION_UNAVAILABLE: 503,
  INVALID_IMAGE: 400,
  IMAGE_FILE_TOO_LARGE: 413,
  UNSUPPORTED_IMAGE_FORMAT: 415,
  IMAGE_MIME_TYPE_MISMATCH: 400,
  IMAGE_DIMENSIONS_EXCEEDED: 413,
  ANIMATED_IMAGE_NOT_ALLOWED: 400,
  IMAGE_VALIDATION_BUSY: 503,
  INVALID_MEDIA_CATEGORY: 400,
  INVALID_ASSET_IDENTIFIER: 400,
  IMAGE_ASSET_NOT_FOUND: 404,
  IMAGE_PROVIDER_AUTH_FAILED: 503,
  IMAGE_PROVIDER_RATE_LIMITED: 503,
  IMAGE_PROVIDER_TIMEOUT: 503,
  IMAGE_UPLOAD_FAILED: 502,
  IMAGE_UPLOAD_OUTCOME_UNKNOWN: 503,
  IMAGE_DELETE_FAILED: 502,
  IMAGE_DELETE_OUTCOME_UNKNOWN: 503,
});

const createImageStorageError = (code, reconciliation) => {
  const error = new Error(ERROR_MESSAGES[code] || ERROR_MESSAGES.IMAGE_STORAGE_UNAVAILABLE);
  error.name = 'ImageStorageError';
  error.code = code;
  error.statusCode = ERROR_STATUSES[code] || 503;
  if (reconciliation) reconciliationByError.set(error, Object.freeze({ ...reconciliation }));
  return error;
};

const normalizeValidationError = (error) => {
  const code = error?.code;
  if ((error?.name === 'ImageValidationError' || error?.name === 'ImageStorageError')
    && ERROR_MESSAGES[code]
    && error.message === ERROR_MESSAGES[code]
    && error.statusCode === ERROR_STATUSES[code]) {
    return createImageStorageError(code);
  }
  return createImageStorageError('INVALID_IMAGE');
};

const isKnownServiceError = (error) => Boolean(
  error?.name === 'ImageStorageError'
    && ERROR_MESSAGES[error.code]
    && error.message === ERROR_MESSAGES[error.code]
    && error.statusCode === ERROR_STATUSES[error.code]
);

const isTimeoutError = (error) => {
  const code = typeof error?.code === 'string' ? error.code.toUpperCase() : '';
  const status = Number(error?.http_code || error?.statusCode);
  return ['ETIMEDOUT', 'ESOCKETTIMEDOUT', 'ECONNABORTED', 'TIMEOUT'].includes(code)
    || status === 408 || status === 499 || status === 504;
};

const isUncertainNetworkError = (error) => {
  const code = typeof error?.code === 'string' ? error.code.toUpperCase() : '';
  return ['ECONNRESET', 'EPIPE', 'EHOSTUNREACH', 'ENETUNREACH'].includes(code);
};

const normalizeProviderError = (error, operation, reconciliation) => {
  const status = Number(error?.http_code || error?.statusCode);
  if (status === 401 || status === 403) {
    return createImageStorageError('IMAGE_PROVIDER_AUTH_FAILED');
  }

  if (status === 420 || status === 429) {
    return createImageStorageError('IMAGE_PROVIDER_RATE_LIMITED');
  }
  if (isTimeoutError(error)) {
    if (operation === 'upload') return createImageStorageError('IMAGE_UPLOAD_OUTCOME_UNKNOWN', reconciliation);
    if (operation === 'delete') return createImageStorageError('IMAGE_DELETE_OUTCOME_UNKNOWN', reconciliation);
    return createImageStorageError('IMAGE_PROVIDER_TIMEOUT');
  }
  if (isUncertainNetworkError(error)) {
    if (operation === 'upload') return createImageStorageError('IMAGE_UPLOAD_OUTCOME_UNKNOWN', reconciliation);
    if (operation === 'delete') return createImageStorageError('IMAGE_DELETE_OUTCOME_UNKNOWN', reconciliation);
  }
  if (operation === 'upload') {
    return createImageStorageError('IMAGE_UPLOAD_OUTCOME_UNKNOWN', reconciliation);
  }
  if (operation === 'delete') {
    return createImageStorageError('IMAGE_DELETE_OUTCOME_UNKNOWN', reconciliation);
  }
  if (status === 404) {
    return createImageStorageError('IMAGE_ASSET_NOT_FOUND');
  }
  return createImageStorageError('IMAGE_STORAGE_UNAVAILABLE');
};

const acquireClient = (getClient) => {
  try {
    const client = getClient();
    if (!client) throw new Error('Provider client unavailable.');
    return client;
  } catch (error) {
    if (isKnownServiceError(error)) throw error;
    if (error?.code === 'IMAGE_STORAGE_NOT_CONFIGURED') {
      throw createImageStorageError('IMAGE_STORAGE_NOT_CONFIGURED');
    }
    throw createImageStorageError('IMAGE_STORAGE_UNAVAILABLE');
  }
};

const validateIdentifier = (value, field) => {
  if (typeof value !== 'string' || value.length === 0 || value.length > 255
    || value.trim() !== value || /[\u0000-\u001f\u007f]/.test(value)
    || /[?&#%<>\\]/.test(value) || value.includes('://')) {
    throw createImageStorageError('INVALID_ASSET_IDENTIFIER');
  }
  if (field === 'assetId' && value.includes('/')) {
    throw createImageStorageError('INVALID_ASSET_IDENTIFIER');
  }
};

const positiveSafeInteger = (value) => Number.isSafeInteger(value) && value > 0;

const runProviderOperation = (invoke, operation, timeoutMs, reconciliation) => new Promise((resolve, reject) => {
  let settled = false;
  const finish = (error, value) => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    if (error) reject(error);
    else resolve(value);
  };
  const timer = setTimeout(() => {
    finish(normalizeProviderError({ code: 'ETIMEDOUT' }, operation, reconciliation));
  }, timeoutMs);
  try {
    Promise.resolve(invoke()).then(
      (value) => finish(null, value),
      (error) => finish(normalizeProviderError(error, operation, reconciliation))
    );
  } catch (error) {
    finish(normalizeProviderError(error, operation, reconciliation));
  }
});

const normalizeProviderMetadata = (response, expectedPublicId, expectedCloudName) => {
  if (!response || typeof response !== 'object'
    || response.public_id !== expectedPublicId
    || typeof response.asset_id !== 'string' || response.asset_id.length === 0
    || response.resource_type !== 'image' || response.type !== 'upload'
    || typeof response.format !== 'string' || !['jpg', 'jpeg', 'png', 'webp'].includes(response.format)
    || !positiveSafeInteger(response.bytes)
    || !positiveSafeInteger(response.width)
    || !positiveSafeInteger(response.height)
    || !positiveSafeInteger(response.version)) {
    return null;
  }

  let secureUrl;
  try {
    secureUrl = new URL(response.secure_url);
  } catch (_error) {
    return null;
  }
  const expectedPath = `/${expectedCloudName}/image/upload/v${response.version}/${expectedPublicId}.${response.format}`;
  if (secureUrl.protocol !== 'https:' || secureUrl.hostname !== 'res.cloudinary.com'
    || secureUrl.port || secureUrl.username || secureUrl.password || secureUrl.search || secureUrl.hash
    || secureUrl.pathname !== expectedPath) return null;

  return {
    provider: 'cloudinary',
    publicId: response.public_id,
    assetId: response.asset_id,
    secureUrl: secureUrl.toString(),
    resourceType: 'image',
    deliveryType: 'upload',
    format: response.format === 'jpg' ? 'jpeg' : response.format,
    bytes: response.bytes,
    width: response.width,
    height: response.height,
    version: response.version,
  };
};

const createImageStorageService = ({
  getClient = getCloudinaryClient,
  getCloudName = require('../config/cloudinary').getCloudinaryAccountIdentity,
  generatePublicId = () => randomUUID(),
  validateImage = defaultValidateImage,
  prepareImage = defaultPrepareImage,
  timeoutMs = DEFAULT_TIMEOUT_MS,
} = {}) => {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > MAX_TIMEOUT_MS) {
    throw new RangeError(`timeoutMs must be an integer between 1 and ${MAX_TIMEOUT_MS}.`);
  }

  const getValidatedClient = () => acquireClient(getClient);

  const uploadImageInternal = async ({
    buffer,
    filename,
    declaredMimeType,
    module,
    category,
    requestId,
    folder,
    asset_folder: requestedAssetFolder,
    publicId,
    public_id: requestedPublicId,
  } = {}, prepared = false) => {
    if (typeof module !== 'string' || typeof category !== 'string'
      || !Object.hasOwn(MEDIA_CATEGORIES, module)
      || !Object.hasOwn(MEDIA_CATEGORIES[module], category)
      || folder !== undefined || requestedAssetFolder !== undefined) {
      throw createImageStorageError('INVALID_MEDIA_CATEGORY');
    }
    const assetFolder = MEDIA_CATEGORIES[module][category];
    if (!prepared && (publicId !== undefined || requestedPublicId !== undefined)) {
      throw createImageStorageError('INVALID_ASSET_IDENTIFIER');
    }
    if (prepared && (typeof publicId !== 'string' || requestedPublicId !== undefined)) {
      throw createImageStorageError('INVALID_ASSET_IDENTIFIER');
    }
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
      throw createImageStorageError('INVALID_IMAGE');
    }
    if (buffer.length > MAX_IMAGE_BYTES) {
      throw createImageStorageError('IMAGE_FILE_TOO_LARGE');
    }
    if (filename !== undefined && typeof filename !== 'string') {
      throw createImageStorageError('INVALID_IMAGE');
    }
    if (declaredMimeType !== undefined && typeof declaredMimeType !== 'string') {
      throw createImageStorageError('INVALID_IMAGE');
    }
    if (typeof validateImage !== 'function') {
      throw createImageStorageError('IMAGE_VALIDATION_UNAVAILABLE');
    }

    const stableBuffer = Buffer.from(buffer);
    let validation;
    try {
      if (typeof validateImage !== 'function') throw createImageStorageError('IMAGE_VALIDATION_UNAVAILABLE');
      validation = validateImage === defaultValidateImage && typeof prepareImage === 'function'
        ? await prepareImage({ buffer: stableBuffer, filename, declaredMimeType })
        : await validateImage({ buffer: stableBuffer, filename, declaredMimeType });
    } catch (error) {
      throw normalizeValidationError(error);
    }
    if (validation !== true && validation?.valid !== true) {
      throw createImageStorageError('INVALID_IMAGE');
    }
    const uploadBuffer = Buffer.isBuffer(validation?.canonicalBuffer) ? validation.canonicalBuffer : stableBuffer;

    let generatedPublicId;
    try {
      generatedPublicId = prepared ? publicId : generatePublicId();
    } catch (_error) {
      throw createImageStorageError('IMAGE_STORAGE_UNAVAILABLE');
    }
    try {
      validateIdentifier(generatedPublicId, 'publicId');
    } catch (_error) {
      throw createImageStorageError('IMAGE_STORAGE_UNAVAILABLE');
    }

    const safeRequestId = typeof requestId === 'string'
      && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)
      ? requestId : undefined;
    const reconciliation = {
      provider: 'cloudinary',
      operation: 'upload',
      operationId: requestId && /^[0-9a-f-]{36}$/i.test(requestId) ? requestId : randomUUID(),
      publicId: generatedPublicId,
      resourceType: 'image',
      deliveryType: 'upload',
      module,
      category,
      ...(safeRequestId ? { requestId: safeRequestId } : {}),
    };
    const client = getValidatedClient();
    if (typeof client.uploader?.upload_stream !== 'function') {
      throw createImageStorageError('IMAGE_STORAGE_UNAVAILABLE');
    }

    return new Promise((resolve, reject) => {
      let settled = false;
      let stream;
      const finish = (error, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (error) reject(error);
        else resolve(value);
      };
      const timer = setTimeout(() => {
        finish(createImageStorageError('IMAGE_UPLOAD_OUTCOME_UNKNOWN', reconciliation));
        try {
          stream?.destroy?.();
        } catch (_error) {
          // The caller deadline is already settled; local stream cleanup is best effort.
        }
      }, timeoutMs);

      const options = {
        asset_folder: assetFolder,
        public_id: generatedPublicId,
        resource_type: 'image',
        type: 'upload',
        overwrite: false,
        timeout: timeoutMs,
      };

      try {
        stream = client.uploader.upload_stream(options, (providerError, response) => {
          if (settled) return;
          if (providerError) {
            finish(normalizeProviderError(providerError, 'upload', reconciliation));
            return;
          }
          if (typeof response?.asset_id === 'string') {
            try {
              validateIdentifier(response.asset_id, 'assetId');
              reconciliation.assetId = response.asset_id;
            } catch (_error) {
              // Ignore invalid provider identifiers; never retain raw provider data.
            }
          }
          let cloudName;
          try { cloudName = getCloudName(); } catch (_error) {
            finish(createImageStorageError('IMAGE_UPLOAD_OUTCOME_UNKNOWN', reconciliation));
            return;
          }
          const metadata = normalizeProviderMetadata(response, generatedPublicId, cloudName);
          if (!metadata) {
            finish(createImageStorageError('IMAGE_UPLOAD_OUTCOME_UNKNOWN', reconciliation));
            return;
          }
          if (validation && typeof validation === 'object' && validation.valid === true) {
            const normalizedFormat = (format) => format === 'jpeg' || format === 'jpg' ? 'jpeg' : format;
            if ((validation.format && normalizedFormat(validation.format) !== normalizedFormat(metadata.format))
              || (validation.bytes !== undefined && validation.bytes !== metadata.bytes)
              || (validation.width !== undefined && validation.width !== metadata.width)
              || (validation.height !== undefined && validation.height !== metadata.height)
              || (validation.frames !== undefined && validation.frames !== 1)) {
              finish(createImageStorageError('IMAGE_UPLOAD_OUTCOME_UNKNOWN', reconciliation));
              return;
            }
          }
          finish(null, metadata);
        });
      } catch (error) {
        finish(normalizeProviderError(error, 'upload', reconciliation));
        return;
      }

      if (settled) return;
      if (!stream || typeof stream.end !== 'function' || typeof stream.once !== 'function') {
        finish(createImageStorageError('IMAGE_UPLOAD_OUTCOME_UNKNOWN', reconciliation));
        return;
      }
      stream.once('error', () => {
        finish(createImageStorageError('IMAGE_UPLOAD_OUTCOME_UNKNOWN', reconciliation));
      });
      try {
        stream.end(uploadBuffer);
      } catch (_error) {
        finish(createImageStorageError('IMAGE_UPLOAD_OUTCOME_UNKNOWN', reconciliation));
      }
    });
  };

  const uploadImage = (args) => uploadImageInternal(args, false);
  const uploadPreparedImage = (args) => uploadImageInternal(args, true);

  const getImageMetadata = async ({
    publicId,
    resourceType = 'image',
    deliveryType = 'upload',
  } = {}) => {
    validateIdentifier(publicId, 'publicId');
    if (resourceType !== 'image' || deliveryType !== 'upload') {
      throw createImageStorageError('INVALID_ASSET_IDENTIFIER');
    }
    const client = getValidatedClient();
    if (typeof client.api?.resource !== 'function') {
      throw createImageStorageError('IMAGE_STORAGE_UNAVAILABLE');
    }
    const response = await runProviderOperation(() => client.api.resource(publicId, {
        resource_type: 'image', type: 'upload', timeout: timeoutMs,
      }), 'metadata', timeoutMs);
    let cloudName;
    try { cloudName = getCloudName(); } catch (_error) { throw createImageStorageError('IMAGE_STORAGE_NOT_CONFIGURED'); }
    const metadata = normalizeProviderMetadata(response, publicId, cloudName);
    if (!metadata) throw createImageStorageError('IMAGE_STORAGE_UNAVAILABLE');
    return metadata;
  };

  const deleteImage = async ({
    publicId,
    assetId,
    resourceType = 'image',
    deliveryType = 'upload',
    requestId,
  } = {}) => {
    validateIdentifier(publicId, 'publicId');
    validateIdentifier(assetId, 'assetId');
    if (resourceType !== 'image' || deliveryType !== 'upload') {
      throw createImageStorageError('INVALID_ASSET_IDENTIFIER');
    }

    const client = getValidatedClient();
    if (typeof client.api?.resource_by_asset_id !== 'function'
      || typeof client.api?.delete_resources_by_asset_ids !== 'function') {
      throw createImageStorageError('IMAGE_STORAGE_UNAVAILABLE');
    }
    const safeRequestId = typeof requestId === 'string'
      && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)
      ? requestId : undefined;
    const reconciliation = {
      provider: 'cloudinary',
      operation: 'delete',
      operationId: randomUUID(),
      publicId,
      assetId,
      resourceType: 'image',
      deliveryType: 'upload',
      ...(safeRequestId ? { requestId: safeRequestId } : {}),
    };

    let current;
    try {
      current = await runProviderOperation(
        () => client.api.resource_by_asset_id(assetId, { timeout: timeoutMs }),
        'metadata', timeoutMs
      );
    } catch (error) {
      if (error.code === 'IMAGE_ASSET_NOT_FOUND') return { deleted: false, alreadyAbsent: true };
      throw error;
    }
    if (!current || current.asset_id !== assetId || current.public_id !== publicId
      || current.resource_type !== 'image' || current.type !== 'upload') {
      throw createImageStorageError('INVALID_ASSET_IDENTIFIER');
    }

    const response = await runProviderOperation(
      () => client.api.delete_resources_by_asset_ids([assetId], { timeout: timeoutMs }),
      'delete', timeoutMs, reconciliation
    );
    const statuses = response?.deleted && typeof response.deleted === 'object'
      ? Object.values(response.deleted) : [];
    if (statuses.length !== 1) {
      throw createImageStorageError('IMAGE_DELETE_OUTCOME_UNKNOWN', reconciliation);
    }
    if (statuses[0] === 'deleted') return { deleted: true, alreadyAbsent: false };
    if (statuses[0] === 'not_found') return { deleted: false, alreadyAbsent: true };
    throw createImageStorageError('IMAGE_DELETE_OUTCOME_UNKNOWN', reconciliation);
  };

  return { uploadImage, uploadPreparedImage, getImageMetadata, deleteImage };
};

module.exports = {
  MAX_IMAGE_BYTES,
  getImageStorageReconciliation: (error) => {
    const details = error && reconciliationByError.get(error);
    if (error?.name !== 'ImageStorageError' || !details
      || !['IMAGE_UPLOAD_OUTCOME_UNKNOWN', 'IMAGE_DELETE_OUTCOME_UNKNOWN'].includes(error.code)) return null;
    return Object.freeze({ ...details });
  },
  createImageStorageService,
};
