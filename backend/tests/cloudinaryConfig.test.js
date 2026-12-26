const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const cloudinaryModulePath = require.resolve('../src/config/cloudinary');
const cloudinarySdkPath = require.resolve('cloudinary');
const sdkWasLoaded = Boolean(require.cache[cloudinarySdkPath]);
const configModule = require('../src/config/cloudinary');
const sdkLoadedByConfigImport = !sdkWasLoaded && Boolean(require.cache[cloudinarySdkPath]);

const syntheticEnv = () => ({
  CLOUDINARY_CLOUD_NAME: 'test-cloud-name',
  CLOUDINARY_API_KEY: 'synthetic-api-key',
  CLOUDINARY_API_SECRET: 'synthetic-api-secret',
});

const createSdk = (config = () => {}) => ({
  configCalls: [],
  config(options) {
    this.configCalls.push(options);
    return config(options);
  },
});

test('module import is safe without initialization and does not load the Cloudinary SDK', () => {
  assert.equal(typeof configModule.getCloudinaryClient, 'function');
  assert.equal(typeof configModule.createCloudinaryConfig, 'function');
  assert.equal(sdkLoadedByConfigImport, false);
  assert.equal(require.cache[cloudinaryModulePath] !== undefined, true);
});

test('valid configuration initializes the injected SDK with exact values and HTTPS delivery', () => {
  const sdk = createSdk();
  const config = configModule.createCloudinaryConfig({ env: syntheticEnv(), sdk });

  assert.equal(config.getCloudinaryClient(), sdk);
  assert.deepEqual(sdk.configCalls, [{
    cloud_name: 'test-cloud-name',
    api_key: 'synthetic-api-key',
    api_secret: 'synthetic-api-secret',
    secure: true,
  }]);
});

test('repeated successful retrieval returns the same client without reconfiguring it', () => {
  const sdk = createSdk();
  const config = configModule.createCloudinaryConfig({ env: syntheticEnv(), sdk });

  assert.equal(config.getCloudinaryClient(), config.getCloudinaryClient());
  assert.equal(sdk.configCalls.length, 1);
});

for (const key of ['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET']) {
  test(`missing ${key} produces a sanitized 503 configuration error without initializing the SDK`, () => {
    const env = syntheticEnv();
    delete env[key];
    const sdk = createSdk();
    const config = configModule.createCloudinaryConfig({ env, sdk });

    assert.throws(() => config.getCloudinaryClient(), (error) => {
      assert.equal(error.code, 'IMAGE_STORAGE_NOT_CONFIGURED');
      assert.equal(error.statusCode, 503);
      assert.equal(error.message, 'Image storage is not configured.');
      assert.equal(JSON.stringify(error).includes('synthetic'), false);
      return true;
    });
    assert.equal(sdk.configCalls.length, 0);
  });
}

for (const invalidValue of ['', '   ']) {
  test(`empty or whitespace-only configuration value ${JSON.stringify(invalidValue)} is rejected`, () => {
    for (const key of ['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET']) {
      const env = { ...syntheticEnv(), [key]: invalidValue };
      const sdk = createSdk();
      const config = configModule.createCloudinaryConfig({ env, sdk });

      assert.throws(() => config.getCloudinaryClient(), { code: 'IMAGE_STORAGE_NOT_CONFIGURED', statusCode: 503 });
      assert.equal(sdk.configCalls.length, 0);
    }
  });
}

test('non-string configuration is rejected without inventing a credential format', () => {
  const env = { ...syntheticEnv(), CLOUDINARY_API_KEY: 12345 };
  const sdk = createSdk();
  const config = configModule.createCloudinaryConfig({ env, sdk });

  assert.throws(() => config.getCloudinaryClient(), { code: 'IMAGE_STORAGE_NOT_CONFIGURED', statusCode: 503 });
  assert.equal(sdk.configCalls.length, 0);
});

test('SDK initialization failures are normalized and do not expose provider exception details', () => {
  const secretMarker = 'fake-provider-secret-marker';
  const sdk = createSdk(() => { throw new Error(`provider rejected ${secretMarker}`); });
  const config = configModule.createCloudinaryConfig({ env: syntheticEnv(), sdk });

  assert.throws(() => config.getCloudinaryClient(), (error) => {
    assert.equal(error.code, 'IMAGE_STORAGE_UNAVAILABLE');
    assert.equal(error.statusCode, 503);
    assert.equal(error.message, 'Image storage is temporarily unavailable.');
    assert.equal(error.message.includes(secretMarker), false);
    assert.equal(JSON.stringify(error).includes(secretMarker), false);
    assert.equal(error.cause, undefined);
    return true;
  });
});

test('a failed SDK initialization is not cached and a later successful attempt can initialize', () => {
  let attempts = 0;
  const sdk = createSdk(() => {
    attempts += 1;
    if (attempts === 1) throw new Error('synthetic failure');
  });
  const config = configModule.createCloudinaryConfig({ env: syntheticEnv(), sdk });

  assert.throws(() => config.getCloudinaryClient(), { code: 'IMAGE_STORAGE_UNAVAILABLE' });
  assert.equal(config.getCloudinaryClient(), sdk);
  assert.equal(attempts, 2);
});

test('independent injected configurations do not share clients or mutate each other', () => {
  const firstSdk = createSdk();
  const secondSdk = createSdk();
  const first = configModule.createCloudinaryConfig({
    env: { ...syntheticEnv(), CLOUDINARY_CLOUD_NAME: 'first-test-cloud' }, sdk: firstSdk,
  });
  const second = configModule.createCloudinaryConfig({
    env: { ...syntheticEnv(), CLOUDINARY_CLOUD_NAME: 'second-test-cloud' }, sdk: secondSdk,
  });

  assert.equal(first.getCloudinaryClient(), firstSdk);
  assert.equal(second.getCloudinaryClient(), secondSdk);
  assert.equal(firstSdk.configCalls[0].cloud_name, 'first-test-cloud');
  assert.equal(secondSdk.configCalls[0].cloud_name, 'second-test-cloud');
});

test('configuration module has no database or authentication imports', () => {
  const source = fs.readFileSync(path.resolve(__dirname, '../src/config/cloudinary.js'), 'utf8');
  assert.doesNotMatch(source, /shared[\\/]db|require\([^)]*(?:auth|staff)/i);
});
