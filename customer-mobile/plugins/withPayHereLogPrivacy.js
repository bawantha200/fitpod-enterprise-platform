const { withDangerousMod } = require('expo/config-plugins');
const { readFile, writeFile } = require('node:fs/promises');
const { join } = require('node:path');

const upstreamLog = 'Log.d("PayHere", msg);';
const privacyComment = '// Payment requests and provider responses can contain private customer data.';

function disablePaymentLogging(source) {
  if (!source.includes(upstreamLog) && source.includes(privacyComment)) return source;
  if (source.split(upstreamLog).length !== 2) throw new Error('Review PayHere Android logging after the SDK update.');
  return source.replace(upstreamLog, privacyComment);
}

module.exports = function withPayHereLogPrivacy(config) {
  return withDangerousMod(config, ['android', async config => {
    const pkg = require.resolve('@payhere/payhere-mobilesdk-reactnative/package.json', { paths: [config.modRequest.projectRoot] });
    const file = join(pkg, '..', 'android', 'src', 'main', 'java', 'lk', 'payhere', 'PayhereOfficialModule.java');
    const source = await readFile(file, 'utf8');
    const patched = disablePaymentLogging(source);
    if (source !== patched) await writeFile(file, patched);
    return config;
  }]);
};

module.exports.disablePaymentLogging = disablePaymentLogging;
