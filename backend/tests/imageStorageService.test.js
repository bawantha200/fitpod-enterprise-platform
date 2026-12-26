const test = require('node:test');
const assert = require('node:assert/strict');
const { Writable } = require('node:stream');
const sharp = require('sharp');
const {
  MAX_IMAGE_BYTES,
  createImageStorageService,
  getImageStorageReconciliation,
} = require('../src/services/imageStorageService');

const FIXED_PUBLIC_ID = 'asset_aaaaaaaaaaaaaaaa';
const FIXED_ASSET_ID = 'immutable-asset-0001';
const inputBuffer = () => Buffer.from('synthetic test bytes');

const providerResponse = (publicId = FIXED_PUBLIC_ID, overrides = {}) => ({
  public_id: publicId,
  asset_id: FIXED_ASSET_ID,
  secure_url: `https://res.cloudinary.com/test/image/upload/v7/${publicId}.${overrides.format || 'jpg'}`,
  resource_type: 'image',
  type: 'upload',
  format: 'jpg',
  bytes: 1234,
  width: 20,
  height: 10,
  version: 7,
  signature: 'provider-signature-must-not-be-returned',
  ...overrides,
});

const createProvider = ({
  responseFactory = (options) => providerResponse(options.public_id),
  callbackError,
  callbackTwice = false,
  throwUpload,
  streamError,
  callbackDelayMs = 0,
  neverCallback = false,
  resourceResponse,
  resourceError,
  resourceNever = false,
  deleteResponse = { deleted: { [FIXED_ASSET_ID]: 'deleted' } },
  deleteError,
  deleteNever = false,
  lookupResponse,
  lookupError,
  lookupNever = false,
} = {}) => {
  const calls = { uploads: [], uploadedBuffers: [], resources: [], lookups: [], deletes: [] };
  const client = {
    uploader: {
      upload_stream(options, callback) {
        calls.uploads.push(options);
        if (throwUpload) throw throwUpload;
        const stream = new Writable({
          write(chunk, encoding, done) {
            this.uploadedBytes = (this.uploadedBytes || 0) + chunk.length;
            const uploadIndex = calls.uploads.length - 1;
            calls.uploadedBuffers[uploadIndex] = Buffer.concat([
              calls.uploadedBuffers[uploadIndex] || Buffer.alloc(0), Buffer.from(chunk),
            ]);
            done();
          },
        });
        if (streamError) {
          setImmediate(() => stream.destroy(streamError));
        } else if (!neverCallback) {
          stream.once('finish', () => setTimeout(() => {
          callback(callbackError || null, callbackError ? undefined : responseFactory(options, calls));
            if (callbackTwice) callback(null, responseFactory(options, calls));
          }, callbackDelayMs));
        }
        return stream;
      },
    },
    api: {
      async resource(id, options) {
        calls.resources.push({ id, options });
        if (resourceNever) return new Promise(() => {});
        if (resourceError) throw resourceError;
        return resourceResponse || providerResponse(id);
      },
      async resource_by_asset_id(id, options) {
        calls.lookups.push({ id, options });
        if (lookupNever) return new Promise(() => {});
        if (lookupError) throw lookupError;
        return lookupResponse || { ...providerResponse(), asset_id: id };
      },
      async delete_resources_by_asset_ids(ids, options) {
        calls.deletes.push({ ids, options });
        if (deleteNever) return new Promise(() => {});
        if (deleteError) throw deleteError;
        return deleteResponse;
      },
    },
  };
  return { client, calls };
};

const createService = (provider, options = {}) => createImageStorageService({
  getClient: () => provider.client,
  generatePublicId: () => FIXED_PUBLIC_ID,
  validateImage: async () => true,
  prepareImage: null,
  getCloudName: () => 'test',
  timeoutMs: 100,
  ...options,
});

const uploadArgs = (overrides = {}) => ({
  buffer: inputBuffer(),
  filename: 'client-name.png',
  declaredMimeType: 'image/png',
  module: 'M06',
  category: 'website-content',
  ...overrides,
});

const makeAnimatedPng = (staticPng) => {
  const chunks = [];
  let offset = 8;
  while (offset + 12 <= staticPng.length) {
    const size = staticPng.readUInt32BE(offset);
    const type = staticPng.toString('ascii', offset + 4, offset + 8);
    chunks.push({ type, data: Buffer.from(staticPng.subarray(offset + 8, offset + 8 + size)) });
    offset += size + 12;
    if (type === 'IEND') break;
  }
  const crc32 = (bytes) => {
    let crc = 0xffffffff;
    for (const byte of bytes) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    return (crc ^ 0xffffffff) >>> 0;
  };
  const pngChunk = (type, data) => {
    const typeBytes = Buffer.from(type, 'ascii');
    const size = Buffer.alloc(4);
    size.writeUInt32BE(data.length);
    const checksum = Buffer.alloc(4);
    checksum.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])));
    return Buffer.concat([size, typeBytes, data, checksum]);
  };
  const header = chunks.find(({ type }) => type === 'IHDR').data;
  const imageData = chunks.find(({ type }) => type === 'IDAT').data;
  const control = Buffer.alloc(8);
  control.writeUInt32BE(2, 0);
  const frame = (sequence) => {
    const data = Buffer.alloc(26);
    data.writeUInt32BE(sequence, 0);
    data.writeUInt32BE(header.readUInt32BE(0), 4);
    data.writeUInt32BE(header.readUInt32BE(4), 8);
    data.writeUInt16BE(1, 20);
    data.writeUInt16BE(10, 22);
    return data;
  };
  const fdat = Buffer.concat([Buffer.from([0, 0, 0, 2]), imageData]);
  return Buffer.concat([
    staticPng.subarray(0, 8), pngChunk('IHDR', header), pngChunk('acTL', control),
    pngChunk('fcTL', frame(0)), pngChunk('IDAT', imageData), pngChunk('fcTL', frame(1)),
    pngChunk('fdAT', fdat), pngChunk('IEND', Buffer.alloc(0)),
  ]);
};

