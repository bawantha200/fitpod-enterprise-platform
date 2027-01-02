const bcrypt = require('bcryptjs');
const { validateEmail } = require('../../../shared/validation/commonValidators');
const { isUuid } = require('./sessionVerification');
const { ADMIN_PASSWORD_MINIMUM } = require('./administratorPasswordPolicy');
const { createStaffRbacRepository } = require('../repositories/staffRbacRepository');

const USER_COLUMNS = ['name', 'email', 'password_hash', 'user_type', 'account_status'];
const PROFILE_COLUMNS = ['user_id', 'role_id', 'employee_code'];
const TEXT_TYPES = ['text', 'character varying', 'character'];
const USER_ROLE = ['ADMIN', 'CAFE_STAFF'];

class StaffProvisioningError extends Error {}

function optionalText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function isDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

async function validateStaffProvisioning({ name, email, employeeCode, role, phone, joinedDate, password, confirmPassword }) {
  if ((phone != null && typeof phone !== 'string') || (joinedDate != null && typeof joinedDate !== 'string')) {
    throw new StaffProvisioningError('Phone and joined date must be text when supplied.');
  }
  name = optionalText(name);
  email = optionalText(email);
  employeeCode = optionalText(employeeCode);
  phone = optionalText(phone);
  joinedDate = optionalText(joinedDate);

  if (!USER_ROLE.includes(role)) throw new StaffProvisioningError('Select ADMIN or CAFE_STAFF.');
  if (name.length < 2 || name.length > 150 || /[\p{Cc}\p{Cf}]/u.test(name)) {
    throw new StaffProvisioningError('Enter a name with 2–150 characters and no control characters.');
  }
  const emailInput = { body: { email } };
  const emailResult = await validateEmail('email', { strict: true }).run(emailInput);
  if (!emailResult.isEmpty() || /[\p{Cc}\p{Cf}]/u.test(email)) throw new StaffProvisioningError('Enter a valid email address.');
  email = emailInput.body.email;
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(employeeCode)) {
    throw new StaffProvisioningError('Enter an employee code of 1–64 letters, digits, hyphens or underscores.');
  }
  if (phone && !/^\+?[0-9][0-9 ().-]*$/.test(phone)) throw new StaffProvisioningError('Enter a valid phone number.');
  if (phone && !/^\d{7,15}$/.test(phone.replace(/\D/g, ''))) throw new StaffProvisioningError('Enter a phone number with 7–15 digits.');
  if (joinedDate && !isDate(joinedDate)) throw new StaffProvisioningError('Enter a real joined date in YYYY-MM-DD format.');
  // This is the legacy compatibility CLI, not operational Staff setup.
  // Only its Admin policy changes; the legacy Café provisioning rule stays intact.
  const minimum = role === 'ADMIN' ? ADMIN_PASSWORD_MINIMUM : 15;
  if (typeof password !== 'string' || [...password].length < minimum || Buffer.byteLength(password, 'utf8') > 72
    || password.trim().length < minimum || /^(.+?)\1+$/su.test(password) || /[\p{Cc}\p{Cf}]/u.test(password)) {
    throw new StaffProvisioningError(`Use an independent password with at least ${minimum} characters and at most 72 UTF-8 bytes.`);
  }
  if (password !== confirmPassword) throw new StaffProvisioningError('Passwords do not match.');
  return { name, email, employeeCode, role, phone, joinedDate };
}

