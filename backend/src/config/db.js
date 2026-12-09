const { Pool } = require("pg");
const { databasePoolOptions } = require("./databasePoolOptions");

const pool = new Pool(databasePoolOptions(process.env.DATABASE_URL));

pool.on("connect", () => {
    console.log("Connected to Neon PostgreSQL");
});

pool.on("error", (err) => {
    console.error("Unexpected database connection error", { code: err.code });
});

module.exports = pool;