test('service import is lazy and does not load the Cloudinary SDK', () => {
  assert.equal(typeof createImageStorageService, 'function');
  assert.equal(require.cache[require.resolve('cloudinary')], undefined);
});

const validMappings = [
  ['M01', 'profile-pictures', 'fitpod-enterprise/development/m01/profile-pictures'],
  ['M02', 'gym-pods', 'fitpod-enterprise/development/m02/gym-pods'],
  ['M04', 'menu-items', 'fitpod-enterprise/development/m04/menu-items'],
  ['M04', 'products', 'fitpod-enterprise/development/m04/products'],
  ['M06', 'website-content', 'fitpod-enterprise/development/m06/website-content'],
  ['M06', 'banners', 'fitpod-enterprise/development/m06/banners'],
  ['M06', 'branding', 'fitpod-enterprise/development/m06/branding'],
];

for (const [module, category, folder] of validMappings) {
  test(`${module}/${category} maps to the server-controlled development folder`, async () => {
    const provider = createProvider();
    await createService(provider).uploadImage(uploadArgs({ module, category }));
    assert.equal(provider.calls.uploads[0].asset_folder, folder);
  });
}

for (const [label, args] of [
  ['unsupported module', { module: 'M99', category: 'website-content' }],
  ['unsupported category', { module: 'M06', category: 'not-registered' }],
  ['cross-module category', { module: 'M01', category: 'products' }],
  ['prototype category', { module: 'M01', category: '__proto__' }],
  ['constructor category', { module: 'M01', category: 'constructor' }],
  ['prototype-named category', { module: 'M01', category: 'prototype' }],
  ['toString category', { module: 'M01', category: 'toString' }],
  ['valueOf category', { module: 'M01', category: 'valueOf' }],
  ['hasOwnProperty category', { module: 'M01', category: 'hasOwnProperty' }],
  ['isPrototypeOf category', { module: 'M01', category: 'isPrototypeOf' }],
  ['propertyIsEnumerable category', { module: 'M01', category: 'propertyIsEnumerable' }],
  ['inherited prototype module', { module: '__proto__', category: 'toString' }],
  ['inherited constructor module', { module: 'constructor', category: 'prototype' }],
  ['inherited prototype-named module', { module: 'prototype', category: 'profile-pictures' }],
  ['inherited toString module', { module: 'toString', category: 'name' }],
  ['inherited valueOf module', { module: 'valueOf', category: 'name' }],
  ['inherited hasOwnProperty module', { module: 'hasOwnProperty', category: 'name' }],
  ['inherited isPrototypeOf module', { module: 'isPrototypeOf', category: 'name' }],
  ['inherited propertyIsEnumerable module', { module: 'propertyIsEnumerable', category: 'name' }],
  ['arbitrary folder', { folder: 'attacker/selected/folder' }],
  ['arbitrary asset folder', { asset_folder: 'attacker/selected/folder' }],
]) {
  test(`${label} is rejected without provider access`, async () => {
    const provider = createProvider();
    let validationCalls = 0;
    let providerInitializationCalls = 0;
    const service = createService(provider, {
      validateImage: async () => { validationCalls += 1; return true; },
      getClient: () => { providerInitializationCalls += 1; return provider.client; },
    });
    await assert.rejects(service.uploadImage(uploadArgs(args)), { code: 'INVALID_MEDIA_CATEGORY', statusCode: 400 });
    assert.equal(validationCalls, 0);
    assert.equal(providerInitializationCalls, 0);
    assert.equal(provider.calls.uploads.length, 0);
  });
}

