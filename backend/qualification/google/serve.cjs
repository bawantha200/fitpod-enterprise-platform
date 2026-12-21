const Module = require("node:module");
const net = require("node:net");

const block = () => { throw new Error("Track B.4.2 blocked a nonqualification operation."); };
for (const name of Object.keys(process.env)) {
  if (/^(DATABASE|PG|DOTENV|GOOGLE_|FACEBOOK_|NEON_|BETTER_AUTH_|JWT_|PAYHERE_|EXPO_PUBLIC_|PUBLIC_BASE_URL$|DIRECT_SOCIAL_AUTH_ENABLED$|NODE_TLS_REJECT_UNAUTHORIZED$|NODE_USE_ENV_PROXY$|HTTPS?_PROXY$|ALL_PROXY$)/i.test(name)) {
    delete process.env[name];
  }
}
process.loadEnvFile = block;
const blocked = new Set(["app.js", "server.js", "shared/db/db.js", "modules/customer-identity/routes/authRoutes.js"]
  .map(path => require.resolve(`../../src/${path}`)));
if (Object.keys(require.cache).some(path => blocked.has(path))) block();
const load = Module._load;
Module._load = function (request, parent, isMain) {
  if (/^(?:pg|dotenv|node-cron)(?:$|[/-])/.test(request)) return block();
  if (parent && /(?:^|[\\/])(?:app|db|server|authRoutes)(?:\.js)?$/.test(request) &&
      blocked.has(Module._resolveFilename(request, parent, isMain))) return block();
  return load.apply(this, arguments);
};

const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (options, ...args) {
  const target = Array.isArray(options) ? options[0] : options;
  if (target?.host !== "www.googleapis.com" || Number(target.port) !== 443) return block();
  return connect.call(this, options, ...args);
};
const approvedFetch = globalThis.fetch;
globalThis.fetch = block;

const { HOST, PORT, KEY_URL, createGoogleQualificationApp, readConfig } = require("./app.cjs");
try {
  const config = readConfig(process.env);
  const app = createGoogleQualificationApp({
    config,
    fetchJwks(url, options) {
      if (String(url) !== KEY_URL) return block();
      return approvedFetch(KEY_URL, { method: "GET", redirect: "error", signal: options.signal });
    },
    record(event, evidence) { console.info(event, JSON.stringify(evidence)); },
  });
  const server = app.listen(PORT, HOST, () => console.info(`Google qualification listening on http://${HOST}:${PORT}`));
  server.on("error", () => { console.error("The qualification listener could not start."); process.exitCode = 1; });
  server.requestTimeout = 12_000;
  server.headersTimeout = 10_000;
} catch {
  console.error("Qualification configuration is missing or invalid. Follow the Track B.4.2 local runbook.");
  process.exitCode = 1;
}
