'use strict';

const { spawn } = require('node:child_process');
const { join } = require('node:path');

const nodemon = require.resolve('nodemon/bin/nodemon.js');
const child = spawn(process.execPath, [nodemon, 'src/server.js', '--local-development', ...process.argv.slice(2)], { cwd: join(__dirname, '..'), env: process.env, stdio: 'inherit', windowsHide: false });
child.once('exit', (code, signal) => process.exitCode = signal ? 1 : (code ?? 1));
child.once('error', error => { console.error('Unable to start nodemon.', error.message); process.exitCode = 1; });
