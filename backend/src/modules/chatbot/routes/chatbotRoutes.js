'use strict';

const express = require('express');

const publicBrandText = (value, fallback, maximum) => typeof value === 'string'
  && value.trim() && value.length <= maximum && !/[<>\u0000-\u001f\u007f]/.test(value)
  ? value.trim() : fallback;

const publicSettings = (settings) => ({
  enabled: settings.enabled === true,
  displayName: publicBrandText(settings.displayName, 'FitPod Assistant', 40),
  launcherText: publicBrandText(settings.launcherText, 'Ask FitPod', 24),
  subtitle: publicBrandText(settings.subtitle, 'Your Virtual Assistant', 80),
  welcomeMessage: typeof settings.welcomeMessage === 'string' ? settings.welcomeMessage.slice(0, 500) : '',
  suggestedQuestions: Array.isArray(settings.suggestedQuestions)
    ? settings.suggestedQuestions.filter((value) => typeof value === 'string' && value.trim() && value.length <= 160).slice(0, 8) : [],
  fallbackMessage: typeof settings.fallbackMessage === 'string' ? settings.fallbackMessage.slice(0, 500) : '',
  signInGuidance: typeof settings.signInGuidance === 'string' ? settings.signInGuidance.slice(0, 300) : '',
  supportContact: (() => {
    const value = settings.supportContact;
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    const result = {};
    for (const key of ['label', 'email', 'phone', 'url']) {
      const item = value[key];
      if (typeof item !== 'string' || item.length > 200 || /[<>\u0000-\u001f]/.test(item)) continue;
      if (key === 'url') {
        try { const url = new URL(item); if (url.protocol !== 'https:' || url.username || url.password) continue; }
        catch { continue; }
      }
      result[key] = item;
    }
    return result;
  })(),
});

