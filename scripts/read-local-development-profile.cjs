'use strict';

const { existsSync, readFileSync } = require('node:fs');
const { resolve } = require('node:path');

function readLocalDevelopmentProfile({ env = process.env, file = env.FITPOD_LOCAL_PROFILE_FILE, override } = {}) {
  let config;
  if (file && !override && !env.FITPOD_LOCAL_PROFILE?.trim() && existsSync(resolve(file))) {
    try { config = JSON.parse(readFileSync(resolve(file), 'utf8')); }
    catch { throw new Error('The explicit local development profile is invalid.'); }
  }
  const selected = override || env.FITPOD_LOCAL_PROFILE?.trim() || config?.selectedProfile || null;
  if (selected !== null && !['usb', 'lan', 'lan-secure'].includes(selected)) {
    throw new Error('Choose the usb, lan or lan-secure development profile.');
  }
  if (selected && env.NODE_ENV === 'production') {
    throw new Error('Local development profiles require a development environment.');
  }
  return {
    selectedProfile: selected, usb: selected === 'usb', lan: selected === 'lan' || selected === 'lan-secure',
    simpleLan: selected === 'lan',
  };
}

module.exports = { readLocalDevelopmentProfile };
