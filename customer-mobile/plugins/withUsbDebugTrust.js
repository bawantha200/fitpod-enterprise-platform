const { withDangerousMod, XML } = require('expo/config-plugins');
const { X509Certificate } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');

// Android XML accepts literal domains, not a changing RFC 1918 range or ports.
// The debug provider checks the destination before OkHttp opens a connection.
const simplePolicy = `<network-security-config>
  <base-config cleartextTrafficPermitted="true">
    <trust-anchors><certificates src="system"/></trust-anchors>
  </base-config>
</network-security-config>
`;

// Android trust is scoped by host. Keep HTTP Metro on localhost and the
// HTTPS-only API on the numeric loopback address.
const security = `<network-security-config>
  <base-config cleartextTrafficPermitted="false">
    <trust-anchors><certificates src="system"/></trust-anchors>
  </base-config>
  <domain-config cleartextTrafficPermitted="false">
    <domain>127.0.0.1</domain>
    <trust-anchors><certificates src="@raw/fitpod_usb_ca"/></trust-anchors>
  </domain-config>
  <domain-config cleartextTrafficPermitted="true">
    <domain>localhost</domain>
  </domain-config>
</network-security-config>
`;

async function readRoots(file, lan) {
  const pem = (await fs.readFile(file, 'utf8')).trim();
  const blocks = pem.match(/-----BEGIN CERTIFICATE-----[A-Za-z0-9+/=\r\n]+-----END CERTIFICATE-----/g);
  if (!blocks || blocks.join('').replace(/\s/g, '') !== pem.replace(/\s/g, '')) {
    throw new Error('Expected public development CA certificates only.');
  }
  return blocks.map(block => {
    const ca = new X509Certificate(block);
    if (!ca.ca || Date.parse(ca.validFrom) > Date.now() || Date.parse(ca.validTo) <= Date.now()) {
      throw new Error('Expected a currently valid development CA.');
    }
    if (lan && (!/^CN=FitPod LAN Development CA [a-f0-9]{32}$/.test(ca.subject) ||
        !ca.checkIssued(ca) || !ca.verify(ca.publicKey))) {
      throw new Error('Expected an approved FitPod LAN development CA.');
    }
    return ca.toString();
  }).join('');
}

module.exports = function withUsbDebugTrust(config) {
  const simple = process.env.FITPOD_SIMPLE_LAN_DEBUG === 'true';
  const shared = !simple && process.env.FITPOD_SHARED_DEBUG === 'true';
  const profile = process.env.EAS_BUILD_PROFILE;
  if (profile && !['development', 'development-secure'].includes(profile)) return config;
  if (simple && (profile === 'development-secure' || (!profile && process.env.NODE_ENV === 'production'))) {
    throw new Error('Simple LAN requires an Android development build.');
  }
  const caPath = process.env.FITPOD_ANDROID_DEBUG_CA_FILE;
  const lanPath = process.env.FITPOD_ANDROID_LAN_CA_FILE;
  if (shared && (!caPath || !lanPath)) {
    throw new Error('The shared development APK requires approved USB and LAN public CA files.');
  }
  if (!simple && !caPath) return config;
  return withDangerousMod(config, ['android', async mod => {
    const usb = simple ? null : await readRoots(caPath, false);
    const lan = shared ? await readRoots(lanPath, true) : null;
    const debug = path.join(mod.modRequest.platformProjectRoot, 'app', 'src', 'debug');
    const manifestPath = path.join(debug, 'AndroidManifest.xml');
    const xml = await XML.readXMLAsync({ path: manifestPath });
    const application = xml.manifest.application[0];
    const attributes = application.$ ??= {};
    const policyName = simple ? 'fitpod_simple_lan_security' : 'fitpod_usb_security';
    const resource = '@xml/' + policyName;
    if (attributes['android:networkSecurityConfig'] && attributes['android:networkSecurityConfig'] !== resource) {
      throw new Error('Use a clean Android prebuild for the selected debug network policy.');
    }
    attributes['android:networkSecurityConfig'] = resource;
    const resources = path.join(debug, 'res');
    await fs.mkdir(path.join(resources, 'xml'), { recursive: true });
    if (usb) {
      await fs.mkdir(path.join(resources, 'raw'), { recursive: true });
      await fs.writeFile(path.join(resources, 'raw', 'fitpod_usb_ca.pem'), usb);
    }
    let policy = simple ? simplePolicy : security;
    if (lan) {
      // Android domain rules cannot match a changing IPv4 subnet. The debug
      // provider checks the actual peer against these roots on every LAN call.
      policy = security.replace('<certificates src="system"/>',
        '<certificates src="system"/><certificates src="@raw/fitpod_lan_ca"/>');
      await fs.writeFile(path.join(resources, 'raw', 'fitpod_lan_ca.pem'), lan);
    }
    if (simple || lan) {
      attributes['android:usesCleartextTraffic'] = simple ? 'true' : 'false';
      const name = 'com.fitpod.debug.LanTrustProvider';
      application.provider ??= [];
      if (!application.provider.some(item => item.$?.['android:name'] === name)) {
        application.provider.push({ $: {
          'android:name': name,
          'android:authorities': '${applicationId}.fitpod.lan',
          'android:exported': 'false',
          'android:initOrder': '1000',
        } });
      }
      const java = path.join(debug, 'java', 'com', 'fitpod', 'debug');
      await fs.mkdir(java, { recursive: true });
      await fs.copyFile(path.join(__dirname, 'LanTrustProvider.kt'), path.join(java, 'LanTrustProvider.kt'));
    }
    await fs.writeFile(path.join(resources, 'xml', policyName + '.xml'), policy);
    await XML.writeXMLAsync({ path: manifestPath, xml });
    return mod;
  }]);
};