const createChatbotRouter = ({ service, customerAuth, rateLimiter, ageConfirmationService, logger = console } = {}) => {
  if (!service || typeof service.getSettings !== 'function' || typeof service.answerQuestion !== 'function') {
    throw new TypeError('A chatbot service is required.');
  }
  if (typeof customerAuth !== 'function') throw new TypeError('Customer authentication middleware is required.');
  if (!ageConfirmationService || typeof ageConfirmationService.requireConfirmed !== 'function') {
    throw new TypeError('A temporary age confirmation service is required.');
  }
  const router = express.Router();
  const parseChatJson = express.json({ limit: '8kb', inflate: false, strict: true });

  const optionalCustomerAuthentication = (req, res, next) => {
    if (req.headers.authorization === undefined) return next();
    return customerAuth(req, res, next);
  };
  const requestLimiter = (req, res, next) => {
    try {
      const customer = typeof req.user?.id === 'string';
      const trustedIp = req.socket?.remoteAddress || 'unknown';
      rateLimiter?.consume({ key: customer ? `customer:${req.user.id}` : `guest:${trustedIp}`, customer });
      return next();
    } catch (_error) {
      return res.status(429).json({ success: false, message: 'Chat request limit exceeded.', data: { code: 'CHATBOT_RATE_LIMITED' } });
    }
  };
  const sessionLimiter = (req, res, next) => {
    try {
      const customer = typeof req.user?.id === 'string';
      const key = customer ? `customer:${req.user.id}` : `guest:${req.socket?.remoteAddress || 'unknown'}`;
      rateLimiter?.consumeSettings({ key });
      return next();
    } catch (_error) {
      return res.status(429).json({ success: false, message: 'Chat request limit exceeded.', data: { code: 'CHATBOT_RATE_LIMITED' } });
    }
  };
  router.get('/settings', optionalCustomerAuthentication, (req, res, next) => {
    try {
      const key = typeof req.user?.id === 'string' ? `customer:${req.user.id}` : `guest:${req.socket?.remoteAddress || 'unknown'}`;
      rateLimiter?.consumeSettings({ key });
      return next();
    } catch (_error) {
      return res.status(429).json({ success: false, message: 'Chat settings are temporarily unavailable.', data: { code: 'CHATBOT_RATE_LIMITED' } });
    }
  }, async (_req, res) => {
    try {
      const settings = await service.getSettings();
      return res.json({ success: true, message: 'Chat settings retrieved.', data: publicSettings(settings) });
    } catch (_error) {
      logger.warn?.('Chatbot settings unavailable.');
      return res.status(503).json({ success: false, message: 'Chat settings are temporarily unavailable.', data: { code: 'CHATBOT_UNAVAILABLE' } });
    }
  });

  router.post('/age-confirmation/sessions', parseChatJson, optionalCustomerAuthentication, sessionLimiter, (req, res) => {
    if (!req.is('application/json') || !req.body || typeof req.body !== 'object'
      || Array.isArray(req.body) || Object.keys(req.body).length !== 0) {
      return res.status(400).json({ success: false, message: 'The age confirmation request is invalid.',
        data: { code: 'CHATBOT_INVALID_REQUEST' } });
    }
    try {
      const session = ageConfirmationService.create({ customerId: req.user?.id || null });
      return res.status(201).json({ success: true, message: 'Temporary chatbot session created.', data: session });
    } catch (_error) {
      return res.status(503).json({ success: false, message: 'Chat is temporarily unavailable.',
        data: { code: 'CHATBOT_UNAVAILABLE' } });
    }
  });

  router.post('/age-confirmation/sessions/:sessionId/confirm', parseChatJson, optionalCustomerAuthentication, sessionLimiter, (req, res) => {
    if (!req.is('application/json') || !req.body || typeof req.body !== 'object' || Array.isArray(req.body)
      || Object.keys(req.body).length !== 1 || req.body.confirmed !== true) {
      return res.status(400).json({ success: false, message: 'The age confirmation request is invalid.',
        data: { code: 'CHATBOT_INVALID_REQUEST' } });
    }
    try {
      const result = ageConfirmationService.confirm({ sessionId: req.params.sessionId,
        customerId: req.user?.id || null, confirmed: req.body.confirmed });
      return res.json({ success: true, message: 'Age confirmation recorded for this temporary session.', data: result });
    } catch (error) {
      return res.status(error?.statusCode === 403 ? 403 : 503).json({ success: false,
        message: error?.statusCode === 403 ? 'A current age confirmation is required.' : 'Chat is temporarily unavailable.',
        data: { code: error?.code === 'CHATBOT_AGE_CONFIRMATION_REQUIRED'
          ? error.code : 'CHATBOT_UNAVAILABLE' } });
    }
  });

  router.delete('/age-confirmation/sessions/:sessionId', (req, res) => {
    ageConfirmationService.revoke({ sessionId: req.params.sessionId });
    return res.json({ success: true, message: 'Temporary chatbot session cleared.', data: { revoked: true } });
  });

  router.post('/messages', parseChatJson, optionalCustomerAuthentication, requestLimiter, async (req, res) => {
    try {
      if (!req.is('application/json')) {
        return res.status(415).json({ success: false, message: 'A JSON request is required.', data: { code: 'CHATBOT_INVALID_REQUEST' } });
      }
      if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)
        || Object.keys(req.body).some((key) => key !== 'question' && key !== 'history' && key !== 'ageSessionId')) {
        return res.status(400).json({ success: false, message: 'The chatbot request is invalid.', data: { code: 'CHATBOT_INVALID_REQUEST' } });
      }
      ageConfirmationService.requireConfirmed({ sessionId: req.body?.ageSessionId, customerId: req.user?.id || null });
      const result = await service.answerQuestion({ question: req.body?.question, history: req.body?.history,
        customerId: req.user?.id || null });
      return res.json({ success: true, message: 'Chat response created.', data: result });
    } catch (error) {
      const status = [400, 401, 403, 429, 503, 504].includes(error?.statusCode) ? error.statusCode : 503;
      const code = typeof error?.code === 'string' && /^CHATBOT_[A-Z_]+$/.test(error.code) ? error.code : 'CHATBOT_UNAVAILABLE';
      const message = status === 400 ? 'The chatbot request is invalid.'
        : status === 401 || status === 403 ? 'Customer authentication could not be verified.'
          : status === 429 ? 'Chat request limit exceeded.'
            : status === 504 ? 'Chat did not respond in time. Please try again later.'
              : code === 'CHATBOT_DISABLED' ? 'FitPod support chat is temporarily unavailable.'
                : 'Chat is temporarily unavailable. Please try again later.';
      return res.status(status).json({ success: false, message, data: { code } });
    }
  });

  router.use((error, _req, res, _next) => {
    if (error?.type === 'entity.too.large') {
      return res.status(413).json({ success: false, message: 'Chat request body is too large.', data: { code: 'CHATBOT_REQUEST_TOO_LARGE' } });
    }
    if (error?.type === 'entity.parse.failed' || error instanceof SyntaxError) {
      return res.status(400).json({ success: false, message: 'The chatbot request is invalid.', data: { code: 'CHATBOT_INVALID_REQUEST' } });
    }
    logger.warn?.('Chatbot request could not be processed.');
    return res.status(503).json({ success: false, message: 'Chat is temporarily unavailable.', data: { code: 'CHATBOT_UNAVAILABLE' } });
  });
  return router;
};

module.exports = { createChatbotRouter, publicSettings };
