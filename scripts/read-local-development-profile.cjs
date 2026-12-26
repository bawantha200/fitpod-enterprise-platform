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

function readLocalDevelopmentProfile({ env = process.env, file = profilePath(env) } = {}) {
  let config;
  if (fs.existsSync(file)) {
    try { config = JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch { throw new Error(`The local development profile is invalid: ${file}`); }
  }
  const selected = typeof env.FITPOD_LOCAL_PROFILE === 'string' && env.FITPOD_LOCAL_PROFILE.trim()
    ? env.FITPOD_LOCAL_PROFILE.trim() : config?.selectedProfile;
  if (selected !== 'usb') return { selectedProfile: selected || null, file, usb: false };
  if (config?.selectedProfile !== 'usb' && !env.FITPOD_LOCAL_PROFILE) {
    throw new Error(`The selected USB development profile is unavailable: ${file}`);
  }
  return { selectedProfile: 'usb', file, usb: true, bundlePath: config?.bundlePath || null };
}

module.exports = { profilePath, readLocalDevelopmentProfile };
