const { requireAdminPermission } = require('../../staff/middleware/requireAdminAuth');
const express = require('express');
const rateLimit = require('express-rate-limit');
const controller = require('../controllers/websiteContentController');
const {
  validateContentKeyParam,
  validateDraftBody,
  validatePublishBody,
} = require('../validators/websiteContentValidators');
const { FIELD_PATHS } = require('../repositories/websiteContentImageReferenceRepository');

const MAX_CONCURRENT_M06_UPLOADS = 2;
const MAX_IMAGE_REQUEST_RECEIVE_MS = 30_000;
let activeM06Uploads = 0;
const imageUploadRateLimit = rateLimit({
  windowMs: 60_000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `admin:${req.user.id}`,
  message: { success: false, code: 'IMAGE_UPLOAD_RATE_LIMITED', message: 'Too many image uploads. Try again later.' },
});

const failClosed = (req, res) => res.status(503).json({
  success: false,
  message: 'Admin website content routes are unavailable until verified Admin authorization is integrated.',
});

let defaultImageUploadHandler;
const getDefaultImageUploadHandler = () => {
  if (!defaultImageUploadHandler) {
    const pool = require('../../../shared/db/db');
    const { createImageAssetRepository } = require('../../../shared/repositories/imageAssetRepository');
    const { createImageAssetOperationRepository } = require('../../../shared/repositories/imageAssetOperationRepository');
    const { createWebsiteContentImageReferenceRepository } = require('../repositories/websiteContentImageReferenceRepository');
    const { createImageAssetLifecycleService } = require('../../../services/imageAssetLifecycleService');
    const { createWebsiteContentImageController } = require('../controllers/websiteContentImageController');
    const { createWebsiteContentService } = require('../services/websiteContentService');
    const assets = createImageAssetRepository({ db: pool });
    const lifecycle = createImageAssetLifecycleService({ db: pool, assetRepository: assets,
      operationRepository: createImageAssetOperationRepository({ db: pool }),
      referenceRepository: createWebsiteContentImageReferenceRepository({ db: pool }) });
    defaultImageUploadHandler = createWebsiteContentImageController({
      contentService: createWebsiteContentService(), imageLifecycleService: lifecycle,
    }).upload;
  }
  return defaultImageUploadHandler;
};

const validateImageUploadTarget = (req, res, next) => {
  if (typeof req.user?.id !== 'string' || !req.user.id.trim()) {
    return res.status(401).json({ success: false, code: 'ADMIN_IDENTITY_REQUIRED', message: 'Verified Admin identity is required.' });
  }
  const fieldPath = req.get('x-website-content-field');
  const version = req.get('x-website-content-version');
  if (!FIELD_PATHS[req.params.contentKey]?.includes(fieldPath)) {
    return res.status(400).json({ success: false, code: 'INVALID_WEBSITE_IMAGE_TARGET', message: 'Select an approved website image field.' });
  }
  if (typeof version !== 'string' || !/^[1-9]\d{0,8}$/.test(version)) {
    return res.status(400).json({ success: false, code: 'INVALID_WEBSITE_CONTENT_VERSION', message: 'A valid website content version is required.' });
  }
  return next();
};

const limitConcurrentImageUploads = (req, res, next) => {
  if (activeM06Uploads >= MAX_CONCURRENT_M06_UPLOADS) {
    return res.status(503).json({ success: false, code: 'IMAGE_UPLOAD_BUSY', message: 'Image upload capacity is busy. Try again shortly.' });
  }
  activeM06Uploads += 1;
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    activeM06Uploads -= 1;
  };
  res.once('finish', release);
  res.once('close', release);
  req.once('aborted', release);
  return next();
};

const boundImageRequestReceiveTime = (req, res, next) => {
  if (req.complete) return next();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    if (!res.headersSent) {
      res.status(408).json({ success: false, code: 'IMAGE_REQUEST_TIMEOUT', message: 'Image request took too long to receive.' });
      res.once('finish', () => req.destroy());
    }
  }, MAX_IMAGE_REQUEST_RECEIVE_MS);
  timer.unref?.();
  const clearTimer = () => clearTimeout(timer);
  req.once('end', clearTimer);
  req.once('aborted', clearTimer);
  res.once('close', clearTimer);
  if (!timedOut) return next();
  return undefined;
};

const createAdminWebsiteContentRouter = ({ requireAdmin, handlers = controller, uploadHandler } = {}) => {
  const router = express.Router();
  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    return next();
  });
  router.use(requireAdmin || failClosed);
  router.get('/', requireAdminPermission('admin.cms.read'), handlers.listAdmin);
  router.get('/:contentKey', requireAdminPermission('admin.cms.read'), validateContentKeyParam, handlers.getAdmin);
  router.put('/:contentKey/draft', requireAdminPermission('admin.cms.update'), validateContentKeyParam, validateDraftBody, handlers.saveDraft);
  router.post('/:contentKey/publish', requireAdminPermission('admin.cms.publish'), validateContentKeyParam, validatePublishBody, handlers.publish);
  router.post('/:contentKey/images', requireAdminPermission('admin.cms.update'), validateContentKeyParam,
    validateImageUploadTarget,
    imageUploadRateLimit,
    limitConcurrentImageUploads,
    boundImageRequestReceiveTime,
    express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '5mb', inflate: false }),
    uploadHandler || getDefaultImageUploadHandler());
  return router;
};

module.exports = { createAdminWebsiteContentRouter, router: createAdminWebsiteContentRouter() };