test('malformed module and category types reject without coercion or side effects', async () => {
  let coercionCalls = 0;
  const coercibleObject = {
    [Symbol.toPrimitive]() { coercionCalls += 1; return 'M01'; },
    toString() { coercionCalls += 1; return 'M01'; },
  };
  const malformedValues = [
    undefined, null, 7, [], {}, new String('M01'), Symbol('M01'), coercibleObject,
  ];

  for (const module of malformedValues) {
    const provider = createProvider();
    let validationCalls = 0;
    let providerInitializationCalls = 0;
    const service = createService(provider, {
      validateImage: async () => { validationCalls += 1; return true; },
      getClient: () => { providerInitializationCalls += 1; return provider.client; },
    });
    await assert.rejects(service.uploadImage(uploadArgs({ module, category: 'profile-pictures' })), {
      code: 'INVALID_MEDIA_CATEGORY', statusCode: 400,
    });
    assert.equal(validationCalls, 0);
    assert.equal(providerInitializationCalls, 0);
    assert.equal(provider.calls.uploads.length, 0);
  }

  for (const category of malformedValues) {
    const provider = createProvider();
    let validationCalls = 0;
    let providerInitializationCalls = 0;
    const service = createService(provider, {
      validateImage: async () => { validationCalls += 1; return true; },
      getClient: () => { providerInitializationCalls += 1; return provider.client; },
    });
    await assert.rejects(service.uploadImage(uploadArgs({ module: 'M01', category })), {
      code: 'INVALID_MEDIA_CATEGORY', statusCode: 400,
    });
    assert.equal(validationCalls, 0);
    assert.equal(providerInitializationCalls, 0);
    assert.equal(provider.calls.uploads.length, 0);
  }
  assert.equal(coercionCalls, 0);
});

test('client-supplied public IDs are rejected and filenames are never used as public IDs', async () => {
  const provider = createProvider();
  await assert.rejects(
    createService(provider).uploadImage(uploadArgs({ publicId: 'client-controlled' })),
    { code: 'INVALID_ASSET_IDENTIFIER' }
  );
  assert.equal(provider.calls.uploads.length, 0);

  await createService(provider).uploadImage(uploadArgs());
  assert.equal(provider.calls.uploads[0].public_id, FIXED_PUBLIC_ID);
  assert.notEqual(provider.calls.uploads[0].public_id, 'client-name.png');
});

test('invalid and empty buffers are rejected before validation or provider access', async () => {
  const provider = createProvider();
  let validationCalls = 0;
  const service = createService(provider, { validateImage: async () => { validationCalls += 1; return true; } });
  for (const buffer of [undefined, 'bytes', new Uint8Array([1]), Buffer.alloc(0)]) {
    await assert.rejects(service.uploadImage(uploadArgs({ buffer })), { code: 'INVALID_IMAGE' });
  }
  assert.equal(validationCalls, 0);
  assert.equal(provider.calls.uploads.length, 0);
});

test('the 5 MiB limit is enforced before validation and provider access', async () => {
  const provider = createProvider();
  let validationCalls = 0;
  const service = createService(provider, { validateImage: async () => { validationCalls += 1; return true; } });
  await assert.rejects(
    service.uploadImage(uploadArgs({ buffer: Buffer.alloc(MAX_IMAGE_BYTES + 1) })),
    { code: 'IMAGE_FILE_TOO_LARGE', statusCode: 413 }
  );
  assert.equal(validationCalls, 0);
  assert.equal(provider.calls.uploads.length, 0);
});

test('missing validator fails closed and does not access the provider', async () => {
  const provider = createProvider();
  const service = createService(provider, { validateImage: null });
  await assert.rejects(service.uploadImage(uploadArgs()), {
    code: 'IMAGE_VALIDATION_UNAVAILABLE', statusCode: 503,
  });
  assert.equal(provider.calls.uploads.length, 0);
});

test('default validator performs real Sharp validation and accepts a valid PNG', async () => {
  const buffer = await sharp({ create: { width: 8, height: 6, channels: 3, background: 'blue' } }).png().toBuffer();
  const provider = createProvider({ responseFactory: (options, calls) => providerResponse(options.public_id, {
    format: 'png', bytes: calls.uploadedBuffers[0].length, width: 8, height: 6,
  }) });
  const service = createImageStorageService({
    getClient: () => provider.client,
    getCloudName: () => 'test',
    generatePublicId: () => FIXED_PUBLIC_ID,
    timeoutMs: 100,
  });
  const result = await service.uploadImage(uploadArgs({ buffer, filename: 'x.png', declaredMimeType: 'image/png' }));
  assert.equal(result.format, 'png');
  assert.equal(provider.calls.uploads.length, 1);
});

test('default validator rejects invalid bytes, unsupported formats, MIME mismatch, and animation before provider access', async () => {
  const png = await sharp({ create: { width: 4, height: 4, channels: 3, background: 'blue' } }).png().toBuffer();
  const animatedPng = makeAnimatedPng(png);
  const provider = createProvider();
  let getClientCalls = 0;
  const service = createImageStorageService({
    getClient: () => { getClientCalls += 1; return provider.client; },
    generatePublicId: () => FIXED_PUBLIC_ID,
    timeoutMs: 100,
  });
  await assert.rejects(service.uploadImage(uploadArgs({ buffer: Buffer.from('not image') })), { code: 'UNSUPPORTED_IMAGE_FORMAT' });
  await assert.rejects(service.uploadImage(uploadArgs({ buffer: Buffer.from('GIF89a') })), { code: 'UNSUPPORTED_IMAGE_FORMAT' });
  await assert.rejects(service.uploadImage(uploadArgs({ buffer: png, declaredMimeType: 'image/jpeg' })), { code: 'IMAGE_MIME_TYPE_MISMATCH' });
  await assert.rejects(service.uploadImage(uploadArgs({ buffer: animatedPng, declaredMimeType: 'image/png' })), { code: 'ANIMATED_IMAGE_NOT_ALLOWED' });
  assert.equal(getClientCalls, 0);
  assert.equal(provider.calls.uploads.length, 0);
});