function checkColumns(columns, table, supplied, strings) {
  const fields = new Map(columns.filter(column => column.table_name === table).map(column => [column.column_name, column]));
  for (const field of supplied) {
    const column = fields.get(field);
    if (!column || column.is_generated !== 'NEVER' || column.is_identity === 'YES') {
      throw new StaffProvisioningError('The target schema does not support the requested staff fields.');
    }
  }
  for (const [field, value] of Object.entries(strings)) {
    const column = fields.get(field);
    if (!TEXT_TYPES.includes(column.data_type)) throw new StaffProvisioningError('A staff text column has an unsupported type.');
    if (column.character_maximum_length != null && [...value].length > column.character_maximum_length) {
      throw new StaffProvisioningError('An account field exceeds the target database column length.');
    }
  }
  if ([...fields.values()].some(column => !supplied.includes(column.column_name) && column.is_nullable === 'NO'
    && column.column_default === null && column.is_identity !== 'YES' && column.is_generated === 'NEVER')) {
    throw new StaffProvisioningError('The target schema requires additional staff fields without defaults.');
  }
  return fields;
}

async function inspectSchema(client, userFields, profileFields, account, passwordHash) {
  const { rows: columns } = await client.query(`SELECT table_name, column_name, data_type, character_maximum_length,
      is_generated, is_identity, is_nullable, column_default
    FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ANY($1::text[])`,
  [['users', 'staff_profiles', 'roles', 'fitpod_staff_activation']]);
  if (columns.some(column => column.table_name === 'fitpod_staff_activation')) {
    const { rows: [gate] } = await client.query("SELECT expanded_writers, EXISTS(SELECT FROM public.fitpod_staff_schema_history"
      + " WHERE migration_id='staff_catalogue_shared' AND rolled_back_at IS NULL) AS operational_catalogue"
      + " FROM public.fitpod_staff_activation WHERE singleton");
    if (!gate || gate.expanded_writers || gate.operational_catalogue) {
      throw new StaffProvisioningError('Compatibility provisioning is closed after the operational catalogue is installed.');
    }
  }
  const users = checkColumns(columns, 'users', userFields, {
    name: account.name, email: account.email, password_hash: passwordHash,
  });
  const profiles = checkColumns(columns, 'staff_profiles', profileFields, {
    employee_code: account.employeeCode, ...(account.phone ? { phone: account.phone } : {}),
  });
  if (users.get('id')?.data_type !== 'uuid' || profiles.get('user_id')?.data_type !== 'uuid'
    || (account.joinedDate && profiles.get('joined_date').data_type !== 'date')
    || !['id', 'name'].every(field => columns.some(column => column.table_name === 'roles' && column.column_name === field))) {
    throw new StaffProvisioningError('The target schema has incompatible staff identity or date columns.');
  }

  const { rows: indexes } = await client.query(`SELECT tab.relname AS table_name, idx.relname AS index_name,
       pg_catalog.pg_get_indexdef(i.indexrelid, 1, true) AS index_key
    FROM pg_catalog.pg_index i
    JOIN pg_catalog.pg_class tab ON tab.oid = i.indrelid
    JOIN pg_catalog.pg_class idx ON idx.oid = i.indexrelid
    JOIN pg_catalog.pg_namespace ns ON ns.oid = tab.relnamespace
    WHERE ns.nspname = 'public' AND tab.relname = ANY($1::text[]) AND i.indisunique AND i.indisvalid
      AND i.indisready AND i.indislive AND i.indnkeyatts = 1 AND i.indpred IS NULL`, [['users', 'staff_profiles']]);
  const keys = (table, definitions) => indexes.filter(index => index.table_name === table
    && definitions.includes(index.index_key.replace(/\s/g, ''))).map(index => index.index_name);
  const canonicalEmailIndexes = keys('users', ['lower(btrim(email))', 'lower(btrim(email::text))', 'lower(btrim((email)::text))']);
  const employeeIndexes = keys('staff_profiles', ['employee_code']);
  if (!canonicalEmailIndexes.length || !employeeIndexes.length) {
    throw new StaffProvisioningError('Verified unique canonical email and employee code indexes are required.');
  }
  const emailIndexes = [...canonicalEmailIndexes, ...keys('users', ['email'])];
  const expanded = columns.some(column => column.table_name === 'roles' && column.column_name === 'code');
  return { emailIndexes, employeeIndexes, expanded };
}

