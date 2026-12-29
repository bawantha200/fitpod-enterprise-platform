const { Pool } = require("pg");
const { databasePoolOptions } = require("./databasePoolOptions");
const { attachPoolErrorHandler } = require('./databaseLifecycle');

const restricted = Boolean(process.env.FITPOD_BOOKING_DATABASE_URL || process.env.FITPOD_BOOKING_PUBLISHER_DATABASE_URL);
const pool = new Pool({
  ...databasePoolOptions(process.env.DATABASE_URL),
  ...(restricted && { Client: require('./boundClient').BoundClient, enableChannelBinding: true }),
});

pool.on("connect", () => {
    console.log("Connected to Neon PostgreSQL");
});

attachPoolErrorHandler(pool, 'Shared');

module.exports = pool;
