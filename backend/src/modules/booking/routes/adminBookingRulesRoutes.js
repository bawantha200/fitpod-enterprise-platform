'use strict';

const express = require('express');
const rateLimit = require('express-rate-limit');
const { apiResponse } = require('../../../shared/http/apiResponse');
const { handle, failure } = require('../controllers/adminBookingRulesController');

function createAdminBookingRulesRouter({requireAdminAuth,pool,publisher = pool} = {}) {
  const router = express.Router();
  router.use((req,res,next) => {
    res.set('Cache-Control','no-store');
    next();
  });
  router.use(typeof requireAdminAuth === 'function' ? requireAdminAuth :
    (req,res) => failure(res,'CONFIGURATION_NOT_READY'));
  router.use((req,res,next) => {
    if (!['GET','HEAD'].includes(req.method) && !req.is('application/json')) return failure(res,'JSON_REQUIRED');
    next();
  });
  router.use(express.json({limit:'32kb',inflate:false}));
  router.use((err,req,res,next) => failure(res,err.status === 413 ? 'PAYLOAD_TOO_LARGE' :
    err.status === 415 ? 'JSON_REQUIRED' : 'VALIDATION_FAILED'));

  const previewLimit = rateLimit({
    windowMs:60000,limit:12,keyGenerator:req => req.user.userId,
    standardHeaders:'draft-7',legacyHeaders:false,
    message:apiResponse(false,'Wait before requesting another preview.',{code:'PREVIEW_RATE_LIMITED'})
  });
  // Keep concurrent advisory requests from exhausting the shared booking pool.
  let previews = 0;
  const preview = handle(pool,'preview');
  async function boundedPreview(req,res) {
    if (previews >= 2) return res.status(429).json(apiResponse(false,
      'Other previews are in progress. Try again shortly.',{code:'PREVIEW_RATE_LIMITED'}));
    previews++;
    try { await preview(req,res); }
    finally { previews--; }
  }
  router.get('/',handle(pool,'current'));
  router.get('/effective',handle(pool,'effective'));
  router.get('/durations',handle(pool,'durations'));
  router.get('/exceptions',handle(pool,'exceptions'));
  router.get('/scheduled',handle(pool,'scheduled'));
  router.get('/scheduled/:id',handle(pool,'scheduledDetail'));
  router.get('/history',handle(pool,'history'));
  router.get('/history/:id',handle(pool,'historyDetail'));
  router.post('/preview',previewLimit,boundedPreview);
  router.post('/publish',handle(publisher,'publish'));
  router.patch('/scheduled/:id',handle(publisher,'replace'));
  router.post('/scheduled/:id/cancel',handle(publisher,'cancel'));
  return router;
}

module.exports = { createAdminBookingRulesRouter };
