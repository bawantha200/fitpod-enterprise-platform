const { Router, json } = require('express');
const rateLimit = require('express-rate-limit');
const requireAdminAuth = require('../middleware/requireAdminAuth');
const { requireAdminPermission } = require('../middleware/requireAdminAuth');
const { apiResponse } = require('../../../shared/http/apiResponse');
const { isUuid } = require('../services/sessionVerification');
const { ManagementError, reject, text } = require('../services/staffManagementPolicy');
const { createAdministratorSetup } = require('../services/administratorSetup');
const { createAdministratorSelfPassword } = require('../services/administratorSelfPassword');

const pageSize = 20;
const actions = ['admin.phase02.cutover', 'admin.operator_bootstrap', 'admin.role_changed'];
const setupActions = ['admin.system_created', 'admin.setup_reissued', 'admin.setup_completed'];
const lifecycleActions = ['admin.profile_updated', 'admin.suspended', 'admin.reactivated',
  'admin.reset_issued', 'admin.reset_reissued', 'admin.reset_completed', 'admin.sessions_revoked', 'admin.password_changed'];
const approvalActions = ['requested','executed','rejected','cancelled','expired','invalidated'].map(state => 'admin.approval_' + state);
const parse = json({ limit: '4kb', inflate: false });
const noStore = (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); };

function setupError(error, req, res, next) {
  if (res.headersSent) return next(error);
  if (error instanceof ManagementError) return res.status(error.status).json(apiResponse(false, error.message, null));
  if (error.code === 'P0004') {
    return res.status(409).json(apiResponse(false, 'This administrator record changed. Reload it before retrying.', { code: 'ADMIN_RECORD_STALE' }));
  }
  if (error.code === 'P0005') return res.status(409).json(apiResponse(false, 'Two eligible independent Super Admins are required.', { code: 'ADMIN_APPROVERS_INSUFFICIENT' }));
  if (error.code === '42501') return res.status(403).json(apiResponse(false, 'Protected administrator action denied.', null));
  if (error.code === '23514') return res.status(409).json(apiResponse(false, 'This action is unavailable for the current account state.', null));
  if (error.code === '23505') return res.status(409).json(apiResponse(false,
    req.path.startsWith('/approvals') ? 'An approval request already exists.' : 'Account identifiers are already in use.', null));
  if (error.type === 'entity.parse.failed' || error.type === 'entity.too.large') {
    return res.status(400).json(apiResponse(false, 'Invalid request body.', null));
  }
  return res.status(503).json(apiResponse(false, 'Administrator account data is temporarily unavailable.', null));
}

function setupOrigin(setup, req) {
  if (!setup) reject(503, 'Administrator setup is unavailable.');
  if (req.get('origin') !== setup.origin || req.get('host') !== new URL(setup.origin).host) {
    reject(403, 'Administrator setup requires the approved origin.');
  }
  if (!req.is('application/json')) reject(400, 'Administrator setup requires JSON.');
}

function createAdministratorSetupRouter(setup) {
  const router = Router();
  router.use(noStore);
  router.post('/', rateLimit({ windowMs: 60_000, limit: 12 }), parse, async (req, res) => {
    setupOrigin(setup, req);
    await setup.complete(req.body);
    res.status(204).end();
  });
  router.post('/reset', rateLimit({ windowMs: 60_000, limit: 12 }), parse, async (req, res) => {
    setupOrigin(setup, req);
    await setup.complete(req.body, true);
    res.status(204).end();
  });
  router.use(setupError);
  return router;
}
const directory = `FROM public.users u JOIN public.staff_profiles sp ON sp.user_id=u.id
  JOIN public.roles r ON r.id=sp.role_id
  JOIN public.staff_roles sr ON sr.staff_profile_id=sp.id AND sr.role_id=r.id
  WHERE u.user_type='STAFF' AND u.deleted_at IS NULL
  AND r.name=r.code AND r.code IN ('SUPER_ADMIN','SYSTEM_ADMIN') AND r.is_system AND r.is_active`;
const columns = `u.id, u.name, u.email, sp.employee_code AS "employeeCode",
  r.code AS role, u.account_status AS status`;

