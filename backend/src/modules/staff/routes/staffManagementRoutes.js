const { requireAdminPermission } = require('../../staff/middleware/requireAdminAuth');
const express = require('express');
const rateLimit = require('express-rate-limit');
const requireAdminAuth = require('../middleware/requireAdminAuth');
const { isUuid } = require('../services/sessionVerification');
const { createStaffManagementService } = require('../services/staffManagementService');
const { ManagementError, reject, bodyWith, text, profileFields, createAccountFields, roleIds, permissionCodes, setupFields } = require('../services/staffManagementPolicy');

const parse = express.json({ limit: '12kb', inflate: false });
const statuses = ['ACTIVE','SUSPENDED','DEACTIVATED'];
const statusReasons = ['Access review','Employment change','Operator request'];
const version = body => text(body.version,'version',1,80);

function identifier(id) {
  if (!isUuid(id)) reject(400,'Invalid identifier.');
  return id;
}

function errors(res, error) {
  if (error instanceof ManagementError) return res.status(error.status).json({ message: error.message });
  if (error.code === '42501') return res.status(403).json({ message: 'Protected role change denied.' });
  if (error.code === '23505') return res.status(409).json({ message: 'An account, employee code or role code already exists.' });
  if (error.code === '23514') return res.status(409).json({ message: 'The change conflicts with a protected data constraint.' });
  if (error.type === 'entity.parse.failed' || error.type === 'entity.too.large') {
    return res.status(400).json({ message: 'Invalid request body.' });
  }
  return res.status(503).json({ message: 'Staff management is temporarily unavailable.' });
}

