const { isSessionPermission } = require('./staffManagementPolicy');
const { randomBytes, createHash } = require('node:crypto');
const bcrypt = require('bcryptjs');
const { createStaffPortalRepository } = require('../repositories/staffPortalRepository');
const { createStaffRbacRepository } = require('../repositories/staffRbacRepository');
const { createStaffMenuRepository } = require('../repositories/staffMenuRepository');
const recipes = require('../../inventory/services/recipeService');
const { passwordIssue, isCompromised, compromisedMessage } = require('./operationalStaffPassword');

const dummyHash = '$2b$10$STsWcB9fxGMPy5TbZ9xg8OYPUI4MI7daYIHWY3NHnapPDZ/yUALoy';
const usableHash = /^\$2[aby]\$(?:0[4-9]|1[0-4])\$[./A-Za-z0-9]{53}$/;
const menuRead = 'cafe.menu.read';
const categoryRead = 'cafe.categories.read';
const availabilityWrite = 'cafe.menu.set_availability';
const cafeOrderPermissions = new Set([
  'cafe.orders.read',
  'cafe.orders.create_walk_in',
  'cafe.orders.accept',
  'cafe.orders.reject',
  'cafe.orders.prepare',
  'cafe.orders.mark_ready',
  'cafe.orders.complete',
]);
const digest = value => createHash('sha256').update(value, 'ascii').digest();
const reply = (status, data) => ({ status, data });