test('recognized sanitized validator errors are preserved and unknown errors are normalized', async () => {
  const provider = createProvider();
  const recognized = createService(provider, { validateImage: async () => {
    const error = new Error('The declared image MIME type does not match the image data.');
    error.name = 'ImageValidationError';
    error.code = 'IMAGE_MIME_TYPE_MISMATCH';
    error.statusCode = 400;
    throw error;
  } });
  await assert.rejects(recognized.uploadImage(uploadArgs()), {
    code: 'IMAGE_MIME_TYPE_MISMATCH', statusCode: 400,
  });

  const unknown = createService(provider, { validateImage: async () => {
    const error = new Error('synthetic validator secret');
    error.code = 'IMAGE_DIMENSIONS_EXCEEDED';
    error.statusCode = 413;
    throw error;
  } });
  await assert.rejects(unknown.uploadImage(uploadArgs()), (error) => {
    assert.equal(error.code, 'INVALID_IMAGE');
    assert.equal(error.message.includes('synthetic'), false);
    assert.equal(JSON.stringify(error).includes('synthetic'), false);
    return true;
  });
  assert.equal(provider.calls.uploads.length, 0);
});

test('the bytes validated are the same defensive copy submitted to the provider', async () => {
  const provider = createProvider();
  const original = Buffer.from([11, 22, 33, 44]);
  let validatedCopy;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const service = createService(provider, { validateImage: async ({ buffer }) => {
    validatedCopy = Buffer.from(buffer);
    await gate;
    return true;
  } });
  const pending = service.uploadImage(uploadArgs({ buffer: original }));
  original.fill(0);
  release();
  await pending;
  assert.deepEqual(provider.calls.uploadedBuffers[0], validatedCopy);
  assert.deepEqual(provider.calls.uploadedBuffers[0], Buffer.from([11, 22, 33, 44]));
});

for (const [label, providerFields] of [
  ['byte count', { bytes: 999 }],
  ['width', { width: 21 }],
  ['height', { height: 11 }],
  ['format', { format: 'png' }],
]) {
  test(`provider ${label} mismatch with validated input is uncertain`, async () => {
    const provider = createProvider({ responseFactory: (options) => providerResponse(options.public_id, providerFields) });
    const service = createService(provider, { validateImage: async ({ buffer }) => ({
      valid: true, format: 'jpeg', bytes: buffer.length, width: 20, height: 10, frames: 1,
    }) });
    await assert.rejects(service.uploadImage(uploadArgs()), {
      code: 'IMAGE_UPLOAD_OUTCOME_UNKNOWN', statusCode: 503,
    });
  });
}

test('failed validation prevents upload and validation completes before provider access', async () => {
  const provider = createProvider();
  const events = [];
  const service = createService(provider, {
    validateImage: async () => { events.push('validated'); return false; },
    getClient: () => { events.push('provider'); return provider.client; },
  });
  await assert.rejects(service.uploadImage(uploadArgs()), { code: 'INVALID_IMAGE' });
  assert.deepEqual(events, ['validated']);
  assert.equal(provider.calls.uploads.length, 0);
});

test('validator receives the buffer and untrusted filename and MIME only as hints', async () => {
  const provider = createProvider();
  const supplied = uploadArgs();
  let validationInput;
  const service = createService(provider, { validateImage: async (input) => { validationInput = input; return { valid: true }; } });
  await service.uploadImage(supplied);
  assert.deepEqual(validationInput, {
    buffer: supplied.buffer,
    filename: supplied.filename,
    declaredMimeType: supplied.declaredMimeType,
  });
});

test('default public IDs are unique server-generated UUIDs', async () => {
  const provider = createProvider();
  const service = createImageStorageService({ getClient: () => provider.client, getCloudName: () => 'test', validateImage: async () => true, prepareImage: null });
  await service.uploadImage(uploadArgs());
  await service.uploadImage(uploadArgs());
  const [first, second] = provider.calls.uploads.map(({ public_id: id }) => id);
  assert.match(first, /^[0-9a-f-]{36}$/i);
  assert.match(second, /^[0-9a-f-]{36}$/i);
  assert.notEqual(first, second);
});

test('upload uses Dynamic Folder Mode, image/upload, overwrite false, and a bounded timeout', async () => {
  const provider = createProvider();
  await createService(provider).uploadImage(uploadArgs());
  assert.deepEqual(provider.calls.uploads[0], {
    asset_folder: 'fitpod-enterprise/development/m06/website-content',
    public_id: FIXED_PUBLIC_ID,
    resource_type: 'image',
    type: 'upload',
    overwrite: false,
    timeout: 100,
  });
});