function createStaffManagementRoutes({ pool, adminPool, origin, shared = false, authorizeWrite }) {
  const host = new URL(origin);
  if (host.origin !== origin || (shared ? (host.protocol !== 'https:' || typeof authorizeWrite !== 'function')
    : process.env.NODE_ENV === 'production' || host.hostname !== 'localhost')) {
    throw new Error('Staff management origin is not permitted.');
  }
  const service = createStaffManagementService(pool, { shared, adminPool });
  const admin = express.Router();
  const endpoint = (work, status = 200) => async (req, res) => {
    try {
      const data = await work(req);
      return status === 204 ? res.status(204).end() : res.status(status).json({ data });
    } catch (error) {
      return errors(res, error);
    }
  };
  admin.use((req,res,next) => {
    res.set('Cache-Control','no-store');
    if (req.get('host') !== host.host || (req.get('origin') && req.get('origin') !== origin)
      || (req.method !== 'GET' && req.get('origin') !== origin)) return errors(res,new ManagementError(403,'Staff management access denied.'));
    next();
  });
  admin.use(rateLimit({ windowMs: 60_000, limit: 180, handler: (_req,res) => errors(res,new ManagementError(429,'Too many Staff management requests.')) }));
  admin.use(requireAdminAuth);
  if (authorizeWrite) admin.use((req,res,next) => req.method === 'GET' ? next() : authorizeWrite(req,res,next));
  admin.get('/staff', requireAdminPermission('admin.staff_accounts.read'), endpoint(req => {
    const page = Number(req.query.page ?? 1);
    const search = text(req.query.search ?? '','search',0,150).toLowerCase();
    const status = req.query.status ?? '';
    if (!Number.isInteger(page) || page < 1 || page > 10000 || (status && !statuses.includes(status))) reject(400,'Invalid Staff filters.');
    return service.accounts({ page,search,status,role: req.query.role ? identifier(req.query.role) : null });
  }));
  admin.get('/staff/:id', requireAdminPermission('admin.staff_accounts.read'), endpoint(req => service.account(identifier(req.params.id))));
  admin.post('/staff', requireAdminPermission('admin.staff_accounts.manage'), parse,endpoint(async req => service.createAccount(req.user.id,await createAccountFields(req.body)),201));
  admin.patch('/staff/:id', requireAdminPermission('admin.staff_accounts.manage'), parse,endpoint(req => {
    bodyWith(req.body,['version','name','phone','joinedDate']);
    return service.editAccount(req.user.id,identifier(req.params.id),{ ...profileFields(req.body),version: version(req.body) });
  }));
  admin.put('/staff/:id/roles', requireAdminPermission('admin.staff_accounts.manage'), parse,endpoint(req => {
    bodyWith(req.body,['version','roleIds']);
    return service.assign(req.user.id,identifier(req.params.id),{ roleIds: roleIds(req.body.roleIds),version: version(req.body) });
  }));
  admin.put('/staff/:id/admin-role', requireAdminPermission('admin.admin_membership.manage'), parse, endpoint(req => {
    if (req.user.role !== 'SUPER_ADMIN') reject(403, 'Super Admin access required.');
    const { role } = bodyWith(req.body, ['role', 'version']);
    if (!['SUPER_ADMIN', 'SYSTEM_ADMIN'].includes(role)) reject(400, 'Select a protected administrator role.');
    return service.changeAdminRole(req.user.id, identifier(req.params.id), role, version(req.body));
  }, 204));
  admin.post('/staff/:id/status', requireAdminPermission('admin.staff_accounts.manage'), parse,endpoint(req => {
    const body = bodyWith(req.body,['version','status','reason']);
    if (!statuses.includes(body.status) || !statusReasons.includes(body.reason)) reject(400,'Select a status and reason.');
    return service.status(req.user.id,identifier(req.params.id),{ ...body,version: version(body) });
  }));
  admin.post('/staff/:id/setup', requireAdminPermission('admin.staff_accounts.manage'), endpoint(req => service.reissue(req.user.id,identifier(req.params.id))));
  admin.get('/permissions', requireAdminPermission('admin.roles.read'), endpoint(() => service.permissions()));
  admin.get('/roles', requireAdminPermission('admin.roles.read'), endpoint(() => service.roles()));
  admin.get('/roles/:id', requireAdminPermission('admin.roles.read'), endpoint(req => service.role(identifier(req.params.id))));
  const roleFields = body => ({ name: text(body.name,'role name',2,120), description: text(body.description,'description',0,1000), permissions: permissionCodes(body.permissions) });
  admin.post('/roles', requireAdminPermission('admin.roles.manage'), parse,endpoint(req => {
    const body = bodyWith(req.body,['code','name','description','permissions']);
    const code = text(body.code,'role code',3,63);
    if (!/^[A-Z][A-Z0-9_]*$/.test(code) || ['ADMIN','SUPER_ADMIN','SYSTEM_ADMIN','CAFE_STAFF','DEVELOPMENT_STAFF'].includes(code)) reject(400,'Enter a custom role code using uppercase letters, digits and underscores.');
    return service.createRole(req.user.id,{ code,...roleFields(body) });
  },201));
  admin.patch('/roles/:id', requireAdminPermission('admin.roles.manage'), parse,endpoint(req => {
    const fields = ['version','name','description'];
    const grants = Object.hasOwn(req.body ?? {}, 'permissions');
    const body = bodyWith(req.body, grants ? [...fields, 'permissions'] : fields);
    return service.editRole(req.user.id,identifier(req.params.id),{
      version: version(body), name: text(body.name,'role name',2,120),
      description: text(body.description,'description',0,1000),
      ...(grants && { permissions: permissionCodes(body.permissions) }),
    });
  }));
  admin.post('/roles/:id/deactivate', requireAdminPermission('admin.roles.manage'), parse,endpoint(req => {
    const body = bodyWith(req.body,['reason','version']);
    if (!statusReasons.includes(body.reason)) reject(400,'Select a reason.');
    return service.deactivateRole(req.user.id,identifier(req.params.id),{ reason: body.reason,version: version(body) });
  }));
  admin.use((error,_req,res,_next) => errors(res,error));

  const setup = express.Router();
  if (authorizeWrite) setup.use('/auth/setup', authorizeWrite);
  setup.post('/auth/setup',rateLimit({windowMs:60_000,limit:12}),parse,
    endpoint(req => service.activate(setupFields(req.body)),204));
  setup.use((error,_req,res,_next) => errors(res,error));
  return { admin, setup };
}

module.exports = { createStaffManagementRoutes };
