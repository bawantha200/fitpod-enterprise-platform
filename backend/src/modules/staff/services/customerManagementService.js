const repo = require('../repositories/customerManagementRepository');
const { bodyWith, text, reject } = require('./staffManagementPolicy');
const { isUuid } = require('./sessionVerification');
const transitions = {
  ACTIVE: ['SUSPENDED', 'DEACTIVATED'],
  SUSPENDED: ['ACTIVE', 'DEACTIVATED'],
  DEACTIVATED: [],
};
const reasons = ['Security review', 'Policy violation', 'Customer request', 'Administrative review'];
function choice(value, options) {
  if (!options.includes(value)) reject(400, 'Unsupported option.');
  return value;
}
function number(value, max) {
  if (typeof value !== 'string' || !/^[1-9][0-9]{0,5}$/.test(value) || Number(value) > max)
    reject(400, 'Invalid pagination.');
  return Number(value);
}
function query(q) {
  const {
    search = '',
    status = '',
    method = '',
    type = '',
    sort = 'registered',
    direction = 'desc',
    page = '1',
    limit = '20',
    ...extra
  } = q;
  if (Object.keys(extra).length || typeof search !== 'string' || search.length > 150)
    reject(400, 'Invalid search.');
  choice(type, ['', 'CUSTOMER']);
  return {
    search: text(search, 'search', 0, 150),
    status: choice(status, ['', ...Object.keys(transitions)]),
    method: choice(method, ['', 'google', 'both', 'password', 'unknown']),
    sort: choice(sort, Object.keys(repo.sortColumns)),
    direction: choice(direction, ['asc', 'desc']),
    page: number(page, 10000),
    limit: number(limit, 100),
  };
}
function validate(current, input) {
  if (current.version !== input.version || !transitions[current.status]?.includes(input.status))
    reject(409, 'Refresh this customer before changing status.');
}
function createCustomerManagement(pool) {
  return {
    stats: () => repo.stats(pool),
    list: (q) => repo.list(pool, query(q)),
    detail: (id) => repo.detail(pool, id),
    async history(id) {
      await repo.detail(pool, id);
      return repo.history(pool, id);
    },
    change(actor, id, body) {
      const activate = body?.status === 'ACTIVE';
      bodyWith(body, activate ? ['status', 'version'] : ['status', 'reason', 'version']);
      return repo.change(
        pool,
        actor,
        id,
        {
          version: text(body.version, 'version', 1, 80),
          status: choice(body.status, Object.keys(transitions)),
          reason: activate ? 'Suspension lifted' : choice(body.reason, reasons),
        },
        validate,
      );
    },
  };
}
function grants(value = '') {
  return new Set(
    value
      .split(',')
      .map((id) => id.trim().toLowerCase())
      .filter(isUuid),
  );
}
module.exports = { createCustomerManagement, grants, reasons };
