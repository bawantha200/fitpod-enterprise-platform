const { validateEmail } = require('../../../shared/validation/commonValidators');
const { isUuid } = require('./sessionVerification');
const proposal = require('../../../../database/catalogues/staff-rbac.phase-02.proposed.json');

class ManagementError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const reject = (status, message) => { throw new ManagementError(status, message); };

const seen = new Set();
const catalogue = proposal.permissions.map(item => {
  if (!/^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/.test(item.code)
      || seen.has(item.code) || item.module !== item.code.split('.')[0]) {
    throw new Error('Invalid or duplicate Staff permission registration.');
  }
  seen.add(item.code);
  const implemented = ['operations.inventory_reports.read', 'operations.inventory_reports.export', 'operations.cafe_reports.read',
    'inventory.stock.read', 'inventory.recipes.read', 'inventory.recipes.create', 'inventory.recipes.update',
    'inventory.movements.read', 'inventory.alerts.read', 'inventory.materials.read', 'inventory.materials.create',
    'inventory.materials.update', 'inventory.purchases.read', 'inventory.purchases.record',
    'inventory.waste.read', 'inventory.waste.record',
    'cafe.menu.read', 'cafe.categories.read', 'cafe.menu.set_availability',
    'cafe.orders.read', 'cafe.orders.create_walk_in', 'cafe.orders.accept', 'cafe.orders.reject',
    'cafe.orders.prepare', 'cafe.orders.mark_ready', 'cafe.orders.complete'].includes(item.code);
  const assignable = item.classification === 'operational' && item.is_operationally_assignable === true
    && item.grant_policy === 'standard' && !item.code.startsWith('admin.');
  const classification = item.code === 'inventory.stock.adjust' ? 'implemented' : item.classification === 'protected_admin' ? 'protected'
    : item.classification === 'retired' ? 'retired'
      : assignable ? (implemented ? 'implemented' : 'reserved') : 'policy_pending';
  return { code: item.code, name: item.display_name, description: item.description,
    module: item.module, resource: item.code.split('.')[1], classification, assignable,
    defaults: assignable ? item.default_roles : [] };
});

const operationalCodes = new Set(catalogue.filter(item => item.assignable).map(item => item.code));
const isOperational = code => !code.startsWith('admin.') && operationalCodes.has(code);

// Only explicitly assigned controlled actions can pass through the session.
// Keep permissionCodes and the standard role editor restricted to standard grants.
const isSessionPermission = code => isOperational(code) || code === 'inventory.stock.adjust';

function bodyWith(body, keys) {
  if (!body || Array.isArray(body) || typeof body !== 'object'
    || Object.keys(body).length !== keys.length || keys.some(key => !Object.hasOwn(body, key))) reject(400, 'Invalid request fields.');
  return body;
}

function text(value, label, min, max) {
  if (typeof value !== 'string' || value.trim().length < min || value.trim().length > max || /[\p{Cc}\p{Cf}]/u.test(value)) {
    reject(400, 'Enter a valid ' + label + '.');
  }
  return value.trim();
}

function profileFields(body) {
  const name = text(body.name, 'name', 2, 150);
  const phone = text(body.phone, 'phone', 0, 25) || null;
  const joinedDate = text(body.joinedDate, 'joined date', 0, 10) || null;
  if (phone && (!/^\+?[0-9][0-9 ().-]*$/.test(phone) || !/^\d{7,15}$/.test(phone.replace(/\D/g, '')))) reject(400, 'Enter a valid phone number.');
  if (joinedDate) {
    const date = new Date(joinedDate + 'T00:00:00Z');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(joinedDate) || joinedDate.startsWith('0000')
      || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== joinedDate) reject(400, 'Enter a valid joined date.');
  }
  return { name, phone, joinedDate };
}

async function createAccountFields(body) {
  bodyWith(body, ['name','email','employeeCode','phone','joinedDate','roleIds']);
  const emailInput = { body: { email: text(body.email, 'email address', 3, 255) } };
  const result = await validateEmail('email', { strict: true }).run(emailInput);
  if (!result.isEmpty()) reject(400, 'Enter a valid email address.');
  const employeeCode = text(body.employeeCode, 'employee code', 1, 50);
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(employeeCode)) reject(400, 'Enter a valid employee code.');
  return { ...profileFields(body), email: emailInput.body.email, employeeCode, roleIds: roleIds(body.roleIds) };
}

function roleIds(values) {
  if (!Array.isArray(values) || values.length > 50 || !values.every(isUuid) || new Set(values).size !== values.length) reject(400, 'Select valid, distinct roles.');
  return values;
}

function permissionCodes(values) {
  if (!Array.isArray(values) || values.length > catalogue.length || new Set(values).size !== values.length
    || !values.every(code => typeof code === 'string' && isOperational(code))) {
    reject(400, 'Only approved operational permissions may be selected.');
  }
  return values;
}

function setupFields(body) {
  bodyWith(body, ['code','password','confirmation']);
  if (typeof body.code !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(body.code)) reject(400, 'Invalid or expired setup code.');
  const password = body.password;
  if (typeof password !== 'string' || [...password.trim()].length < 15 || Buffer.byteLength(password) > 72
    || /^(.+?)\1+$/su.test(password) || /[\p{Cc}\p{Cf}]/u.test(password) || password !== body.confirmation) {
    reject(400, 'Use matching passwords with at least 15 characters and at most 72 UTF-8 bytes.');
  }
  return { code: body.code, password };
}

module.exports = { ManagementError, reject, catalogue, isOperational, isSessionPermission, bodyWith, text, profileFields, createAccountFields, roleIds, permissionCodes, setupFields };
