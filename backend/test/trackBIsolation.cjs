const Module = require("node:module");
const net = require("node:net");

// Load first. Refuse to run if another preload initialized a backend module.
const appRoot = require("node:path").resolve(__dirname, "../src") + require("node:path").sep;
if (Object.keys(require.cache).some(filename => filename.startsWith(appRoot))) {
  throw new Error("Track B isolation must load before the backend.");
}

for (const name of Object.keys(process.env)) {
  if (/^(DATABASE|TEST_DATABASE|FITPOD_BOOKING_|FITPOD_SHARED_STAFF_|PG|DOTENV|GOOGLE_|FACEBOOK_|NEON_|BETTER_AUTH_|JWT_|PAYHERE_|EXPO_PUBLIC_|PUBLIC_BASE_URL$|DIRECT_SOCIAL_AUTH_ENABLED$)/i.test(name)) {
    delete process.env[name];
  }
}
process.env.JWT_SECRET = "synthetic-track-b-session-signing-key";
process.env.NODE_ENV = "test";

const fail = () => { throw new Error("Track B isolation blocked a database, config, job, or network operation."); };
process.loadEnvFile = fail;
const dbPath = require.resolve("../src/shared/db/db");
const bookingPath = require.resolve("../src/shared/db/bookingPools");
const blockedPool = Object.freeze({ query: fail, connect: fail });
let bookingRead = fail;
const bookingMock = Object.freeze({ query: (...args) => bookingRead(...args), connect: fail });
const restrictedPools = Object.freeze({
  getPublisherPool: () => blockedPool, getBookingPool: () => bookingMock, connectCafe: fail,
});
const serverPath = require.resolve("../src/server");
const sharedStaffPortalPath = require.resolve("../src/config/sharedStaffPortal");
const bookingPoolsPath = require.resolve("../src/shared/db/bookingPools");
class BlockedStaffPool {
  constructor() {
    fail();
  }
}
const blockedPg = Object.freeze({ Pool: BlockedStaffPool, Client: BlockedStaffPool });
let fakePool = {};
const dbMock = {
  query: (...args) => (fakePool.query || fail)(...args),
  connect: (...args) => (fakePool.connect || fail)(...args),
};
const load = Module._load;
Module._load = function (request, parent, isMain) {
  // Let the real Staff mount inspect its closed gates without loading a database driver.
  if (request === "pg" && [sharedStaffPortalPath, bookingPoolsPath].includes(parent?.filename)) return blockedPg;
  if (/^(?:pg|dotenv|node-cron)(?:$|[/-])/.test(request)) return fail();
  if (parent && /(?:^|[\\/])(?:db|server|bookingPools)(?:\.js)?$/.test(request)) {
    const resolved = Module._resolveFilename(request, parent, isMain);
    if (resolved === bookingPath) return restrictedPools;
    if (resolved === dbPath) return dbMock;
    if (resolved === serverPath) return fail();
  }
  return load.apply(this, arguments);
};

const allowedPorts = new Set();
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (options, ...args) {
  const target = Array.isArray(options) ? options[0] : options;
  if (target?.host !== "127.0.0.1" || !allowedPorts.has(Number(target.port))) return fail();
  return connect.call(this, options, ...args);
};

const fetchImpl = globalThis.fetch;
globalThis.fetch = async (input, options) => {
  const url = new URL(input);
  if (url.protocol !== "http:" || url.hostname !== "127.0.0.1" || !allowedPorts.has(Number(url.port))) {
    return fail();
  }
  return fetchImpl(url, { ...options, redirect: "error" });
};

module.exports = {
  setBookingRead: read => { bookingRead = read || fail; },
  setFakePool: pool => { fakePool = pool; },
  allowPort: port => { allowedPorts.add(port); },
  revokePort: port => { allowedPorts.delete(port); },
};