test('successful upload returns only normalized provider metadata', async () => {
  const provider = createProvider();
  const result = await createService(provider).uploadImage(uploadArgs());
  assert.deepEqual(result, {
    provider: 'cloudinary',
    publicId: FIXED_PUBLIC_ID,
    assetId: FIXED_ASSET_ID,
    secureUrl: `https://res.cloudinary.com/test/image/upload/v7/${FIXED_PUBLIC_ID}.jpg`,
    resourceType: 'image',
    deliveryType: 'upload',
    format: 'jpeg',
    bytes: 1234,
    width: 20,
    height: 10,
    version: 7,
  });
  assert.equal(JSON.stringify(result).includes('signature'), false);
});

for (const [field, value] of [
  ['public_id', 'different-id'], ['asset_id', ''], ['resource_type', 'video'], ['type', 'private'],
  ['secure_url', 'http://example.test/a.jpg'],
  ['secure_url', 'https://user:password@res.cloudinary.com/test/image/upload/id.jpg'],
  ['secure_url', 'https://res.cloudinary.com.evil.test/test/image/upload/v7/asset_aaaaaaaaaaaaaaaa.jpg'],
  ['secure_url', 'https://res.cloudinary.com:444/test/image/upload/v7/asset_aaaaaaaaaaaaaaaa.jpg'],
  ['secure_url', 'https://res.cloudinary.com/test/image/upload/c_fill/v7/asset_aaaaaaaaaaaaaaaa.jpg'],
  ['secure_url', 'https://res.cloudinary.com/other/image/upload/v7/asset_aaaaaaaaaaaaaaaa.jpg'],
  ['secure_url', 'not a URL'], ['format', ''],
  ['bytes', 0], ['width', -1], ['height', '10'], ['version', 0],
]) {
  test(`unexpected upload response field ${field} is classified as uncertain`, async () => {
    const provider = createProvider({ responseFactory: (id) => providerResponse(id, { [field]: value }) });
    const error = await createService(provider).uploadImage(uploadArgs()).then(() => null, (failure) => failure);
    assert.equal(error.code, 'IMAGE_UPLOAD_OUTCOME_UNKNOWN');
    assert.equal(error.statusCode, 503);
    assert.equal(getImageStorageReconciliation(error).publicId, FIXED_PUBLIC_ID);
    assert.equal(error.reconciliation, undefined);
  });
}

test('synchronous provider exceptions are sanitized', async () => {
  const marker = 'synthetic-provider-secret-marker';
  const provider = createProvider({ throwUpload: new Error(marker) });
  await assert.rejects(createService(provider).uploadImage(uploadArgs()), (error) => {
    assert.equal(error.code, 'IMAGE_UPLOAD_OUTCOME_UNKNOWN');
    assert.equal(error.message.includes(marker), false);
    assert.equal(JSON.stringify(error).includes(marker), false);
    return true;
  });
});

test('provider initialization does not pass through a forged service error message', async () => {
  const marker = 'synthetic credential-bearing marker';
  const service = createImageStorageService({
    getClient: () => { throw Object.assign(new Error(marker), { name: 'ImageStorageError', code: 'IMAGE_STORAGE_UNAVAILABLE', statusCode: 503 }); },
    validateImage: async () => true,
  });
  await assert.rejects(service.uploadImage(uploadArgs()), (error) => {
    assert.equal(error.code, 'IMAGE_STORAGE_UNAVAILABLE');
    assert.equal(error.message, 'Image storage is temporarily unavailable.');
    assert.equal(error.message.includes(marker), false);
    return true;
  });
});

test('provider write errors keep generic 4xx and server outcomes uncertain', async () => {
  for (const [status, expectedCode] of [
    [400, 'IMAGE_UPLOAD_OUTCOME_UNKNOWN'],
    [420, 'IMAGE_PROVIDER_RATE_LIMITED'],
    [429, 'IMAGE_PROVIDER_RATE_LIMITED'],
    [408, 'IMAGE_UPLOAD_OUTCOME_UNKNOWN'],
    [500, 'IMAGE_UPLOAD_OUTCOME_UNKNOWN'],
  ]) {
    const provider = createProvider({
      callbackError: Object.assign(new Error('private provider details'), { http_code: status }),
    });
    await assert.rejects(createService(provider).uploadImage(uploadArgs()), (error) => {
      assert.equal(error.code, expectedCode);
      assert.equal(error.statusCode, 503);
      assert.equal(error.message.includes('private provider details'), false);
      assert.equal(Boolean(getImageStorageReconciliation(error)), expectedCode.endsWith('UNKNOWN'));
      return true;
    });
    assert.equal(provider.calls.uploads.length, 1);
  }
});

test('provider connection reset and network disconnection remain uncertain writes', async () => {
  for (const code of ['ECONNRESET', 'ENETUNREACH']) {
    const provider = createProvider({ callbackError: Object.assign(new Error('private network detail'), { code }) });
    await assert.rejects(createService(provider).uploadImage(uploadArgs()), (error) => {
      assert.equal(error.code, 'IMAGE_UPLOAD_OUTCOME_UNKNOWN');
      assert.equal(getImageStorageReconciliation(error).publicId, FIXED_PUBLIC_ID);
      assert.equal(error.message.includes('private network detail'), false);
      return true;
    });
  }
});

