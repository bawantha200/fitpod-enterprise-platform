const { Pool } = require("pg");
const { databasePoolOptions } = require("./databasePoolOptions");
const { attachPoolErrorHandler } = require('./databaseLifecycle');

const production = process.env.NODE_ENV === 'production';
const restricted = production || Boolean(process.env.FITPOD_BOOKING_DATABASE_URL || process.env.FITPOD_BOOKING_PUBLISHER_DATABASE_URL);
const qualification = ['qualification', 'release-qualification'].includes(process.env.FITPOD_SHARED_DATABASE_TARGET);
const pool = new Pool({
  ...databasePoolOptions(process.env.DATABASE_URL),
  ...(restricted && { Client: require('./boundClient').BoundClient, enableChannelBinding: true }),
  // Both shared logins have an eight-connection limit. Leave room for overlapping instances.
  ...(qualification || production ? { max: 4 } : {}),
});

pool.on("connect", () => {
    console.log("Connected to Neon PostgreSQL");
});

attachPoolErrorHandler(pool, 'Shared');

module.exports = pool;