function createStaffPortalService(pool, { shared = false, checkCompromised = isCompromised } = {}) {
  let loginCount = 0;
  let passwordChangeCount = 0;

  async function transaction(work) {
    const db = await pool.connect();
    try {
      await db.query("BEGIN; SET LOCAL lock_timeout = '3s'; SET LOCAL statement_timeout = '5s'");
      const result = await work(db);
      await db.query('COMMIT');
      return result;
    } catch (error) {
      await db.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      db.release();
    }
  }

  async function authorized(db, token, grants = [], lock = false) {
    const session = await createStaffPortalRepository(db).current(digest(token), { lock });
    if (!session) return reply(401);
    const access = await createStaffRbacRepository(db).findOperationalAccess(session.id);
    if (!access) return reply(401);
    // Keep protected capabilities excluded independently of catalogue metadata.
    // Controlled stock corrections require an explicit DB assignment. They stay
    // outside the standard role editor and are never implied by stock.read.
    const permissions = access.permissions.filter(isSessionPermission);
    if (!grants.every(code => permissions.includes(code))) return reply(403);
    return reply(200, { ...session, roles: access.roles, permissions });
  }

  return {
    async login({ email, password }, previous) {
      if (loginCount >= 4) return reply(429);
      loginCount++;
      try {
        const account = await createStaffPortalRepository(pool, { shared }).credentials(email);
        const hash = account?.password_hash;
        const usable = usableHash.test(hash ?? '');
        const matched = await bcrypt.compare(password, usable ? hash : dummyHash);
        if (!usable || !matched) return reply(401);
        const token = randomBytes(32).toString('base64url');
        return await transaction(async db => {
          const established = await createStaffPortalRepository(db, { shared }).establish(account, digest(token), previous ? digest(previous) : null);
          if (!established) return reply(401);
          const result = await authorized(db, token);
          return result.status === 200 ? { ...result, token } : result;
        });
      } finally {
        loginCount--;
      }
    },

    identity(token) {
      return authorized(pool, token);
    },

    async changePassword(token, { currentPassword, newPassword, confirmation }) {
      if (passwordChangeCount >= 4) return reply(429);
      passwordChangeCount++;
      try {
        const sessionDigest = digest(token);
        const repository = createStaffPortalRepository(pool, { shared });
        const session = await repository.current(sessionDigest, { passwordChange: true });
        if (!session) return reply(401);
        const issue = passwordIssue(newPassword, confirmation);
        if (issue) return { status: 400, message: issue };
        const account = await repository.credentials(session.email.trim().toLowerCase());
        if (account?.id !== session.id || !usableHash.test(account.password_hash ?? '')) return reply(401);
        if (!await bcrypt.compare(currentPassword, account.password_hash)) {
          return { status: 400, message: 'The current password is incorrect.' };
        }
        if (await bcrypt.compare(newPassword, account.password_hash)) {
          return { status: 400, message: 'Choose a password different from your current password.' };
        }
        if (await checkCompromised(newPassword)) return { status: 400, message: compromisedMessage };
        const newHash = await bcrypt.hash(newPassword, 10);
        return await transaction(async db => {
          // Match management's lock order. Keep hashing and external I/O outside the transaction.
          await db.query('SELECT pg_advisory_xact_lock(46190,1)');
          if (shared) {
            const { rows: [gate] } = await db.query(`SELECT staff_api AND expanded_authorization AND expanded_writers AS allowed
              FROM public.fitpod_staff_activation WHERE singleton`);
            if (!gate?.allowed) return reply(503);
          } else {
            await db.query('LOCK TABLE public.roles, public.staff_roles IN SHARE MODE');
          }
          const locked = createStaffPortalRepository(db, { shared });
          if (!await locked.lockPasswordSubject(account.id)) return reply(401);
          const session = await locked.current(sessionDigest, { lock: true, passwordChange: true });
          if (session?.id !== account.id) return reply(401);
          return reply(await locked.changePassword(account.id, account.password_hash, newHash, sessionDigest) ? 204 : 401);
        });
      } finally {
        passwordChangeCount--;
      }
    },

    activity(token) {
      return transaction(async db => {
        const repository = createStaffPortalRepository(db);
        if (!await repository.current(digest(token), { lock: true }) || !await repository.extend(digest(token))) return reply(401);
        return authorized(db, token);
      });
    },

    async logout(token) {
      if (token) await createStaffPortalRepository(pool).revoke(digest(token));
      return reply(204);
    },

    async recipes(token) {
      const access = await authorized(pool, token, ['inventory.recipes.read']);
      if (access.status !== 200) return access;
      return recipes.loadRecipes(pool, access.data.permissions.includes('inventory.stock.read'));
    },

    createRecipe(token, body) {
      return transaction(async db => {
        if (shared) {
          await db.query('SELECT pg_advisory_xact_lock(46190,1)');
          const { rows: [gate] } = await db.query('SELECT staff_api AND expanded_authorization AS allowed FROM public.fitpod_staff_activation WHERE singleton');
          if (!gate?.allowed) return reply(503);
        }
        const access = await authorized(db, token, ['inventory.recipes.read', 'inventory.recipes.create'], true);
        if (access.status !== 200) return access;
        return recipes.createRecipe(db, body);
      });
    },

    async items(token) {
      const access = await authorized(pool, token, [menuRead]);
      return access.status === 200 ? reply(200, await createStaffMenuRepository(pool).items()) : access;
    },

    async categories(token) {
      const access = await authorized(pool, token, [categoryRead]);
      return access.status === 200 ? reply(200, await createStaffMenuRepository(pool).categories()) : access;
    },

    authorizeCafeOrder(token, permission) {
      if (permission !== undefined && !cafeOrderPermissions.has(permission)) return reply(403);
      return authorized(pool, token, permission ? [permission] : []);
    },

    setAvailability(token, request) {
      return transaction(async db => {
        // Keep grant changes ordered with this sensitive write.
        if (shared) {
          await db.query('SELECT pg_advisory_xact_lock(46190,1)');
          const { rows: [gate] } = await db.query('SELECT staff_api AND expanded_authorization AS allowed FROM public.fitpod_staff_activation WHERE singleton');
          if (!gate?.allowed) return reply(503);
        } else {
          await db.query('LOCK TABLE public.roles, public.staff_roles, public.permissions, public.role_permissions IN SHARE MODE');
        }
        const access = await authorized(db, token, [menuRead, categoryRead, availabilityWrite], true);
        if (access.status !== 200) return access;
        return createStaffMenuRepository(db).setAvailability({ ...request, actor: access.data.id, shared });
      });
    },
  };
}

module.exports = { createStaffPortalService };