test('duplicate upload callbacks cannot replace the first settled response', async () => {
  const provider = createProvider({ callbackTwice: true });
  const result = await createService(provider).uploadImage(uploadArgs());
  assert.equal(result.version, 7);
  assert.equal(provider.calls.uploads.length, 1);
});

test('callback errors are sanitized and classified', async () => {
  const marker = 'synthetic-callback-secret-marker';
  const provider = createProvider({ callbackError: Object.assign(new Error(marker), { http_code: 401 }) });
  await assert.rejects(createService(provider).uploadImage(uploadArgs()), (error) => {
    assert.equal(error.code, 'IMAGE_PROVIDER_AUTH_FAILED');
    assert.equal(error.message.includes(marker), false);
    assert.equal(JSON.stringify(error).includes(marker), false);
    return true;
  });
});

test('stream errors preserve only safe internal reconciliation details', async () => {
  const provider = createProvider({ streamError: new Error('synthetic stream failure') });
  const requestId = '4e57a5d1-87d1-4c53-8e51-9f7d0c8a4b32';
  await assert.rejects(createService(provider).uploadImage(uploadArgs({ requestId })), (error) => {
    const details = getImageStorageReconciliation(error);
    assert.equal(error.code, 'IMAGE_UPLOAD_OUTCOME_UNKNOWN');
    assert.equal(details.operation, 'upload');
    assert.match(details.operationId, /^[0-9a-f-]{36}$/i);
    assert.equal(details.publicId, FIXED_PUBLIC_ID);
    assert.equal(details.provider, 'cloudinary');
    assert.equal(details.resourceType, 'image');
    assert.equal(details.deliveryType, 'upload');
    assert.equal(details.module, 'M06');
    assert.equal(details.category, 'website-content');
    assert.equal(details.requestId, requestId);
    assert.equal(JSON.stringify(error).includes(FIXED_PUBLIC_ID), false);
    assert.equal(error.reconciliation, undefined);
    assert.deepEqual(details, getImageStorageReconciliation(error));
    return true;
  });
});

test('untrusted correlation values are omitted from reconciliation data', async () => {
  const provider = createProvider({ streamError: new Error('stream failed') });
  await assert.rejects(createService(provider).uploadImage(uploadArgs({ requestId: 'sensitive-email@example.invalid' })), (error) => {
    const details = getImageStorageReconciliation(error);
    assert.equal(details.requestId, undefined);
    assert.equal(JSON.stringify(details).includes('sensitive-email'), false);
    return true;
  });
});

test('malformed upload response retains a valid provider asset ID for reconciliation', async () => {
  const provider = createProvider({
    responseFactory: (id) => providerResponse(id, { asset_id: 'immutable-provider-asset-42', secure_url: 'not a URL' }),
  });
  await assert.rejects(createService(provider).uploadImage(uploadArgs()), (error) => {
    assert.equal(error.code, 'IMAGE_UPLOAD_OUTCOME_UNKNOWN');
    assert.equal(getImageStorageReconciliation(error).assetId, 'immutable-provider-asset-42');
    return true;
  });
});

test('upload timeout does not retry and ignores a late callback safely', async () => {
  const provider = createProvider({ callbackDelayMs: 30 });
  await assert.rejects(
    createService(provider, { timeoutMs: 5 }).uploadImage(uploadArgs()),
    { code: 'IMAGE_UPLOAD_OUTCOME_UNKNOWN', statusCode: 503 }
  );
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(provider.calls.uploads.length, 1);
});

test('metadata retrieval returns normalized metadata and uses only image/upload options', async () => {
  const provider = createProvider();
  const result = await createService(provider).getImageMetadata({ publicId: FIXED_PUBLIC_ID });
  assert.equal(result.publicId, FIXED_PUBLIC_ID);
  assert.equal(result.assetId, FIXED_ASSET_ID);
  assert.deepEqual(provider.calls.resources[0], {
    id: FIXED_PUBLIC_ID,
    options: { resource_type: 'image', type: 'upload', timeout: 100 },
  });
  assert.equal(JSON.stringify(result).includes('signature'), false);
});

test('missing metadata assets are distinguished from provider failures', async () => {
  const provider = createProvider({ resourceError: Object.assign(new Error('provider text'), { http_code: 404 }) });
  await assert.rejects(createService(provider).getImageMetadata({ publicId: FIXED_PUBLIC_ID }), {
    code: 'IMAGE_ASSET_NOT_FOUND', statusCode: 404,
  });
});

test('metadata response identifiers must match the requested identifier', async () => {
  const provider = createProvider({
    resourceResponse: providerResponse('different-managed-id'),
  });
  await assert.rejects(createService(provider).getImageMetadata({ publicId: FIXED_PUBLIC_ID }), {
    code: 'IMAGE_STORAGE_UNAVAILABLE', statusCode: 503,
  });
});

