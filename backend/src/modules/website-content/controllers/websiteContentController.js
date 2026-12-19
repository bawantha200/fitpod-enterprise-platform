const { successResponse } = require('../../../shared/http/apiResponse');
const { createWebsiteContentService } = require('../services/websiteContentService');

const handleCmsError = (error, res, next) => {
  if (!error.code || !error.statusCode) return next(error);
  const response = { success: false, message: error.message, code: error.code };
  if (Array.isArray(error.details)) response.errors = error.details;
  else if (error.details) response.data = error.details;
  return res.status(error.statusCode).json(response);
};

const createWebsiteContentController = (service = createWebsiteContentService()) => ({
  listAdmin: async (req, res, next) => {
    try { return successResponse(res, 'Website content targets retrieved.', await service.listAdminContent()); }
    catch (error) { return handleCmsError(error, res, next); }
  },
  getAdmin: async (req, res, next) => {
    try { return successResponse(res, 'Website content target retrieved.', await service.getAdminContent(req.params.contentKey)); }
    catch (error) { return handleCmsError(error, res, next); }
  },
  saveDraft: async (req, res, next) => {
    try {
      const data = await service.saveDraft(req.params.contentKey, req.body.content, req.body.expectedVersion);
      return successResponse(res, 'Website content draft saved.', data);
    } catch (error) { return handleCmsError(error, res, next); }
  },
  publish: async (req, res, next) => {
    try {
      const data = await service.publishDraft(req.params.contentKey, req.body.expectedVersion);
      return successResponse(res, 'Website content published.', data);
    } catch (error) { return handleCmsError(error, res, next); }
  },
  listPublic: async (req, res, next) => {
    try { return successResponse(res, 'Published website content retrieved.', await service.listPublishedContent()); }
    catch (error) { return handleCmsError(error, res, next); }
  },
  getPublic: async (req, res, next) => {
    try { return successResponse(res, 'Published website content retrieved.', await service.getPublishedContent(req.params.contentKey)); }
    catch (error) { return handleCmsError(error, res, next); }
  },
});

module.exports = { ...createWebsiteContentController(), createWebsiteContentController };
