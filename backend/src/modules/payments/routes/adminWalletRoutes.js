'use strict';

const express = require('express');
const requireAdminAuth = require('../../staff/middleware/requireAdminAuth');
const { requireAdminPermission } = require('../../staff/middleware/requireAdminAuth');
const { apiResponse } = require('../../../shared/http/apiResponse');
const { adminWalletRepository } = require('../repositories/adminWalletRepository');
const policy = require('../services/walletLifecycle');

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

function parameters(query, action, isolated) {
  const allowed = action === 'details' ? [] : ['limit', 'cursor'];
  if (action === 'list') allowed.push('search');
  if (isolated && action === 'list') allowed.push('status');
  if (Object.keys(query).some(k => !allowed.includes(k) || typeof query[k] !== 'string')) return null;
  const { search = '', limit = '20', cursor = null } = query;
  if (search.length > 120 || /[\x00-\x1f\x7f]/.test(search) ||
      !/^(?:[1-9]|[1-4]\d|50)$/.test(limit) || (cursor !== null && !uuid.test(cursor))) return null;
  if (query.status !== undefined && !['ACTIVE','INACTIVE'].includes(query.status)) return null;
  return { search: search.trim(), limit: Number(limit), cursor, status: query.status };
}

function createAdminWalletRouter(pool, { operator } = {}) {
  const router = express.Router();
  // Only an explicitly composed test router has an operator. app.js never injects one.
  const isolated = Boolean(operator && policy.enabled());
  const repository = adminWalletRepository(pool, isolated);
  const failure = (res, status, code) => res.status(status).json({
    success: false, code, message: 'Wallet status change could not be verified.',
  });
  router.use((req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  }, requireAdminAuth, requireAdminPermission('admin.portal.access'), requireAdminPermission('admin.wallets.read'));

  const read = action => async (req, res) => {
    // Legacy ADMIN sessions receive synthetic full grants. Wallet reads need the deployed role.
    if (req.user.role !== 'SUPER_ADMIN') return res.status(403).json(apiResponse(false, 'Staff access denied'));
    const { id } = req.params;
    const params = parameters(req.query, action, isolated);
    const invalid = () => res.status(400).json(apiResponse(false, 'Invalid wallet request'));
    if (!params || (action !== 'list' && !uuid.test(id))) return invalid();
    try {
      if (isolated) {
        if (!policy.enabled()) throw new Error();
        await policy.ready(pool);
      }
      const data = action === 'list' ? await repository.list(params) : await repository[action](id, params);
      if (data === null) return invalid();
      if (!data) return res.status(404).json(apiResponse(false, 'Wallet not found'));
      if (isolated && action === 'list') data.lifecycle = true;
      if (isolated && action === 'details') {
        const audit = req.adminPermissions.has('admin.audit_logs.read');
        const { rows: [state] } = await operator.query(`SELECT w.status,
          (SELECT count(*)::int FROM wallet_lab.transitions WHERE wallet=w.id::text) AS version,
          has_function_privilege(current_user,'wallet_lab.transition(uuid,uuid,text,text,uuid,bigint)','EXECUTE') AS writable
          ${audit ? `, ARRAY(SELECT to_jsonb(a) FROM wallet_lab.transitions a WHERE a.wallet=w.id::text
            ORDER BY a."occurredAt" DESC, a.correlation DESC LIMIT 50) AS events` : ''}
          FROM public.wallets w WHERE w.id=$1 AND wallet_lab.ready()`,[id]);
        if (!state) throw new Error();
        Object.assign(data, state, { writable: state.writable && req.adminPermissions.has('admin.wallets.update') });
      }
      return res.json(apiResponse(true, 'Wallet information retrieved', data));
    } catch {
      return res.status(503).json(apiResponse(false, 'Wallet information unavailable'));
    }
  };
  router.get('/', read('list'));
  router.get('/:id', read('details'));
  router.get('/:id/transactions', read('history'));
  if (isolated) router.patch('/:id/status', requireAdminPermission('admin.wallets.update'), async (req,res) => {
    if (req.user.role !== 'SUPER_ADMIN') return failure(res,403,'WALLET_ACCESS_DENIED');
    const body = req.body;
    if (!uuid.test(req.params.id) || Object.keys(req.query).length || !body ||
        Object.keys(body).some(k => !['status','reason','correlation','expectedCount'].includes(k)) ||
        !['ACTIVE','INACTIVE'].includes(body.status) || !['REVIEW','CUSTOMER_REQUEST'].includes(body.reason) ||
        typeof body.correlation !== 'string' || !uuid.test(body.correlation) ||
        !Number.isSafeInteger(body.expectedCount) || body.expectedCount < 0) {
      return failure(res,400,'INVALID_WALLET_TRANSITION');
    }
    try {
      const changed = await policy.transition(operator,req,{ ...body, walletId:req.params.id });
      return res.json(apiResponse(true,'Wallet request processed',{ changed }));
    } catch (error) {
      if (error.code === 'P0002') return failure(res,404,'WALLET_TARGET_UNAVAILABLE');
      if (['Stale transition','Correlation conflict'].includes(error.message)) return failure(res,409,'WALLET_CONFLICT');
      return failure(res,503,'WALLET_POLICY_UNAVAILABLE');
    }
  });
  return router;
}

module.exports = { createAdminWalletRouter };
