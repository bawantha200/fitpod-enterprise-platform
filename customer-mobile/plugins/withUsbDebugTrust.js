const { withDangerousMod, XML } = require('expo/config-plugins');
const { X509Certificate } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');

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

module.exports = function withUsbDebugTrust(config) {
  const caPath = process.env.FITPOD_ANDROID_DEBUG_CA_FILE;
  if (!caPath) return config;
  return withDangerousMod(config, ['android', async mod => {
    const pem = (await fs.readFile(caPath, 'utf8')).trim();
    if (!/^-----BEGIN CERTIFICATE-----[A-Za-z0-9+/=\r\n]+-----END CERTIFICATE-----$/.test(pem)) {
      throw new Error('Expected one public development CA certificate.');
    }
    const ca = new X509Certificate(pem);
    if (!ca.ca || Date.parse(ca.validFrom) > Date.now() || Date.parse(ca.validTo) <= Date.now()) {
      throw new Error('Expected a currently valid development CA.');
    }
    const debug = path.join(mod.modRequest.platformProjectRoot, 'app', 'src', 'debug');
    const manifestPath = path.join(debug, 'AndroidManifest.xml');
    const xml = await XML.readXMLAsync({ path: manifestPath });
    const application = xml.manifest.application[0];
    const attributes = application.$ ??= {};
    const resource = '@xml/fitpod_usb_security';
    if (attributes['android:networkSecurityConfig'] && attributes['android:networkSecurityConfig'] !== resource) {
      throw new Error('Review the existing debug network security configuration before enabling USB.');
    }
    attributes['android:networkSecurityConfig'] = resource;
    const resources = path.join(debug, 'res');
    await fs.mkdir(path.join(resources, 'raw'), { recursive: true });
    await fs.mkdir(path.join(resources, 'xml'), { recursive: true });
    await fs.writeFile(path.join(resources, 'raw', 'fitpod_usb_ca.pem'), ca.toString());
    await fs.writeFile(path.join(resources, 'xml', 'fitpod_usb_security.xml'), security);
    await XML.writeXMLAsync({ path: manifestPath, xml });
    return mod;
  }]);
};
