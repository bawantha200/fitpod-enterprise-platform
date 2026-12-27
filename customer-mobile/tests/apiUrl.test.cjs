const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeApiUrl, resolveApiBaseUrl } = require('../src/config/apiUrl.cjs');
const { load } = require('./helpers/groupBookingApiRender');

test('Expo Web skips native source lookup and keeps HTTPS even with a LAN profile in the environment', t => {
  const previous = { ...process.env };
  const dev = global.__DEV__;
  t.after(() => {
    for (const key of ['EXPO_PUBLIC_FITPOD_PROFILE', 'EXPO_PUBLIC_API_URL']) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
    if (dev === undefined) delete global.__DEV__;
    else global.__DEV__ = dev;
  });
  global.__DEV__ = true;
  process.env.EXPO_PUBLIC_FITPOD_PROFILE = 'lan';
  delete process.env.EXPO_PUBLIC_API_URL;
  const web = { Platform: { OS: 'web' } };
  const config = native => load('config/api.js', { 'react-native': native });
  assert.equal(config(web).API_BASE_URL, 'https://localhost:5001/api');
  Object.defineProperty(web, 'TurboModuleRegistry', { get() { assert.fail('Web accessed native modules'); } });
  assert.equal(config(web).LAN_DEVELOPMENT, false);
  process.env.EXPO_PUBLIC_API_URL = 'http://192.168.1.5:5105/api';
  assert.throws(() => config(web), /must use HTTPS/);
  const android = { Platform: { OS: 'android' }, TurboModuleRegistry: { get(name) {
    assert.equal(name, 'SourceCode');
    return { getConstants: () => ({ scriptURL: 'http://192.168.1.5:8098/index.bundle?platform=android' }) };
  } } };
  assert.equal(config(android).API_BASE_URL, process.env.EXPO_PUBLIC_API_URL);
  assert.throws(() => config({ Platform: android.Platform }), /LAN QR code/);
  global.__DEV__ = false;
  assert.throws(() => config(android), /LAN QR code/);
});

test('Secure LAN requires a matching Android development bundle and the fixed HTTPS API port', () => {
  const options = {
    profile: 'lan-secure', dev: true, platform: 'android', allowInsecureDevLan: 'true',
    configuredUrl: 'https://192.168.2.34:5105/api',
    scriptUrl: 'https://192.168.2.34:8098/index.bundle?platform=android&dev=true',
  };
  assert.equal(resolveApiBaseUrl(options), options.configuredUrl);
  for (const override of [
    { dev: false }, { platform: 'web' }, { platform: 'ios' }, { scriptUrl: undefined },
    { configuredUrl: undefined }, { configuredUrl: 'http://192.168.2.34:5105/api' },
    { configuredUrl: 'https://192.168.2.35:5105/api' }, { configuredUrl: 'https://192.168.2.34:5106/api' },
    { configuredUrl: 'https://192.168.2.34:5105/api?next=https://example.invalid' },
  ]) assert.throws(() => resolveApiBaseUrl({ ...options, ...override }));
  for (const authority of ['127.0.0.1:8098', '8.8.8.8:8098', '192.168.2.34:8099', '192.168.2.34:08098',
    '192.168.2.034:8098', '192.168.2.999:8098', 'user@192.168.2.34:8098', 'example.invalid:8098']) {
    assert.throws(() => resolveApiBaseUrl({ ...options, scriptUrl: `https://${authority}/index.bundle` }));
  }
  assert.throws(() => resolveApiBaseUrl({ ...options, scriptUrl: options.scriptUrl.replace('https:', 'http:') }));
});

test('Simple LAN accepts only the matching private HTTP Metro and API pair on Android debug', () => {
  for (const host of ['10.1.2.3', '172.16.3.4', '192.168.2.34']) {
    const options = {
      profile: 'lan', dev: true, platform: 'android',
      configuredUrl: `http://${host}:5105/api`,
      scriptUrl: `http://${host}:8098/index.bundle?platform=android&dev=true`,
    };
    assert.equal(resolveApiBaseUrl(options), options.configuredUrl);
    for (const changes of [
      { dev: false }, { platform: 'web' }, { platform: 'ios' }, { profile: 'lan-secure' },
      { configuredUrl: 'http://10.10.10.10:5105/api' }, { configuredUrl: `http://${host}:5106/api` },
      { scriptUrl: `http://${host}:8099/index.bundle` }, { scriptUrl: undefined },
    ]) assert.throws(() => resolveApiBaseUrl({ ...options, ...changes }));
  }
  for (const host of ['8.8.8.8', '127.0.0.1', 'localhost', '10.10.1.001', 'user@10.1.1.1', '172.32.1.1']) {
    assert.throws(() => resolveApiBaseUrl({
      profile: 'lan', dev: true, platform: 'android',
      configuredUrl: `http://${host}:5105/api`, scriptUrl: `http://${host}:8098/index.bundle`,
    }));
  }
});

