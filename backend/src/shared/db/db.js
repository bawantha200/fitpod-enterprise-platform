const { Pool } = require("pg");
const { databasePoolOptions } = require("./databasePoolOptions");
const { attachPoolErrorHandler } = require('./databaseLifecycle');

const BoundClient = require('./boundClient');

const pool = new Pool({
    ...databasePoolOptions(process.env.DATABASE_URL),
    Client: BoundClient,
    enableChannelBinding: true,
});

pool.on("connect", () => {
    console.log("Connected to Neon PostgreSQL");
});

attachPoolErrorHandler(pool, 'Shared');

module.exports = pool;
