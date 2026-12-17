const { createInterface } = require('node:readline/promises');
const { Writable } = require('node:stream');
const { databasePoolOptions } = require('../src/config/databasePoolOptions');
const { provisionStaff, validateStaffProvisioning, StaffProvisioningError } = require('../src/services/staffProvisioning');

function createStaffPrompt(input, output) {
  if (!input.isTTY || !output.isTTY || typeof input.setRawMode !== 'function') {
    throw new StaffProvisioningError('Run provisioning in an interactive terminal.');
  }

  let hidden = false;
  const terminal = new Writable({
    write(chunk, encoding, callback) {
      output.write(chunk, encoding, callback);
    },
  });
  // Suppress echo before it enters the writable queue, including under backpressure.
  const write = terminal.write.bind(terminal);
  terminal.write = (chunk, encoding, callback) => {
    if (!hidden) return write(chunk, encoding, callback);
    const complete = typeof encoding === 'function' ? encoding : callback;
    complete?.();
    return true;
  };
  Object.defineProperty(terminal, 'columns', { get: () => output.columns });
  const reader = createInterface({ input, output: terminal, terminal: true, historySize: 0 });
  const controller = new AbortController();
  reader.on('SIGINT', () => controller.abort());
  reader.on('close', () => controller.abort());
  return {
    async ask(question, secret = false) {
      hidden = secret;
      if (secret) output.write(question);
      try {
        return await reader.question(secret ? '' : question, { signal: controller.signal });
      } finally {
        hidden = false;
        if (secret) output.write('\n');
      }
    },
    close: () => reader.close(),
  };
}

function verifyTarget(env) {
  const target = new URL(databasePoolOptions(env.DATABASE_URL).connectionString);
  const database = decodeURIComponent(target.pathname.slice(1));
  if (!target.hostname.endsWith('.neon.tech') || target.hostname !== env.FITPOD_AUTH_DB_HOST
    || !/^[A-Za-z0-9_-]+$/.test(database) || database !== env.FITPOD_AUTH_DB_NAME) {
    throw new StaffProvisioningError('Set and verify FITPOD_AUTH_DB_HOST and FITPOD_AUTH_DB_NAME for the approved Neon target.');
  }
  return `${target.hostname}/${database}`;
}

function readRoleCompatibility(value) {
  if (value === undefined || value === 'false') return false;
  if (value === 'true') return true;
  throw new StaffProvisioningError('FITPOD_STAFF_ROLE_COMPATIBILITY must be true or false.');
}

async function main() {
  if (process.argv.length !== 2) throw new StaffProvisioningError('Do not pass account fields or passwords on the command line.');
  require('dotenv').config({ quiet: true });
  const target = verifyTarget(process.env);
  const roleCompatibility = readRoleCompatibility(process.env.FITPOD_STAFF_ROLE_COMPATIBILITY);
  const prompt = createStaffPrompt(process.stdin, process.stdout);
  let pool;
  try {
    const input = {
      role: (await prompt.ask('Role (ADMIN or CAFE_STAFF): ')).trim(),
      name: await prompt.ask('Display name: '),
      email: await prompt.ask('Email: '),
      employeeCode: await prompt.ask('Employee code: '),
      phone: await prompt.ask('Phone (optional): '),
      joinedDate: await prompt.ask('Joined date (YYYY-MM-DD, optional): '),
      password: await prompt.ask('Password: ', true),
      confirmPassword: await prompt.ask('Confirm password: ', true),
    };
    const account = await validateStaffProvisioning(input);
    process.stdout.write(`\nTarget: ${target}\nAccount: ${account.name} | ${account.email} | ${account.role} | ${account.employeeCode}\n`);
    if (await prompt.ask('Type CREATE to provision this staff account: ') !== 'CREATE') {
      process.stdout.write('Provisioning cancelled.\n');
      return;
    }
    prompt.close();
    pool = require('../src/config/db');
    // The CLI verifies an operator-controlled database target, not an authenticated actor.
    const result = await provisionStaff(pool, input, { roleCompatibility });
    process.stdout.write(`Created ${result.role} staff account ${result.id}.\n`);
  } finally {
    prompt.close();
    if (pool) await pool.end();
  }
}

if (require.main === module) {
  main().catch(error => {
    const message = error instanceof StaffProvisioningError ? error.message
      : error.name === 'AbortError' ? 'Provisioning cancelled.' : 'Staff provisioning could not be confirmed.';
    process.stderr.write(`${message}\n`);
    process.exitCode = 1;
  });
}

module.exports = { createStaffPrompt, verifyTarget, readRoleCompatibility };