async function provisionStaff(pool, input, { roleCompatibility = false, assignedBy = null } = {}) {
  if (typeof roleCompatibility !== 'boolean' || (assignedBy !== null && (!roleCompatibility || !isUuid(assignedBy)))) {
    throw new StaffProvisioningError('Invalid staff role compatibility or assignment actor.');
  }
  const account = await validateStaffProvisioning(input);
  const passwordHash = await bcrypt.hash(input.password, 10);
  const columns = [...PROFILE_COLUMNS];
  const optionalValues = [];
  if (account.phone) { columns.push('phone'); optionalValues.push(account.phone); }
  if (account.joinedDate) { columns.push('joined_date'); optionalValues.push(account.joinedDate); }

  const client = await pool.connect();
  let indexes;
  let discard = false;
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL statement_timeout = '8s'");
    await client.query("SET LOCAL lock_timeout = '2s'");
    // Hold the role lock before inspecting the expansion marker so a schema
    // migration cannot cross this writer's legacy/compatibility decision.
    const { rows: roles } = await client.query('SELECT id FROM public.roles WHERE name = $1 AND ($1 <> \'ADMIN\' OR NOT EXISTS (SELECT FROM public.roles WHERE name = \'SUPER_ADMIN\')) LIMIT 2 FOR SHARE', [account.role]);
    indexes = await inspectSchema(client, USER_COLUMNS, columns, account, passwordHash);
    if (roles.length !== 1) throw new StaffProvisioningError('The selected staff role must already exist exactly once.');
    if (indexes.expanded !== roleCompatibility) {
      throw new StaffProvisioningError('Staff role compatibility mode must match the target RBAC schema.');
    }
    const roleId = roles[0].id;
    const rbac = roleCompatibility ? createStaffRbacRepository(client) : null;
    if (rbac) {
      const role = await rbac.findActiveRole(account.role);
      if (!isUuid(roleId) || role?.id !== roleId || (account.role === 'ADMIN' && !role.is_system)) {
        throw new StaffProvisioningError('The selected legacy role is not available for compatibility provisioning.');
      }
    }

    const { rows: [user] } = await client.query(`INSERT INTO public.users (name, email, password_hash, user_type, account_status)
      VALUES ($1, $2, $3, 'STAFF', 'ACTIVE') RETURNING id`, [account.name, account.email, passwordHash]);
    if (!isUuid(user?.id)) throw new StaffProvisioningError('The database did not return a valid staff user ID.');
    const placeholders = columns.map((_, index) => `$${index + 1}`);
    const profile = await client.query(`INSERT INTO public.staff_profiles (${columns.join(', ')})
      VALUES (${placeholders.join(', ')})${rbac ? ' RETURNING id' : ''}`, [user.id, roleId, account.employeeCode, ...optionalValues]);
    if (profile.rowCount !== 1) throw new StaffProvisioningError('The staff profile was not created.');
    if (rbac) {
      const profileId = profile.rows[0]?.id;
      if (!isUuid(profileId)) throw new StaffProvisioningError('The database did not return a valid staff profile ID.');
      await rbac.recordProvisionedAssignment(profileId, roleId, assignedBy);
    }
    await client.query('COMMIT');
    return { id: user.id, name: account.name, email: account.email, userType: 'STAFF', role: account.role, employeeCode: account.employeeCode };
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { discard = true; }
    if (error instanceof StaffProvisioningError) throw error;
    if (error.code === '23505' && indexes?.emailIndexes.includes(error.constraint)) {
      throw new StaffProvisioningError('That email is already in use. No existing account was changed.');
    }
    if (error.code === '23505' && indexes?.employeeIndexes.includes(error.constraint)) {
      throw new StaffProvisioningError('That employee code is already in use.');
    }
    throw new StaffProvisioningError('The staff account creation could not be confirmed.');
  } finally {
    client.release(discard);
  }
}

module.exports = { validateStaffProvisioning, provisionStaff, StaffProvisioningError };
