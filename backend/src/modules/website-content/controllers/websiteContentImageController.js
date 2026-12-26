const { hasContentKey } = require('../content/websiteContentContracts');
const { FIELD_PATHS } = require('../repositories/websiteContentImageReferenceRepository');

const serviceError = (statusCode, code, message) => Object.assign(new Error(message), { statusCode, code });
const SAFE_UPLOAD_ERRORS = Object.freeze({
  INVALID_WEBSITE_IMAGE_TARGET: [400, 'Select an approved website image field.'],
  INVALID_WEBSITE_CONTENT_VERSION: [400, 'A valid website content version is required.'],
  INVALID_IMAGE_UPLOAD_BODY: [415, 'Send one supported image as the request body.'],
  CONTENT_NOT_FOUND: [404, 'Content target not found.'],
  VERSION_CONFLICT: [409, 'Content changed since it was loaded.'],
  IMAGE_OPERATION_UNAVAILABLE: [409, 'The image operation is unavailable.'],
  IMAGE_STORAGE_NOT_CONFIGURED: [503, 'Image storage is not configured.'],
  IMAGE_STORAGE_UNAVAILABLE: [503, 'Image storage is unavailable.'],
  IMAGE_VALIDATION_UNAVAILABLE: [503, 'Image validation is unavailable.'],
  IMAGE_VALIDATION_BUSY: [503, 'Image validation is busy.'],
  INVALID_IMAGE: [400, 'The image is invalid.'],
  IMAGE_FILE_TOO_LARGE: [413, 'The image exceeds the allowed size.'],
  UNSUPPORTED_IMAGE_FORMAT: [415, 'Use a supported image format.'],
  IMAGE_MIME_TYPE_MISMATCH: [400, 'The declared image type does not match the image.'],
  IMAGE_DIMENSIONS_EXCEEDED: [413, 'The image dimensions exceed the allowed limit.'],
  ANIMATED_IMAGE_NOT_ALLOWED: [400, 'Animated images are not supported.'],
  IMAGE_PROVIDER_AUTH_FAILED: [502, 'Image storage rejected its server credentials.'],
  IMAGE_PROVIDER_RATE_LIMITED: [503, 'Image storage is temporarily rate limited.'],
  IMAGE_PROVIDER_TIMEOUT: [504, 'Image storage did not respond in time.'],
  IMAGE_UPLOAD_FAILED: [502, 'The image upload failed.'],
  IMAGE_UPLOAD_OUTCOME_UNKNOWN: [503, 'The upload result is being reconciled; do not retry this image.'],
});

const createWebsiteContentImageController = ({ contentService, imageLifecycleService } = {}) => {
  if (!contentService || !imageLifecycleService) throw new TypeError('Website content and image lifecycle services are required.');

  return {
    upload: async (req, res) => {
      try {
        const { contentKey } = req.params;
        const fieldPath = req.get('x-website-content-field');
        const versionHeader = req.get('x-website-content-version');
        const expectedContentVersion = typeof versionHeader === 'string' && /^[1-9]\d{0,8}$/.test(versionHeader)
          ? Number(versionHeader) : NaN;
        if (!hasContentKey(contentKey) || !FIELD_PATHS[contentKey]?.includes(fieldPath)) {
          throw serviceError(400, 'INVALID_WEBSITE_IMAGE_TARGET', 'Select an approved website image field.');
        }
        if (!Number.isSafeInteger(expectedContentVersion)) {
          throw serviceError(400, 'INVALID_WEBSITE_CONTENT_VERSION', 'A valid website content version is required.');
        }
        if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
          throw serviceError(415, 'INVALID_IMAGE_UPLOAD_BODY', 'Send one supported image as the request body.');
        }
        const target = await contentService.getAdminContent(contentKey);
        if (target.version !== expectedContentVersion) {
          throw serviceError(409, 'VERSION_CONFLICT', 'Content changed since it was loaded.');
        }

        const prepared = await imageLifecycleService.prepareUpload({
          module: 'M06', category: 'website-content', actorId: req.user?.id || null,
          targetRecordId: target.id, targetKey: contentKey, fieldPath, expectedContentVersion,
        });
        const asset = await imageLifecycleService.executePreparedUpload({
          operationId: prepared.operationId,
          buffer: req.body,
          declaredMimeType: req.get('content-type')?.split(';', 1)[0].trim().toLowerCase(),
        });
        return res.status(201).json({ success: true, message: 'Website image uploaded.', data: {
          secureUrl: asset.secureUrl,
          format: asset.format,
          bytes: asset.bytes,
          width: asset.width,
          height: asset.height,
        } });
      } catch (error) {
        const safeFailure = SAFE_UPLOAD_ERRORS[error?.code];
        if (safeFailure) {
          return res.status(safeFailure[0]).json({ success: false, message: safeFailure[1], code: error.code });
        }
        return res.status(500).json({ success: false, message: 'Unable to complete the image operation.', code: 'IMAGE_OPERATION_FAILED' });
      }
    },
  };
};

module.exports = { createWebsiteContentImageController };
