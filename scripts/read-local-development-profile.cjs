'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function profilePath(env = process.env) {
  if (env.FITPOD_LOCAL_PROFILE_FILE) return path.resolve(env.FITPOD_LOCAL_PROFILE_FILE);
  if (process.platform === 'win32' && env.LOCALAPPDATA) {
    return path.join(env.LOCALAPPDATA, 'FitPod', 'development', 'startup.json');
  }
  return path.join(env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'fitpod', 'development', 'startup.json');
}

function readLocalDevelopmentProfile({ env = process.env, file = profilePath(env), override } = {}) {
  let config;
  if (fs.existsSync(file)) {
    try { config = JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch { throw new Error(`The local development profile is invalid: ${file}`); }
  }
  const selected = override || env.FITPOD_LOCAL_PROFILE?.trim() || config?.selectedProfile || null;
  if (selected !== null && !['usb', 'lan', 'lan-secure'].includes(selected)) {
    throw new Error('Choose the usb, lan or lan-secure development profile.');
  }
  if (selected && env.NODE_ENV === 'production') {
    throw new Error('Local development profiles require a development environment.');
  }
  return {
    selectedProfile: selected, file, usb: selected === 'usb', lan: selected === 'lan' || selected === 'lan-secure',
    simpleLan: selected === 'lan',
    bundlePath: config?.bundlePath || null,
  };
}

module.exports = { profilePath, readLocalDevelopmentProfile };
