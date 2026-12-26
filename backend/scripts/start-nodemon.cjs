'use strict';

const { spawn } = require('node:child_process');
const { join } = require('node:path');

const nodemon = join(__dirname, '..', 'node_modules', '.bin', process.platform === 'win32' ? 'nodemon.cmd' : 'nodemon');
const child = spawn(nodemon, ['src/server.js', '--local-development'], { cwd: join(__dirname, '..'), env: process.env, stdio: 'inherit', windowsHide: false });
child.once('exit', (code, signal) => process.exitCode = signal ? 1 : (code ?? 1));
child.once('error', error => { console.error('Unable to start nodemon.', error.message); process.exitCode = 1; });
