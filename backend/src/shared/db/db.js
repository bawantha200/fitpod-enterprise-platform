const { Pool } = require("pg");
const { databasePoolOptions } = require("./databasePoolOptions");
const { attachPoolErrorHandler } = require('./databaseLifecycle');

const pool = new Pool(databasePoolOptions(process.env.DATABASE_URL));

pool.on("connect", () => {
    console.log("Connected to Neon PostgreSQL");
});

attachPoolErrorHandler(pool, 'Shared');

module.exports = pool;
