'use strict';

const { requireAdminPermission } = require('../../staff/middleware/requireAdminAuth');
const express = require('express');
const rateLimit = require('express-rate-limit');

const envelope = (res, data, message = 'Chatbot management request completed.') => res.json({ success: true, message, data });
const route = (handler) => async (req, res) => {
  try { return await handler(req, res); }
  catch (error) {
    const status = [400, 401, 403, 404, 409, 429].includes(error?.statusCode) ? error.statusCode : 503;
    const code = typeof error?.code === 'string' && /^CHATBOT_[A-Z_]+$/.test(error.code)
      ? error.code : status === 503 ? 'CHATBOT_ADMIN_UNAVAILABLE' : 'CHATBOT_ADMIN_REQUEST_FAILED';
    const message = status === 409 ? 'This chatbot record changed. Reload it and try again.'
      : status === 400 ? 'One or more chatbot fields are invalid.'
        : status === 404 ? 'The chatbot record was not found.'
          : status === 429 ? 'Chatbot testing is temporarily rate limited.'
            : status === 401 || status === 403 ? 'Admin authorization could not be verified.'
              : 'Chatbot management is temporarily unavailable.';
    return res.status(status).json({ success: false, message, data: { code } });
  }
};

const createAdminChatbotRouter = ({ service, requireAdmin } = {}) => {
  if (!service) throw new TypeError('Chatbot Admin service is required.');
  if (typeof requireAdmin !== 'function') throw new TypeError('Verified Admin authentication is required.');
  const router = express.Router();
  router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); }, requireAdmin, express.json({ limit: '8kb', inflate: false, strict: true }));
  const actor = (req) => {
    if (typeof req.user?.id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(req.user.id)) {
      throw Object.assign(new Error('Verified Admin identity is required.'), { statusCode: 401, code: 'CHATBOT_ADMIN_IDENTITY_REQUIRED' });
    }
    return req.user.id;
  };
  const testLimiter = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: true, legacyHeaders: false,
    keyGenerator: (req) => `admin-chatbot-test:${req.user.id}`,
    handler: (_req, res) => res.status(429).json({ success: false, message: 'Chatbot testing is temporarily rate limited.', data: { code: 'CHATBOT_RATE_LIMITED' } }),
  });

  router.get('/settings', requireAdminPermission('admin.chatbot.read'), route(async (req, res) => envelope(res, await service.getSettings(actor(req)))));
  router.put('/settings', requireAdminPermission('admin.chatbot.update'), route(async (req, res) => envelope(res, await service.updateSettings(req.body, actor(req)))));
  router.get('/categories', requireAdminPermission('admin.chatbot.read'), route(async (_req, res) => envelope(res, await service.listCategories())));
  router.post('/categories', requireAdminPermission('admin.chatbot.update'), route(async (req, res) => res.status(201).json({ success: true, message: 'Category created.', data: await service.createCategory(req.body, actor(req)) })));
  router.put('/categories/:id', requireAdminPermission('admin.chatbot.update'), route(async (req, res) => envelope(res, await service.updateCategory(req.params.id, req.body, actor(req)))));
  router.get('/knowledge', requireAdminPermission('admin.chatbot.read'), route(async (req, res) => envelope(res, await service.listKnowledge(req.query))));
  router.post('/knowledge', requireAdminPermission('admin.chatbot.update'), route(async (req, res) => res.status(201).json({ success: true, message: 'Knowledge draft created.', data: await service.createKnowledge(req.body, actor(req)) })));
  router.put('/knowledge/:id/draft', requireAdminPermission('admin.chatbot.update'), route(async (req, res) => envelope(res, await service.updateKnowledge(req.params.id, req.body, actor(req)))));
  router.post('/knowledge/:id/approve', requireAdminPermission('admin.chatbot.publish'), route(async (req, res) => envelope(res, await service.approveKnowledge(req.params.id, req.body, actor(req)))));
  router.post('/knowledge/:id/publish', requireAdminPermission('admin.chatbot.publish'), route(async (req, res) => envelope(res, await service.publishKnowledge(req.params.id, req.body, actor(req)))));
  router.patch('/knowledge/:id/status', requireAdminPermission('admin.chatbot.publish'), route(async (req, res) => envelope(res, await service.setKnowledgeActive(req.params.id, req.body, actor(req)))));
  router.post('/knowledge/:id/external-ai/authorize', requireAdminPermission('admin.chatbot.publish'), route(async (req, res) => envelope(res,
    await service.authorizeExternalAi(req.params.id, req.body, actor(req)), 'External AI authorization recorded for the current published version.')));
  router.post('/knowledge/:id/external-ai/revoke', requireAdminPermission('admin.chatbot.publish'), route(async (req, res) => envelope(res,
    await service.revokeExternalAi(req.params.id, req.body, actor(req)), 'External AI authorization revoked.')));
  router.post('/test', requireAdminPermission('admin.chatbot.update'), testLimiter, route(async (req, res) => envelope(res,
    await service.testQuestion(req.body, actor(req)), 'Chatbot test completed.')));
  router.use((error, _req, res, _next) => {
    if (error?.type === 'entity.too.large') return res.status(413).json({ success: false, message: 'Chatbot request is too large.', data: { code: 'CHATBOT_REQUEST_TOO_LARGE' } });
    return res.status(400).json({ success: false, message: 'Chatbot request is invalid.', data: { code: 'CHATBOT_INVALID_INPUT' } });
  });
  return router;
};

module.exports = { createAdminChatbotRouter };
