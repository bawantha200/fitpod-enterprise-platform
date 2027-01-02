'use strict';

const express = require('express');
const requireAdminAuth = require('../../staff/middleware/requireAdminAuth');
const { requireAdminPermission } = requireAdminAuth;
const { apiResponse } = require('../../../shared/http/apiResponse');
const { adminPaymentRepository } = require('../repositories/adminPaymentRepository');

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const choices = {
  module: ['TOPUP','BOOKING','CAFE_ORDER'],
  method: ['PAYHERE','WALLET'],
  status: ['PENDING','FAILED','SUCCESS','CANCELLED','EXPIRED'],
};
function validDate(value) {
  return /^[1-9]\d{3}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(value);
}
function parse(query) {
  const keys = ['search','cursor','limit','from','to',...Object.keys(choices)];
  if (Object.keys(query).some(key => !keys.includes(key) || typeof query[key] !== 'string')) return null;
  const { search = '', cursor, limit = '20', from, to } = query;
  if (search.length > 120 || /[\x00-\x1f\x7f]/.test(search) ||
      (cursor !== undefined && !uuid.test(cursor)) || !/^(?:[1-9]|[1-4]\d|50)$/.test(limit) ||
      (from !== undefined && !validDate(from)) || (to !== undefined && !validDate(to)) ||
      (from && to && from > to)) return null;
  for (const [key, values] of Object.entries(choices)) {
    if (query[key] !== undefined && !values.includes(query[key])) return null;
  }
  return { ...query, search: search.trim(), limit: Number(limit) };
}

function createAdminPaymentRouter(pool) {
  const router = express.Router();
  const repository = adminPaymentRepository(pool);
  router.use((_req,res,next) => {
    res.set('Cache-Control','private, no-store');
    next();
  }, requireAdminAuth, requireAdminPermission('admin.portal.access'), requireAdminPermission('admin.payments.read'));
  const read = async (req,res) => {
    // Legacy ADMIN sessions may have synthetic grants. Only the deployed business role may inspect payments.
    if (req.user.role !== 'SUPER_ADMIN') return res.status(403).json(apiResponse(false,'Staff access denied'));
    const { id } = req.params;
    const params = parse(req.query);
    if (!params || (id && (!uuid.test(id) || Object.keys(req.query).length))) {
      return res.status(400).json(apiResponse(false,'Invalid payment request'));
    }
    try {
      const data = id ? await repository.details(id) : await repository.list(params);
      if (!data) return res.status(404).json(apiResponse(false,'Payment not found'));
      return res.json(apiResponse(true,'Payment records',data));
    } catch {
      return res.status(503).json(apiResponse(false,'Payment records unavailable'));
    }
  };
  router.get('/',read);
  router.get('/:id',read);
  return router;
}
module.exports = { createAdminPaymentRouter };
