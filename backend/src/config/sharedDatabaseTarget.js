'use strict';

const { createHash } = require('node:crypto');

const TARGETS = Object.freeze({
  production: Object.freeze({ branch: 'br-green-sunset-ao1gag58', host: 'ep-misty-wind-aop7ebup.c-2.ap-southeast-1.aws.neon.tech', endpoint: '3891e7dfddd9' }),
  qualification: Object.freeze({ branch: 'br-late-frost-aowmpi1h', host: 'ep-still-mode-ao8uo8z7.c-2.ap-southeast-1.aws.neon.tech', endpoint: '6eb0c3e81e22', retiredBookings: 18 }),
  releaseQualification: Object.freeze({ branch: 'br-round-mouse-aodgienw', host: 'ep-billowing-leaf-ao9x0p7s.c-2.ap-southeast-1.aws.neon.tech', endpoint: 'a3b600af155a', retiredBookings: 18 }),
});

const isQualificationTarget = target => target === TARGETS.qualification || target === TARGETS.releaseQualification;

function approvedSharedDatabaseTarget(env = process.env) {
  const requested = env.FITPOD_SHARED_DATABASE_TARGET || 'production';
  if (requested === 'qualification' || requested === 'release-qualification') {
    if (env.NODE_ENV !== 'development' || env.FITPOD_LOCAL_ADMIN !== 'true') throw new Error('Qualification database targets require local development.');
    return requested === 'qualification' ? TARGETS.qualification : TARGETS.releaseQualification;
  }
  if (requested === 'disposable' && env.NODE_ENV === 'test') return Object.freeze({ host: '127.0.0.1', branch: null });
  if (requested !== 'production') throw new Error('Unknown shared database target.');
  return TARGETS.production;
}

const runtimeRoles = Object.freeze({
  DATABASE_URL: 'fitpod_shared_runtime',
  FITPOD_BOOKING_DATABASE_URL: 'fitpod_booking_v4',
  FITPOD_BOOKING_PUBLISHER_DATABASE_URL: 'fitpod_booking_publisher',
});

function validateEndpoint(value, role, target, { staff = false } = {}) {
  const url = typeof value === 'string' && URL.parse(value);
  const direct = url?.hostname?.replace(/-pooler(?=\.)/, '');
  const fingerprint = createHash('sha256').update(direct || '').digest('hex').slice(0, 12);
  const restricted = !staff || isQualificationTarget(target);
  if (!staff && (!url || !url.password)) throw new Error('Invalid restricted development endpoint');
  if (!url || !['postgres:', 'postgresql:'].includes(url.protocol) || url.hash ||
      direct !== target.host || fingerprint !== target.endpoint || url.pathname !== '/fitpod_db' ||
      (url.port && url.port !== '5432') || !url.username || url.username === 'neondb_owner' ||
      (!staff && url.hostname !== direct) ||
      (restricted && (url.username !== role || !url.password || url.searchParams.size !== 2 ||
        url.searchParams.get('sslmode') !== 'verify-full' || url.searchParams.get('channel_binding') !== 'require'))) {
    throw new Error(staff ? 'Staff runtime database does not match the reviewed target.' : 'Invalid restricted booking endpoint');
  }
}

function validateRuntimeTargets(env, { local = false, requireRestricted = false } = {}) {
  const target = approvedSharedDatabaseTarget(env);
  const url = URL.parse(env.DATABASE_URL || '');
  const staff = env.FITPOD_SHARED_STAFF_DATABASE_URL;
  const restricted = requireRestricted || Boolean(env.FITPOD_BOOKING_DATABASE_URL || env.FITPOD_BOOKING_PUBLISHER_DATABASE_URL);
  if (isQualificationTarget(target) && !local) throw new Error('Qualification requires the local development launcher.');
  if (env.NODE_TLS_REJECT_UNAUTHORIZED === '0') throw new Error('Database runtime requires verified TLS.');
  if (!target.branch) {
    if (restricted || staff || !url || url.hostname !== target.host || !url.port || !url.pathname ||
        url.search || url.hash || !['postgres:', 'postgresql:'].includes(url.protocol)) {
      throw new Error('Disposable tests require a loopback fixture and no shared connections.');
    }
    return target;
  }
  if (env.NODE_ENV === 'production') {
    validateConfiguredEndpoint('DATABASE_URL', runtimeRoles.DATABASE_URL);
    if (env.DATABASE_NEON_BRANCH_ID !== target.branch) throw new Error('Production database branch mismatch.');
    if (staff) validateEndpoint(staff, 'fitpod_staff_app', target);
  } else if (staff) validateEndpoint(staff, 'fitpod_staff_app', target, { staff: true });
  if (restricted || isQualificationTarget(target)) {
    for (const [key, role] of Object.entries(runtimeRoles)) {
      if (key !== 'DATABASE_URL' || env.NODE_ENV !== 'production') validateConfiguredEndpoint(key, role);
    }
    if (target === TARGETS.releaseQualification) {
      validateConfiguredEndpoint('FITPOD_CAFE_DATABASE_URL', 'fitpod_cafe_runtime');
      if (!staff) throw new Error('Release qualification requires the restricted Staff runtime.');
    }
    if (env.DATABASE_NEON_BRANCH_ID !== target.branch || env.FITPOD_BOOKING_PUBLICATION_BRANCH !== target.branch) {
      throw new Error('Restricted database branch settings do not match the approved target.');
    }
  } else if (url && ([TARGETS.qualification, TARGETS.releaseQualification].some(qa =>
      url.hostname.replace(/-pooler(?=\.)/, '') === qa.host ||
      env.FITPOD_BOOKING_PUBLICATION_BRANCH === qa.branch ||
      env.DATABASE_NEON_BRANCH_ID === qa.branch) ||
      (staff && url.hostname.replace(/-pooler(?=\.)/, '') !== target.host))) {
    throw new Error('Mixed database targets are forbidden.');
  }
  return target;

  function validateConfiguredEndpoint(key, role) {
    try {
      validateEndpoint(env[key], role, target);
    } catch {
      throw new Error(`${key} must use the approved direct fitpod_db endpoint as ${role}, with a password, sslmode=verify-full and channel_binding=require.`);
    }
  }
}

module.exports = { TARGETS, runtimeRoles, isQualificationTarget, approvedSharedDatabaseTarget, validateEndpoint, validateRuntimeTargets };
