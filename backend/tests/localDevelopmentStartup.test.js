const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { readLocalDevelopmentProfile } = require('../../scripts/read-local-development-profile.cjs');

test('local profile selection is explicit and never chooses a newest file', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fitpod-profile-'));
  try {
    fs.writeFileSync(path.join(root, 'runtime-newest.clixml'), 'not a profile');
    const file = path.join(root, 'startup.json');
    fs.writeFileSync(file, JSON.stringify({ version: 1, selectedProfile: 'usb', bundlePath: path.join(root, 'approved.clixml') }));
    const profile = readLocalDevelopmentProfile({ file, env: {} });
    assert.equal(profile.usb, true);
    assert.equal(profile.bundlePath, path.join(root, 'approved.clixml'));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('invalid local profile fails closed', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fitpod-profile-'));
  const file = path.join(root, 'startup.json');
  try {
    fs.writeFileSync(file, '{invalid');
    assert.throws(() => readLocalDevelopmentProfile({ file, env: {} }), /profile is invalid/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('development launchers cannot recurse through npm', () => {
  const backendPackage = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json')));
  const launcher = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'start-usb-development.ps1'), 'utf8');
  assert.doesNotMatch(backendPackage.scripts.dev, /npm\s+(?:run|start)/i);
  assert.doesNotMatch(launcher, /npm\.cmd\s+run\s+dev/i);
  assert.match(launcher, /nodemon\.cmd/);
});
