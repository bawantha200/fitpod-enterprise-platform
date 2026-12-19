const express = require('express');
const controller = require('../controllers/websiteContentController');

const createPublicWebsiteContentRouter = (handlers = controller) => {
  const router = express.Router();
  router.get('/', handlers.listPublic);
  router.get('/:contentKey', handlers.getPublic);
  return router;
};

module.exports = { createPublicWebsiteContentRouter, router: createPublicWebsiteContentRouter() };