function queryPage(query, keys) {
  if (Object.keys(query).some(key => !keys.includes(key) || typeof query[key] !== 'string')) {
    reject(400, 'Invalid filters.');
  }
  const page = query.page ?? '1';
  if (!/^(?:[1-9]\d{0,3}|10000)$/.test(page)) reject(400, 'Invalid page.');
  return Number(page);
}

function pageResult(rows, page) {
  return { items: rows.slice(0, pageSize), page, hasNext: rows.length > pageSize };
}

function accountId(value) {
  if (!isUuid(value)) reject(400, 'Invalid administrator ID.');
  return value;
}

function createAdministratorAccountsRouter(pool, { setup, selfPassword = setup?.selfPassword, passwordOrigin = setup?.origin } = {}) {
  const router = Router();
  router.use(noStore);
  router.use(requireAdminAuth);
  router.use((req, _res, next) => {
    if (req.user.role !== 'SUPER_ADMIN') return next(new ManagementError(403, 'Super Admin access required.'));
    return next();
  });
  router.use(requireAdminPermission('admin.portal.access'), requireAdminPermission('admin.admin_membership.manage'));
  const security = requireAdminPermission('admin.security.manage');
  const setupLimit = rateLimit({ windowMs: 60_000, limit: 12 });
  const selfPasswordLimit = rateLimit({ windowMs: 60_000, limit: 5 });
  const lifecycleLimit = rateLimit({ windowMs: 60_000, limit: 24 });
  const approvalRequestLimit = rateLimit({ windowMs: 60_000, limit: 18 });
  const approvalDecisionLimit = rateLimit({ windowMs: 60_000, limit: 24 });

  router.get('/setup-capability', security, (req, res) => {
    const session = Boolean(req.staffSession?.id);
    res.json(apiResponse(true, 'Administrator setup availability', {
      enabled: Boolean(setup?.setupEnabled && session),
      ...(setup?.lifecycle && { lifecycle: session, reset: setup.resetEnabled && session }),
      ...(setup?.approvals && { approvals: session }),
    }));
  });
  // Own-account credential change never accepts a target account ID.
  // The existing router enforces SUPER_ADMIN and full portal/membership grants.
  router.get('/self/password-capability', security, async (req, res) => {
    const enabled = Boolean(req.staffSession?.id && selfPassword && await selfPassword.available());
    res.json(apiResponse(true, 'Password change availability', { enabled }));
  });
  router.post('/self/password', security, selfPasswordLimit, parse, async (req, res) => {
    if (!selfPassword) reject(503, 'Administrator password changes are unavailable.');
    setupOrigin({ origin: passwordOrigin }, req);
    await selfPassword.change(req.user.id, req.staffSession?.id, req.body);
    res.status(204).end();
  });
  function requireApprovals() {
    if (!setup?.approvals) reject(503, 'Administrator approvals are unavailable.');
  }
  const approvalFields = `a.id,a.target_id AS "targetId",a.operation,a.reason,a.requester_id AS "requesterId",
    a.created_at AS "createdAt",a.expires_at AS "expiresAt",a.state,a.decided_at AS "decidedAt",a.decided_by AS "decidedBy",
    a.revoked_count AS "revokedCount",a.delivery,u.name AS "targetName"`;
  const approvalSource = 'public.fitpod_admin_approval_read a LEFT JOIN public.users u ON u.id=a.target_id';
  router.get('/approvals', security, async (req,res) => {
    requireApprovals();
    const page = queryPage(req.query,['page']);
    const { rows } = await pool.query(`SELECT ${approvalFields} FROM ${approvalSource}
      ORDER BY a.created_at DESC,a.id DESC LIMIT $1 OFFSET $2`,[pageSize+1,(page-1)*pageSize]);
    res.json(apiResponse(true,'Administrator approvals retrieved',pageResult(rows,page)));
  });
  router.get('/approvals/:id', security, async (req,res) => {
    requireApprovals();
    const { rows:[record] } = await pool.query(`SELECT ${approvalFields},
      a.target_version AS "targetVersion",
      public.fitpod_admin_approval_eligible(a.target_id)::int AS "eligibleApprovers" FROM ${approvalSource} WHERE a.id=$1`,[accountId(req.params.id)]);
    if (!record) reject(404,'Approval request unavailable.');
    res.json(apiResponse(true,'Approval request retrieved',record));
  });
  router.post('/approvals', security, approvalRequestLimit, parse, async (req,res) => {
    requireApprovals();
    setupOrigin(setup,req);
    res.status(201).json(apiResponse(true,'Approval request recorded',
      await setup.requestApproval(req.user.id,req.staffSession?.id,req.body)));
  });
  router.post('/approvals/:id/:decision', security, approvalDecisionLimit, parse, async (req,res) => {
    requireApprovals();
    setupOrigin(setup,req);
    res.json(apiResponse(true,'Approval decision recorded',
      await setup.decideApproval(req.user.id,req.staffSession?.id,accountId(req.params.id),req.params.decision,req.body)));
  });
  router.post('/', security, setupLimit, parse, async (req, res) => {
    setupOrigin(setup, req);
    const account = await setup.create(req.user.id, req.staffSession?.id, req.body);
    res.status(201).json(apiResponse(true, 'Administrator pending setup', account));
  });
  router.post('/:id/setup', security, setupLimit, parse, async (req, res) => {
    setupOrigin(setup, req);
    const account = await setup.reissue(req.user.id, req.staffSession?.id, accountId(req.params.id), req.body);
    res.json(apiResponse(true, 'Administrator setup link replaced', account));
  });
  router.post('/:id/lifecycle/:operation', security, lifecycleLimit, parse, async (req, res) => {
    setupOrigin(setup, req);
    const { id, operation } = req.params;
    if (!['profile', 'suspend', 'reactivate', 'reset', 'revoke-sessions'].includes(operation)) {
      reject(404, 'Administrator operation unavailable.');
    }
    const outcome = await setup.mutate(req.user.id, req.staffSession?.id, accountId(id), operation, req.body);
    res.json(apiResponse(true, 'Administrator account updated', outcome));
  });

  const resetColumn = setup?.lifecycle ? ", (SELECT json_build_object('status',s.status,'delivery',s.delivery) FROM public.fitpod_admin_reset_status_read s WHERE s.user_id=u.id) AS reset" : '';

  router.get('/', async (req, res) => {
    const page = queryPage(req.query, ['page', 'search', 'role', 'status']);
    const search = text(req.query.search ?? '', 'search', 0, 150).toLowerCase();
    const { role = '', status = '' } = req.query;
    if ((role && !['SUPER_ADMIN', 'SYSTEM_ADMIN'].includes(role)) ||
        (status && !['ACTIVE', 'SUSPENDED', 'DEACTIVATED'].includes(status))) reject(400, 'Invalid account filters.');
    const setupColumns = setup ? ", (SELECT json_build_object('status',s.status,'delivery',s.delivery) FROM public.fitpod_admin_setup_status_read s WHERE s.user_id=u.id) AS setup" : '';
    const { rows } = await pool.query(`SELECT ${columns}${setupColumns}${resetColumn} ${directory}
      AND ($1='' OR strpos(lower(u.name),$1)>0 OR strpos(lower(u.email),$1)>0
        OR strpos(lower(sp.employee_code),$1)>0)
      AND ($2='' OR r.code=$2) AND ($3='' OR u.account_status::text=$3)
      ORDER BY lower(u.name),u.id LIMIT $4 OFFSET $5`, [search, role, status, pageSize + 1, (page - 1) * pageSize]);
    res.json(apiResponse(true, 'Administrator accounts retrieved', pageResult(rows, page)));
  });

  async function detail(id) {
    const version = setup?.lifecycle
      ? `, to_char(u.updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS version,
        coalesce((r.code='SYSTEM_ADMIN'${setup.approvals ? " OR r.code='SUPER_ADMIN'" : ''})
          AND u.password_hash ~ '^[$]2[aby][$](0[4-9]|[12][0-9]|3[01])[$][./A-Za-z0-9]{53}$',false) AS "credentialUsable"` : '';
    const approvalCount = setup?.approvals ? ', public.fitpod_admin_approval_eligible(u.id)::int AS "eligibleApprovers"' : '';
    const { rows: [account] } = await pool.query(`SELECT ${columns},
      u.created_at AS "createdAt", u.updated_at AS "updatedAt"${version}${resetColumn}${approvalCount} ${directory} AND u.id=$1`, [id]);
    if (!account) reject(404, 'Administrator account unavailable.');
    return account;
  }

  router.get('/:id', async (req, res) => {
    queryPage(req.query, []);
    const account = await detail(accountId(req.params.id));
    if (setup) account.setup = await setup.status(account.id);
    res.json(apiResponse(true, 'Administrator account retrieved', account));
  });

  router.get('/:id/audit', requireAdminPermission('admin.audit_logs.read'), async (req, res) => {
    const id = accountId(req.params.id);
    const page = queryPage(req.query, ['page', 'action']);
    const action = req.query.action ?? '';
    if (action && !actions.includes(action) && !(setup && setupActions.includes(action))
      && !(setup?.lifecycle && lifecycleActions.includes(action))
      && !(setup?.approvals && approvalActions.includes(action))) reject(400, 'Invalid audit action.');
    const approvalTargets = setup?.approvals ? ' UNION ALL SELECT target_id FROM public.fitpod_admin_approval_audit_read' : '';
    const durable = setup?.lifecycle ? `(SELECT target_id FROM public.fitpod_admin_setup_audit_read
      UNION ALL SELECT target_id FROM public.fitpod_admin_lifecycle_audit_read${approvalTargets}) AS durable` : 'public.fitpod_admin_setup_audit_read';
    if (!setup || !(await pool.query(`SELECT 1 FROM ${durable} WHERE target_id=$1 LIMIT 1`, [id])).rowCount) {
      await detail(id);
    }
    const approvalAudit = setup?.approvals ? ` UNION ALL SELECT actor_id,target_id,action,occurred_at,correlation_id,reason,revoked_count,approval_id,operation
      FROM public.fitpod_admin_approval_audit_read` : '';
    const auditExtra = setup?.approvals ? ',NULL::uuid AS approval_id,NULL::text AS operation' : '';
    const source = setup?.lifecycle ? `(SELECT h.*,NULL::text AS reason,NULL::integer AS revoked_count${auditExtra}
      FROM public.fitpod_administrator_audit_read h UNION ALL
      SELECT s.*,NULL::text,NULL::integer${auditExtra} FROM public.fitpod_admin_setup_audit_read s UNION ALL
      SELECT l.*${auditExtra} FROM public.fitpod_admin_lifecycle_audit_read l${approvalAudit}) AS history`
      : setup ? `(SELECT * FROM public.fitpod_administrator_audit_read
      UNION ALL SELECT * FROM public.fitpod_admin_setup_audit_read) AS history` : 'public.fitpod_administrator_audit_read';
    const metadata = setup?.lifecycle ? ', reason, revoked_count AS "revokedCount"' +
      (setup.approvals ? ', approval_id AS "approvalId", operation' : '') : '';
    const { rows } = await pool.query(`SELECT actor_id AS "actorId", action, occurred_at AS "occurredAt",
      correlation_id AS "correlationId"${metadata} FROM ${source}
      WHERE target_id=$1 AND ($2='' OR action=$2)
      ORDER BY occurred_at DESC,correlation_id DESC LIMIT $3 OFFSET $4`, [id, action, pageSize + 1, (page - 1) * pageSize]);
    res.json(apiResponse(true, 'Administrator audit history retrieved', pageResult(rows, page)));
  });

  router.use(setupError);
  return router;
}

function mountAdministratorAccounts(app, readPool, setupDependencies, localPasswordDependencies) {
  const setup = setupDependencies ? createAdministratorSetup({ ...setupDependencies, readPool }) : null;
  if (setup && localPasswordDependencies) throw new Error('Do not combine Administrator writers');
  let options = { setup };
  if (localPasswordDependencies) {
    let pending = 0;
    const limitPasswordWork = async work => {
      if (pending >= 4) reject(429, 'Try again shortly.');
      pending++;
      try { return await work(); } finally { pending--; }
    };
    options = { setup, passwordOrigin: localPasswordDependencies.origin,
      selfPassword: createAdministratorSelfPassword({ pool: localPasswordDependencies.pool,
        readPool, limitPasswordWork, localPasswordOnly: true }) };
  }
  app.use('/api/admin/administrator-accounts', createAdministratorAccountsRouter(readPool, options));
  app.use('/api/administrator-setup', createAdministratorSetupRouter(setup));
}

module.exports = { createAdministratorAccountsRouter, mountAdministratorAccounts };
