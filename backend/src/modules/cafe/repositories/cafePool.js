'use strict';

const { connectCafe } = require('../../../shared/db/bookingPools');

async function query(...args) {
  const client = await connectCafe();
  try { return await client.query(...args); }
  finally { client.release(); }
}
module.exports = { connect:connectCafe, query };