test('invalid metadata identifiers and resource types are rejected before provider access', async () => {
  const provider = createProvider();
  const service = createService(provider);
  for (const input of [
    {}, { publicId: 'https://example.test/a.jpg' }, { publicId: 'id\nheader' },
    { publicId: FIXED_PUBLIC_ID, resourceType: 'video' }, { publicId: FIXED_PUBLIC_ID, deliveryType: 'private' },
  ]) {
    await assert.rejects(service.getImageMetadata(input), { code: 'INVALID_ASSET_IDENTIFIER' });
  }
  assert.equal(provider.calls.resources.length, 0);
});

test('metadata provider authentication, rate-limit, and timeout errors are safely classified', async () => {
  for (const [providerError, expectedCode] of [
    [Object.assign(new Error('secret'), { http_code: 403 }), 'IMAGE_PROVIDER_AUTH_FAILED'],
    [Object.assign(new Error('secret'), { http_code: 429 }), 'IMAGE_PROVIDER_RATE_LIMITED'],
    [Object.assign(new Error('secret'), { code: 'ETIMEDOUT' }), 'IMAGE_PROVIDER_TIMEOUT'],
  ]) {
    const provider = createProvider({ resourceError: providerError });
    await assert.rejects(createService(provider).getImageMetadata({ publicId: FIXED_PUBLIC_ID }), (error) => {
      assert.equal(error.code, expectedCode);
      assert.equal(error.message.includes('secret'), false);
      return true;
    });
  }
});

test('metadata and immutable-ID lookup calls are locally bounded when a provider promise hangs', async () => {
  const metadataProvider = createProvider({ resourceNever: true });
  await assert.rejects(
    createService(metadataProvider, { timeoutMs: 5 }).getImageMetadata({ publicId: FIXED_PUBLIC_ID }),
    { code: 'IMAGE_PROVIDER_TIMEOUT' }
  );

  const lookupProvider = createProvider({ lookupNever: true });
  await assert.rejects(
    createService(lookupProvider, { timeoutMs: 5 }).deleteImage({ publicId: FIXED_PUBLIC_ID, assetId: FIXED_ASSET_ID }),
    { code: 'IMAGE_PROVIDER_TIMEOUT' }
  );
  assert.equal(lookupProvider.calls.deletes.length, 0);
});

test('late provider promise rejection remains handled after the caller timeout', async () => {
  const provider = createProvider();
  provider.client.api.resource = () => new Promise((_resolve, reject) => {
    setTimeout(() => reject(new Error('late synthetic provider failure')), 20);
  });
  await assert.rejects(
    createService(provider, { timeoutMs: 5 }).getImageMetadata({ publicId: FIXED_PUBLIC_ID }),
    { code: 'IMAGE_PROVIDER_TIMEOUT' }
  );
  await new Promise((resolve) => setTimeout(resolve, 30));
});

test('deletion requires matching trusted public and immutable asset IDs before provider deletion', async () => {
  const provider = createProvider({
    lookupResponse: { ...providerResponse(), public_id: 'other-public-id', asset_id: FIXED_ASSET_ID },
  });
  await assert.rejects(createService(provider).deleteImage({ publicId: FIXED_PUBLIC_ID, assetId: FIXED_ASSET_ID }), {
    code: 'INVALID_ASSET_IDENTIFIER',
  });
  assert.equal(provider.calls.deletes.length, 0);
});

test('deletion rejects missing immutable IDs and invalid resource/delivery types', async () => {
  const provider = createProvider();
  const service = createService(provider);
  for (const input of [
    { publicId: FIXED_PUBLIC_ID },
    { publicId: FIXED_PUBLIC_ID, assetId: 'bad/id' },
    { publicId: FIXED_PUBLIC_ID, assetId: FIXED_ASSET_ID, resourceType: 'video' },
    { publicId: FIXED_PUBLIC_ID, assetId: FIXED_ASSET_ID, deliveryType: 'private' },
  ]) {
    await assert.rejects(service.deleteImage(input), { code: 'INVALID_ASSET_IDENTIFIER' });
  }
  assert.equal(provider.calls.lookups.length, 0);
  assert.equal(provider.calls.deletes.length, 0);
});

test('deletion uses immutable asset ID API and returns normalized success', async () => {
  const provider = createProvider();
  const result = await createService(provider).deleteImage({ publicId: FIXED_PUBLIC_ID, assetId: FIXED_ASSET_ID });
  assert.deepEqual(result, { deleted: true, alreadyAbsent: false });
  assert.deepEqual(provider.calls.deletes[0], {
    ids: [FIXED_ASSET_ID], options: { timeout: 100 },
  });
});

test('already absent assets have a distinct idempotent deletion result', async () => {
  const provider = createProvider({
    deleteResponse: { deleted: { [FIXED_ASSET_ID]: 'not_found' } },
  });
  assert.deepEqual(
    await createService(provider).deleteImage({ publicId: FIXED_PUBLIC_ID, assetId: FIXED_ASSET_ID }),
    { deleted: false, alreadyAbsent: true }
  );
});

