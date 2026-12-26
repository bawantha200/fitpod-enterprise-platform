const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { rootCertificates } = require('node:tls');
const { X509Certificate } = require('node:crypto');
const { XML } = require('expo/config-plugins');
const withUsbDebugTrust = require('../plugins/withUsbDebugTrust');
const { resolveApiBaseUrl } = require('../src/config/apiUrl.cjs');

test('USB debug trust requires opt-in and isolates the API CA from Metro and release', async t => {
  const previous = process.env.FITPOD_ANDROID_DEBUG_CA_FILE;
  t.after(() => {
    if (previous === undefined) delete process.env.FITPOD_ANDROID_DEBUG_CA_FILE;
    else process.env.FITPOD_ANDROID_DEBUG_CA_FILE = previous;
  });
  delete process.env.FITPOD_ANDROID_DEBUG_CA_FILE;
  assert.deepEqual(withUsbDebugTrust({}), {});
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'fitpod-usb-test-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const src = path.join(root, 'app', 'src');
  const debug = path.join(src, 'debug');
  await fs.mkdir(debug, { recursive: true });
  const manifest = path.join(debug, 'AndroidManifest.xml');
  await fs.writeFile(manifest, '<manifest xmlns:android="http://schemas.android.com/apk/res/android"><application android:label="fixture"/></manifest>');
  const file = path.join(root, 'fixture.pem');
  process.env.FITPOD_ANDROID_DEBUG_CA_FILE = file;
  const run = () => withUsbDebugTrust({}).mods.android.dangerous({
    modRequest: { platformProjectRoot: root, platform: 'android', modName: 'dangerous' },
  });
  await fs.writeFile(file, 'invalid input');
  await assert.rejects(run, /public development CA/);
  const ca = rootCertificates.map(pem => new X509Certificate(pem)).find(cert =>
    cert.ca && Date.parse(cert.validFrom) <= Date.now() && Date.parse(cert.validTo) > Date.now());
  await fs.writeFile(file, ca.toString());
  await run();
  await run();
  assert.deepEqual(await fs.readdir(src), ['debug']);
  const attributes = (await XML.readXMLAsync({ path: manifest })).manifest.application[0].$;
  assert.equal(attributes['android:label'], 'fixture');
  assert.equal(attributes['android:networkSecurityConfig'], '@xml/fitpod_usb_security');
  const policy = await XML.readXMLAsync({ path: path.join(debug, 'res/xml/fitpod_usb_security.xml') });
  const [api, metro] = policy['network-security-config']['domain-config'];
  assert.deepEqual(api.domain, ['127.0.0.1']);
  assert.equal(api.$.cleartextTrafficPermitted, 'false');
  assert.equal(api['trust-anchors'][0].certificates[0].$.src, '@raw/fitpod_usb_ca');
  assert.deepEqual(metro.domain, ['localhost']);
  assert.equal(metro.$.cleartextTrafficPermitted, 'true');
  assert.equal(await fs.readFile(path.join(debug, 'res/raw/fitpod_usb_ca.pem'), 'utf8'), ca.toString());
  const configuredUrl = 'https://127.0.0.1:5105/api';
  assert.equal(resolveApiBaseUrl({ configuredUrl, platform: 'android' }), configuredUrl);
  assert.throws(() => resolveApiBaseUrl({ configuredUrl: 'http://127.0.0.1:5105/api', platform: 'android' }));
});
