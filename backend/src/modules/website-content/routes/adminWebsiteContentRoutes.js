const express = require('express');
const controller = require('../controllers/websiteContentController');
const {
  validateContentKeyParam,
  validateDraftBody,
  validatePublishBody,
} = require('../validators/websiteContentValidators');

const failClosed = (req, res) => res.status(503).json({
  success: false,
  message: 'Admin website content routes are unavailable until verified Admin authorization is integrated.',
});

const createAdminWebsiteContentRouter = ({ requireAdmin, handlers = controller } = {}) => {
  const router = express.Router();
  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    return next();
  });
  router.use(requireAdmin || failClosed);
  router.get('/', handlers.listAdmin);
  router.get('/:contentKey', validateContentKeyParam, handlers.getAdmin);
  router.put('/:contentKey/draft', validateContentKeyParam, validateDraftBody, handlers.saveDraft);
  router.post('/:contentKey/publish', validateContentKeyParam, validatePublishBody, handlers.publish);
  return router;
};

module.exports = { createAdminWebsiteContentRouter, router: createAdminWebsiteContentRouter() };