test('missing assets during immutable-ID lookup are normalized as already absent', async () => {
  const provider = createProvider({ lookupError: Object.assign(new Error('provider text'), { http_code: 404 }) });
  assert.deepEqual(
    await createService(provider).deleteImage({ publicId: FIXED_PUBLIC_ID, assetId: FIXED_ASSET_ID }),
    { deleted: false, alreadyAbsent: true }
  );
  assert.equal(provider.calls.deletes.length, 0);
});

test('deletion failures and timeouts are not reported as success or retried', async () => {
  const provider = createProvider({ deleteError: Object.assign(new Error('provider secret'), { http_code: 500 }) });
  await assert.rejects(
    createService(provider).deleteImage({ publicId: FIXED_PUBLIC_ID, assetId: FIXED_ASSET_ID }),
    { code: 'IMAGE_DELETE_OUTCOME_UNKNOWN', statusCode: 503 }
  );
  assert.equal(provider.calls.deletes.length, 1);

  const timeoutProvider = createProvider({ deleteError: Object.assign(new Error('secret'), { code: 'ETIMEDOUT' }) });
  await assert.rejects(
    createService(timeoutProvider).deleteImage({ publicId: FIXED_PUBLIC_ID, assetId: FIXED_ASSET_ID }),
    { code: 'IMAGE_DELETE_OUTCOME_UNKNOWN', statusCode: 503 }
  );
  assert.equal(timeoutProvider.calls.deletes.length, 1);
});

test('a hung deletion is bounded and reported as an uncertain outcome without retry', async () => {
  const provider = createProvider({ deleteNever: true });
  await assert.rejects(
    createService(provider, { timeoutMs: 5 }).deleteImage({ publicId: FIXED_PUBLIC_ID, assetId: FIXED_ASSET_ID }),
    (error) => {
      const details = getImageStorageReconciliation(error);
      assert.equal(error.code, 'IMAGE_DELETE_OUTCOME_UNKNOWN');
      assert.equal(details.operation, 'delete');
      assert.match(details.operationId, /^[0-9a-f-]{36}$/i);
      assert.equal(details.publicId, FIXED_PUBLIC_ID);
      assert.equal(details.assetId, FIXED_ASSET_ID);
      assert.equal(error.reconciliation, undefined);
      return true;
    }
  );
  assert.equal(provider.calls.deletes.length, 1);
});

test('generic delete rejection is treated as an uncertain deletion outcome', async () => {
  const provider = createProvider({ deleteError: Object.assign(new Error('private details'), { http_code: 400 }) });
  await assert.rejects(
    createService(provider).deleteImage({ publicId: FIXED_PUBLIC_ID, assetId: FIXED_ASSET_ID }),
    (error) => {
      assert.equal(error.code, 'IMAGE_DELETE_OUTCOME_UNKNOWN');
      assert.equal(error.statusCode, 503);
      assert.equal(error.message.includes('private details'), false);
      assert.equal(getImageStorageReconciliation(error).operation, 'delete');
      return true;
    }
  );
  assert.equal(provider.calls.deletes.length, 1);
});

test('delete authentication and rate-limit responses are never treated as absence', async () => {
  for (const [status, expectedCode] of [
    [401, 'IMAGE_PROVIDER_AUTH_FAILED'],
    [429, 'IMAGE_PROVIDER_RATE_LIMITED'],
  ]) {
    const provider = createProvider({ deleteError: Object.assign(new Error('private response'), { http_code: status }) });
    await assert.rejects(
      createService(provider).deleteImage({ publicId: FIXED_PUBLIC_ID, assetId: FIXED_ASSET_ID }),
      (error) => {
        assert.equal(error.code, expectedCode);
        assert.equal(getImageStorageReconciliation(error), null);
        assert.equal(error.message.includes('private response'), false);
        return true;
      }
    );
    assert.equal(provider.calls.deletes.length, 1);
  }
});

test('malformed deletion responses become uncertain outcomes', async () => {
  const provider = createProvider({ deleteResponse: { deleted: {} } });
  await assert.rejects(
    createService(provider).deleteImage({ publicId: FIXED_PUBLIC_ID, assetId: FIXED_ASSET_ID }),
    { code: 'IMAGE_DELETE_OUTCOME_UNKNOWN' }
  );
});

test('provider error messages and credentials are never included in service errors', async () => {
  const marker = 'synthetic-provider-secret-marker';
  const provider = createProvider({ callbackError: new Error(marker) });
  await assert.rejects(createService(provider).uploadImage(uploadArgs()), (error) => {
    assert.equal(error.message.includes(marker), false);
    assert.equal(JSON.stringify(error).includes(marker), false);
    assert.equal(error.cause, undefined);
    return true;
  });
});

test('service has no HTTP, authentication, or database dependency and does not retry', () => {
  const source = require('node:fs').readFileSync(require.resolve('../src/services/imageStorageService'), 'utf8');
  assert.doesNotMatch(source, /express|shared[\\/]db|require\([^)]*(?:auth|staff)/i);
  assert.doesNotMatch(source, /retry|setInterval|delete_all_resources|delete_resources_by_prefix/i);
});