test('Expo Web defaults to the secure local backend URL', () => {
  assert.equal(resolveApiBaseUrl({ platform: 'web' }), 'https://localhost:5001/api');
});

test('native startup requires an explicitly configured HTTPS API endpoint', () => {
  assert.throws(() => resolveApiBaseUrl({ platform: 'android' }), /approved HTTPS API URL/);
  assert.throws(() => resolveApiBaseUrl({ platform: 'ios' }), /approved HTTPS API URL/);
});

test('configured HTTPS URLs receive the API suffix when missing', () => {
  assert.equal(normalizeApiUrl('https://api.example.test'), 'https://api.example.test/api');
  assert.equal(normalizeApiUrl('https://api.example.test/v2/'), 'https://api.example.test/v2/api');
  assert.equal(normalizeApiUrl('https://localhost:5001/api/'), 'https://localhost:5001/api');
});

test('insecure, malformed, credential-bearing, query, and fragment URLs are rejected', () => {
  for (const value of [
    'http://localhost:5000/api',
    'not a URL',
    'https://user:password@api.example.test/api',
    'https://api.example.test/api?mode=local',
    'https://api.example.test/api#fragment',
  ]) {
    assert.throws(() => normalizeApiUrl(value), /EXPO_PUBLIC_API_URL/);
  }
});

test('a configured HTTP URL cannot replace the safe Expo Web default', () => {
  assert.throws(
    () => resolveApiBaseUrl({ configuredUrl: 'http://localhost:5000/api', platform: 'web' }),
    /must use HTTPS/,
  );
});

const optedIn = { dev: true, allowInsecureDevLan: 'true' };
for (const platform of ['android', 'ios']) {
  test(platform + ' accepts explicit development LAN ports and preserves them on revalidation', () => {
    const options = { ...optedIn, platform };
    for (const authority of [
      'localhost:5000', '127.0.0.1:80', '10.0.0.1:1', '172.16.0.1:5000',
      '172.31.255.254:65535', '192.168.1.10:5000',
    ]) {
      const origin = 'http://' + authority;
      for (const suffix of ['', '/', '/api', '/api///']) {
        const base = resolveApiBaseUrl({ ...options, configuredUrl: origin + suffix });
        assert.equal(base, origin + '/api');
        assert.equal(normalizeApiUrl(base, options), base);
      }
    }
    assert.throws(() => resolveApiBaseUrl(options));
    assert.equal(resolveApiBaseUrl({ platform, dev: false, configuredUrl: 'https://example.test' }),
      'https://example.test/api');
  });

  test(platform + ' requires both a development build and exact opt-in', () => {
    const configuredUrl = 'http://192.168.1.5:5000/api';
    for (const dev of [undefined, false, 'true', 1]) {
      assert.throws(() => resolveApiBaseUrl({ ...optedIn, configuredUrl, platform, dev }));
    }
    for (const allowInsecureDevLan of [undefined, 'false', 'TRUE', 'true ', '1', true]) {
      assert.throws(() => resolveApiBaseUrl({ configuredUrl, platform, dev: true, allowInsecureDevLan }));
    }
  });
}

test('HTTP is unavailable on web and unknown platforms even with opt-in', () => {
  for (const platform of ['web', undefined, 'windows']) {
    assert.throws(() => resolveApiBaseUrl({ ...optedIn, platform, configuredUrl: 'http://localhost:5000' }));
  }
  assert.equal(resolveApiBaseUrl({ ...optedIn, platform: 'web' }), 'https://localhost:5001/api');
});

test('development HTTP requires a literal approved host and explicit valid port', () => {
  const options = { ...optedIn, platform: 'android' };
  for (const host of [
    '172.15.255.255', '172.32.0.0', '169.254.1.1', '[::1]', '127.0.0.2',
    '8.8.8.8', 'example.test', 'localhost.', '10.256.0.1', '10.1', '10.0.1',
    '167772161', '0x0a000001', '0xa.0.0.1', '012.0.0.1', '10.00.0.1', '%31%30.0.0.1',
  ]) {
    assert.throws(() => normalizeApiUrl('http://' + host + ':5000/api', options), host);
  }
  for (const host of ['localhost', '127.0.0.1', '10.0.0.1']) {
    for (const port of ['', ':', ':0', ':65536', ':abc']) {
      assert.throws(() => normalizeApiUrl('http://' + host + port + '/api', options));
    }
  }
});

test('opt-in never allows user info, queries, fragments or ambiguous separators', () => {
  for (const scheme of ['http', 'https']) {
    for (const value of ['@localhost:5000', 'user@localhost:5000', 'localhost:5000/api?',
      'localhost:5000/?q=1', 'localhost:5000/#', 'localhost:5000/#x', 'localhost:5000\\api']) {
      assert.throws(() => normalizeApiUrl(scheme + '://' + value, { ...optedIn, platform: 'ios' }));
    }
  }
});
