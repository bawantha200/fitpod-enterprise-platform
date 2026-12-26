const bcrypt = require('bcryptjs');
const pool = require('../../../shared/db/db');
const { hasPassword, revokeSession } = require('./authService');

const eligible = "u.user_type = 'CUSTOMER' AND u.account_status = 'ACTIVE' AND u.deleted_at IS NULL";
const error = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const fail = message => { throw error(400, message); };
const unavailable = () => error(404, 'Customer profile is unavailable.');

function fields(body, keys) {
  if (!body || Object.keys(body).length !== keys.length || !keys.every(key => Object.hasOwn(body, key))) {
    fail('The profile request contains missing or unsupported fields.');
  }
}

function personal(body, today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Colombo' }).format()) {
  fields(body, ['name', 'phone', 'dateOfBirth']);
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (name.length < 2 || name.length > 150 || /\p{Cc}/u.test(name)) fail('Enter a full name of 2 to 150 characters.');
  let phone = body.phone;
  if (phone !== null && (typeof phone !== 'string' || phone.length > 25)) fail('Enter a valid phone number.');
  if (!phone?.trim()) phone = null;
  const date = body.dateOfBirth;
  if (date !== null) {
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith('0000') || date > today) {
      fail('Enter a valid date of birth that is not in the future.');
    }
    const parsed = new Date(`${date}T00:00:00Z`);
    if (!Number.isFinite(+parsed) || parsed.toISOString().slice(0, 10) !== date) fail('Enter a valid date of birth.');
  }
  return { name, phone, date };
}

function measurements(body) {
  fields(body, ['height', 'weight']);
  return ['height', 'weight'].map(key => {
    const value = body[key];
    if (typeof value !== 'number' || value <= 0 || value > 999.99 || !/^\d+(?:\.\d{1,2})?$/.test(String(value))) {
      fail('Enter positive height and weight up to 999.99 with at most two decimal places.');
    }
    return value;
  });
}

async function getProfile(id, db = pool, setupEnabled = false) {
  const { rows: [row] } = await db.query(`SELECT u.id, u.name, u.email, u.account_status, u.password_hash,
    to_jsonb(u)->>'customer_password_confirmed' AS confirmed,
    to_jsonb(u)->>'pending_contact_email' AS "pendingContactEmail",
    to_jsonb(u)->>'email_verification_status' AS "emailVerificationStatus",
    p.phone, to_char(p.date_of_birth, 'YYYY-MM-DD') AS "dateOfBirth", p.height, p.weight,
    EXISTS (SELECT 1 FROM public.user_auth_providers g WHERE g.user_id = u.id
      AND g.provider = 'GOOGLE' AND g.direct_issuer = 'https://accounts.google.com') AS google
    FROM public.users u JOIN public.customer_profiles p ON p.user_id = u.id WHERE u.id = $1 AND ${eligible}`, [id]);
  if (!row) throw unavailable();
  const { password_hash: hash, google, confirmed, account_status: accountStatus, ...profile } = row;
  const canSetPassword = Boolean(setupEnabled && google && confirmed === 'false' && row.email);
  const password = hasPassword(hash) && !canSetPassword;
  return { ...profile, accountStatus, canSetPassword, canChangePassword: password,
    signInMethods: [...(password ? ['Email'] : []), ...(google ? ['Google'] : [])] };
}

async function transaction(work) {
  const db = await pool.connect();
  let discard;
  try {
    await db.query('BEGIN');
    const result = await work(db);
    await db.query('COMMIT');
    return result;
  } catch (err) {
    try { await db.query('ROLLBACK'); } catch (rollbackError) { discard = rollbackError; }
    throw err;
  } finally { db.release(discard); }
}

async function updatePersonal(id, body, setupEnabled = false) {
  const { name, phone, date } = personal(body);
  return transaction(async db => {
    const { rowCount } = await db.query(`UPDATE public.users u SET name = $2, updated_at = NOW()
      WHERE u.id = $1 AND ${eligible}`, [id, name]);
    if (rowCount !== 1) throw unavailable();
    const profile = await db.query(`UPDATE public.customer_profiles SET phone = $2, date_of_birth = $3, updated_at = NOW()
      WHERE user_id = $1 AND (phone IS NOT DISTINCT FROM $2 OR $2 IS NULL OR $2 ~ '^[+][1-9][0-9]{6,14}$')`, [id, phone, date]);
    if (profile.rowCount !== 1) {
      const existing = await db.query('SELECT 1 FROM public.customer_profiles WHERE user_id = $1', [id]);
      if (existing.rowCount !== 1) throw unavailable();
      fail('Enter a valid international phone number, including its country code.');
    }
    return getProfile(id, db, setupEnabled);
  });
}

async function updateMeasurements(id, body) {
  const [height, weight] = measurements(body);
  const { rows: [saved] } = await pool.query(`UPDATE public.customer_profiles p SET height = $2, weight = $3, updated_at = NOW()
    FROM public.users u WHERE p.user_id = u.id AND u.id = $1 AND ${eligible} RETURNING p.height, p.weight`, [id, height, weight]);
  if (!saved) throw unavailable();
  return saved;
}

async function changePassword(id, body, authHeader) {
  fields(body, ['currentPassword', 'newPassword']);
  const { currentPassword, newPassword } = body;
  if (typeof currentPassword !== 'string' || !currentPassword || Buffer.byteLength(currentPassword) > 1024) {
    fail('Enter your current password.');
  }
  if (typeof newPassword !== 'string' || newPassword.length < 8 || Buffer.byteLength(newPassword) > 72) {
    fail('Use at least 8 characters and no more than 72 UTF-8 bytes for the new password.');
  }
  const { rows: [row] } = await pool.query(`SELECT u.password_hash FROM public.users u WHERE u.id = $1 AND ${eligible}`, [id]);
  const previous = row?.password_hash;
  if (!hasPassword(previous)) throw error(403, 'This account cannot change a password. Use your existing sign-in method.');
  if (!await bcrypt.compare(currentPassword, previous)) fail('Current password is incorrect.');
  if (currentPassword === newPassword) fail('Choose a different new password.');
  const hash = await bcrypt.hash(newPassword, 10);
  await transaction(async db => {
    const { rowCount } = await db.query(`UPDATE public.users u SET password_hash = $2, updated_at = NOW()
      WHERE u.id = $1 AND u.password_hash = $3 AND ${eligible}`, [id, hash, previous]);
    if (rowCount !== 1) throw error(409, 'The password changed. Sign in again and retry.');
    await revokeSession(authHeader, db);
  });
}

module.exports = { getProfile, updatePersonal, updateMeasurements, changePassword, personal, measurements };
