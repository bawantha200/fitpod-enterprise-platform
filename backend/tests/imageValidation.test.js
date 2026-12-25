const test = require('node:test');
const assert = require('node:assert/strict');
const sharp = require('sharp');
const {
  MAX_CONCURRENT_VALIDATIONS,
  MAX_HEIGHT,
  MAX_IMAGE_BYTES,
  MAX_PIXELS,
  MAX_WIDTH,
  createImageValidator,
  prepareImageForStorage,
  validateImage,
} = require('../src/shared/validation/imageValidation');

const createRaster = async (format, width = 8, height = 6) => sharp({
  create: { width, height, channels: 3, background: { r: 45, g: 110, b: 180 } },
}).toFormat(format).toBuffer();

const pngChunks = (buffer) => {
  const chunks = [];
  let offset = 8;
  while (offset + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    chunks.push({ type, data: Buffer.from(data) });
    offset += length + 12;
    if (type === 'IEND') break;
  }
  return chunks;
};

const crc32 = (buffer) => {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
};

const makePngChunk = (type, data) => {
  const typeBuffer = Buffer.from(type, 'ascii');
  const header = Buffer.alloc(4);
  header.writeUInt32BE(data.length);
  const crcInput = Buffer.concat([typeBuffer, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(crcInput));
  return Buffer.concat([header, typeBuffer, data, crc]);
};

const makeFrameControl = (sequence, width, height) => {
  const data = Buffer.alloc(26);
  data.writeUInt32BE(sequence, 0);
  data.writeUInt32BE(width, 4);
  data.writeUInt32BE(height, 8);
  data.writeUInt16BE(1, 20);
  data.writeUInt16BE(10, 22);
  return data;
};

const makeAnimatedPng = (staticPng) => {
  const chunks = pngChunks(staticPng);
  const header = chunks.find(({ type }) => type === 'IHDR').data;
  const imageData = chunks.find(({ type }) => type === 'IDAT').data;
  const end = Buffer.alloc(0);
  const animationControl = Buffer.alloc(8);
  animationControl.writeUInt32BE(2, 0);
  animationControl.writeUInt32BE(0, 4);
  const frameData = Buffer.concat([Buffer.from([0, 0, 0, 2]), imageData]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    makePngChunk('IHDR', header),
    makePngChunk('acTL', animationControl),
    makePngChunk('fcTL', makeFrameControl(0, header.readUInt32BE(0), header.readUInt32BE(4))),
    makePngChunk('IDAT', imageData),
    makePngChunk('fcTL', makeFrameControl(1, header.readUInt32BE(0), header.readUInt32BE(4))),
    makePngChunk('fdAT', frameData),
    makePngChunk('IEND', end),
  ]);
};

const makeWebpChunk = (type, data) => {
  const head = Buffer.alloc(8);
  head.write(type, 0, 4, 'ascii');
  head.writeUInt32LE(data.length, 4);
  return Buffer.concat([head, data, data.length % 2 ? Buffer.from([0]) : Buffer.alloc(0)]);
};

const makeAnimatedWebp = (staticWebp) => {
  const chunks = [];
  let offset = 12;
  while (offset + 8 <= staticWebp.length) {
    const type = staticWebp.toString('ascii', offset, offset + 4);
    const length = staticWebp.readUInt32LE(offset + 4);
    const data = staticWebp.subarray(offset + 8, offset + 8 + length);
    if (type === 'VP8 ' || type === 'VP8L') chunks.push({ type, data: Buffer.from(data) });
    offset += 8 + length + (length % 2);
  }
  const frame = chunks.find(({ type }) => type === 'VP8 ' || type === 'VP8L');
  if (!frame) throw new Error('Generated WebP did not contain a supported frame chunk.');
  const metadata = awaitableWebpMetadata(staticWebp);
  const vp8x = Buffer.alloc(10);
  vp8x[0] = 0x02;
  vp8x.writeUIntLE(metadata.width - 1, 4, 3);
  vp8x.writeUIntLE(metadata.height - 1, 7, 3);
  const animation = Buffer.alloc(6);
  const frameHeader = Buffer.alloc(16);
  frameHeader.writeUIntLE(metadata.width - 1, 6, 3);
  frameHeader.writeUIntLE(metadata.height - 1, 9, 3);
  frameHeader.writeUIntLE(100, 12, 3);
  const framePayload = Buffer.concat([frameHeader, makeWebpChunk(frame.type, frame.data)]);
  const imageChunks = [makeWebpChunk('VP8X', vp8x), makeWebpChunk('ANIM', animation), makeWebpChunk('ANMF', framePayload), makeWebpChunk('ANMF', framePayload)];
  const body = Buffer.concat([Buffer.from('WEBP'), ...imageChunks]);
  const riff = Buffer.alloc(8);
  riff.write('RIFF', 0, 4, 'ascii');
  riff.writeUInt32LE(body.length, 4);
  return Buffer.concat([riff, body]);
};

const awaitableWebpMetadata = (buffer) => {
  const offset = 12;
  const type = buffer.toString('ascii', offset, offset + 4);
  const length = buffer.readUInt32LE(offset + 4);
  if (type === 'VP8X' && length === 10) {
    const data = offset + 8;
    return { width: buffer.readUIntLE(data + 4, 3) + 1, height: buffer.readUIntLE(data + 7, 3) + 1 };
  }
  // The test fixture is generated from the known 8x6 dimensions below.
  return { width: 8, height: 6 };
};

const makeFakeSharp = ({
  metadata = { format: 'png', width: 8, height: 6, channels: 3, depth: 'uchar', pages: 1,
    autoOrient: { width: 8, height: 6 } },
  decodeError,
  metadataError,
  onOptions,
  gate,
  decodedInfo,
  decodedBufferLength,
} = {}) => (buffer, options) => {
  onOptions?.(options);
  return {
    async metadata() {
      if (gate) await gate;
      if (metadataError) throw metadataError;
      return metadata;
    },
    rotate() { return this; },
    raw() { return this; },
    async toBuffer() {
      if (decodeError) throw decodeError;
      const width = metadata.autoOrient?.width || metadata.width;
      const height = metadata.autoOrient?.height || metadata.height;
      const channels = metadata.channels;
      return {
        data: Buffer.alloc(decodedBufferLength ?? width * height * channels),
        info: decodedInfo || { width, height, channels },
      };
    },
  };
};

const expectValidationCode = async (operation, code) => {
  await assert.rejects(operation, (error) => {
    assert.equal(error.code, code);
    assert.equal(typeof error.statusCode, 'number');
    assert.equal(error.message.includes('sharp'), false);
    assert.equal(error.stack?.includes('node_modules'), false);
    return true;
  });
};

for (const [format, mimeType] of [['jpeg', 'image/jpeg'], ['png', 'image/png'], ['webp', 'image/webp']]) {
  test(`valid ${format.toUpperCase()} is identified, fully decoded, and normalized`, async () => {
    const buffer = await createRaster(format);
    const result = await validateImage({ buffer, declaredMimeType: mimeType, filename: `misleading.${format}` });
    assert.deepEqual(result, {
      valid: true, format, mimeType, bytes: buffer.length, width: 8, height: 6, frames: 1,
    });
  });
}

test('filename is optional and is not used to identify image format', async () => {
  const buffer = await createRaster('png');
  assert.equal((await validateImage({ buffer })).format, 'png');
  assert.equal((await validateImage({ buffer, filename: 'photo.exe' })).format, 'png');
});

test('non-Buffer, empty, path, URL, and oversized input are rejected', async () => {
  for (const buffer of [undefined, 'hello', new Uint8Array([1]), 'C:\\images\\x.png', 'https://example.test/x.png']) {
    await expectValidationCode(validateImage({ buffer }), 'INVALID_IMAGE');
  }
  await expectValidationCode(validateImage({ buffer: Buffer.alloc(0) }), 'INVALID_IMAGE');
  await expectValidationCode(validateImage({ buffer: Buffer.alloc(MAX_IMAGE_BYTES + 1) }), 'IMAGE_FILE_TOO_LARGE');
});

test('exact maximum input bytes are accepted through an injected decoder boundary test', async () => {
  const png = await createRaster('png');
  const padding = makePngChunk('tEXt', Buffer.alloc(MAX_IMAGE_BYTES - png.length - 12));
  const chunks = pngChunks(png);
  const exactBoundary = Buffer.concat([
    png.subarray(0, 8),
    ...chunks.slice(0, -1).map(({ type, data }) => makePngChunk(type, data)),
    padding,
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);
  assert.equal(exactBoundary.length, MAX_IMAGE_BYTES);
  const validator = createImageValidator({ sharpImpl: makeFakeSharp() });
  const result = await validator({ buffer: exactBoundary });
  assert.equal(result.bytes, MAX_IMAGE_BYTES);
  assert.equal(result.valid, true);
});

test('invalid filename types and decoder format mismatches are rejected', async () => {
  const png = await createRaster('png');
  await expectValidationCode(validateImage({ buffer: png, filename: 12 }), 'INVALID_IMAGE');
  const mismatch = createImageValidator({ sharpImpl: makeFakeSharp({ metadata: {
    format: 'jpeg', width: 8, height: 6, channels: 3, depth: 'uchar', pages: 1,
    autoOrient: { width: 8, height: 6 },
  } }) });
  await expectValidationCode(mismatch({ buffer: png }), 'INVALID_IMAGE');
});

test('unsupported declared MIME and signature/MIME mismatches are rejected', async () => {
  const jpeg = await createRaster('jpeg');
  const png = await createRaster('png');
  await expectValidationCode(validateImage({ buffer: jpeg, declaredMimeType: 'image/gif' }), 'IMAGE_MIME_TYPE_MISMATCH');
  await expectValidationCode(validateImage({ buffer: jpeg, declaredMimeType: 'image/png' }), 'IMAGE_MIME_TYPE_MISMATCH');
  await expectValidationCode(validateImage({ buffer: png, declaredMimeType: 123 }), 'IMAGE_MIME_TYPE_MISMATCH');
});

test('text, SVG, GIF, PDF, and random bytes are rejected before Sharp decoding', async () => {
  const unsupported = [
    Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
    Buffer.from('GIF89a'), Buffer.from('%PDF-1.7'), Buffer.from([1, 9, 4, 7, 12]), Buffer.from('plain text'),
  ];
  let decoderCalls = 0;
  const validator = createImageValidator({ sharpImpl: (...args) => { decoderCalls += 1; return sharp(...args); } });
  for (const buffer of unsupported) await expectValidationCode(validator({ buffer }), 'UNSUPPORTED_IMAGE_FORMAT');
  assert.equal(decoderCalls, 0);
});

test('valid-looking PNG signature with malformed container data is rejected', async () => {
  const buffer = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16)]);
  await expectValidationCode(validateImage({ buffer }), 'INVALID_IMAGE');
});

test('truncated JPEG, PNG, and WebP are rejected', async () => {
  for (const format of ['jpeg', 'png', 'webp']) {
    const buffer = await createRaster(format);
    await expectValidationCode(validateImage({ buffer: buffer.subarray(0, buffer.length - 2) }), 'INVALID_IMAGE');
  }
});

test('metadata-readable PNG with damaged compressed pixels is rejected by full strict decoding', async () => {
  const original = await createRaster('png');
  const chunks = pngChunks(original);
  const imageData = chunks.find(({ type }) => type === 'IDAT').data;
  imageData[Math.floor(imageData.length / 2)] ^= 0xff;
  const corrupted = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    ...chunks.map(({ type, data }) => makePngChunk(type, data)),
  ]);
  const metadata = await sharp(corrupted, { failOn: 'warning', limitInputPixels: MAX_PIXELS, unlimited: false }).metadata();
  assert.equal(metadata.format, 'png');
  await expectValidationCode(validateImage({ buffer: corrupted }), 'INVALID_IMAGE');
});

test('oversized width and height are rejected from metadata without decoding large pixel buffers', async () => {
  await expectValidationCode(validateImage({ buffer: await createRaster('png', MAX_WIDTH + 1, 1) }), 'IMAGE_DIMENSIONS_EXCEEDED');
  await expectValidationCode(validateImage({ buffer: await createRaster('png', 1, MAX_HEIGHT + 1) }), 'IMAGE_DIMENSIONS_EXCEEDED');
});

test('pixel limit is enforced alongside axis limits', async () => {
  const metadata = {
    format: 'png', width: MAX_WIDTH, height: MAX_HEIGHT + 1, channels: 3, depth: 'uchar', pages: 1,
    autoOrient: { width: MAX_WIDTH, height: MAX_HEIGHT + 1 },
  };
  const validator = createImageValidator({ sharpImpl: makeFakeSharp({ metadata }) });
  const png = await createRaster('png');
  await expectValidationCode(validator({ buffer: png }), 'IMAGE_DIMENSIONS_EXCEEDED');
  assert.equal(MAX_WIDTH * MAX_HEIGHT, MAX_PIXELS);
});

test('animated WebP is rejected from its bounded RIFF animation chunks', async () => {
  const staticWebp = await createRaster('webp');
  const animated = makeAnimatedWebp(staticWebp);
  const sharpMetadata = await sharp(animated, { animated: true, failOn: 'warning', limitInputPixels: MAX_PIXELS, unlimited: false }).metadata();
  assert.equal(sharpMetadata.format, 'webp');
  assert.equal(sharpMetadata.pages, 2);
  await expectValidationCode(validateImage({ buffer: animated, declaredMimeType: 'image/webp' }), 'ANIMATED_IMAGE_NOT_ALLOWED');
});

test('animated PNG/APNG is rejected from animation-control chunks', async () => {
  const staticPng = await createRaster('png');
  const animated = makeAnimatedPng(staticPng);
  const sharpMetadata = await sharp(animated, { failOn: 'warning', limitInputPixels: MAX_PIXELS, unlimited: false }).metadata();
  assert.equal(sharpMetadata.format, 'png');
  await expectValidationCode(validateImage({ buffer: animated, declaredMimeType: 'image/png' }), 'ANIMATED_IMAGE_NOT_ALLOWED');
});

test('malformed APNG and WebP animation lengths fail closed', async () => {
  const png = await createRaster('png');
  const malformedPng = Buffer.from(makeAnimatedPng(png));
  malformedPng.writeUInt32BE(0xffffffff, 8);
  await expectValidationCode(validateImage({ buffer: malformedPng }), 'INVALID_IMAGE');

  const webp = Buffer.from(makeAnimatedWebp(await createRaster('webp')));
  webp.writeUInt32LE(0xffffffff, 16);
  await expectValidationCode(validateImage({ buffer: webp }), 'INVALID_IMAGE');
});

test('multi-page metadata is rejected and static PNG/WebP remain accepted', async () => {
  const png = await createRaster('png');
  const multiPageValidator = createImageValidator({
    sharpImpl: makeFakeSharp({ metadata: {
      format: 'png', width: 8, height: 6, channels: 3, depth: 'uchar', pages: 2,
      autoOrient: { width: 8, height: 6 },
    } }),
  });
  await expectValidationCode(multiPageValidator({ buffer: png }), 'ANIMATED_IMAGE_NOT_ALLOWED');
  assert.equal((await validateImage({ buffer: png })).frames, 1);
  assert.equal((await validateImage({ buffer: await createRaster('webp') })).frames, 1);
});

test('Sharp receives explicit strict decoder and pixel-limit settings and a full decode occurs', async () => {
  const observed = [];
  const validator = createImageValidator({ sharpImpl: makeFakeSharp({ onOptions: (options) => observed.push(options) }) });
  await validator({ buffer: await createRaster('png') });
  assert.equal(observed.length, 2);
  for (const options of observed) {
    assert.equal(options.failOn, 'warning');
    assert.equal(options.limitInputPixels, MAX_PIXELS);
    assert.equal(options.unlimited, false);
    assert.equal(options.animated, false);
  }
});

test('missing dimensions, unsupported channels, and unsupported sample depth are rejected', async () => {
  const png = await createRaster('png');
  for (const metadata of [
    { format: 'png', width: 8, height: undefined, channels: 3, depth: 'uchar', pages: 1 },
    { format: 'png', width: 8, height: 6, channels: 5, depth: 'uchar', pages: 1 },
    { format: 'png', width: 8, height: 6, channels: 3, depth: 'ushort', pages: 1 },
  ]) {
    const validator = createImageValidator({ sharpImpl: makeFakeSharp({ metadata }) });
    await expectValidationCode(validator({ buffer: png }), 'INVALID_IMAGE');
  }
});

test('orientation-aware dimensions are enforced and normalized oriented dimensions are returned', async () => {
  const png = await createRaster('png');
  const validOriented = createImageValidator({ sharpImpl: makeFakeSharp({ metadata: {
    format: 'png', width: 8, height: 6, orientation: 6, channels: 3, depth: 'uchar', pages: 1,
    autoOrient: { width: 6, height: 8 },
  } }) });
  const result = await validOriented({ buffer: png });
  assert.equal(result.width, 6);
  assert.equal(result.height, 8);

  const tooWide = createImageValidator({ sharpImpl: makeFakeSharp({ metadata: {
    format: 'png', width: 8, height: 6, channels: 3, depth: 'uchar', pages: 1,
    autoOrient: { width: MAX_WIDTH + 1, height: 6 },
  } }) });
  await expectValidationCode(tooWide({ buffer: png }), 'IMAGE_DIMENSIONS_EXCEEDED');
});

test('decoded dimensions and byte length must agree with validated metadata', async () => {
  const png = await createRaster('png');
  const dimensionMismatch = createImageValidator({ sharpImpl: makeFakeSharp({
    decodedInfo: { width: 9, height: 6, channels: 3 },
  }) });
  await expectValidationCode(dimensionMismatch({ buffer: png }), 'INVALID_IMAGE');
  const byteMismatch = createImageValidator({ sharpImpl: makeFakeSharp({ decodedBufferLength: 1 }) });
  await expectValidationCode(byteMismatch({ buffer: png }), 'INVALID_IMAGE');
});

test('decoder failures are sanitized and capacity is released after rejection', async () => {
  const png = await createRaster('png');
  let failDecode = true;
  const validator = createImageValidator({ sharpImpl: (...args) => makeFakeSharp({
    decodeError: failDecode ? new Error('native decoder path secret') : undefined,
  })(...args) });
  await expectValidationCode(validator({ buffer: png }), 'INVALID_IMAGE');
  failDecode = false;
  assert.equal((await validator({ buffer: png })).valid, true);
});

test('concurrency is capped and excess work is rejected immediately', async () => {
  assert.equal(MAX_CONCURRENT_VALIDATIONS, 2);
  const png = await createRaster('png');
  let release;
  let enteredCount = 0;
  let notifyBothEntered;
  const bothEntered = new Promise((resolve) => { notifyBothEntered = resolve; });
  const gate = new Promise((resolve) => { release = resolve; });
  const validator = createImageValidator({
    sharpImpl: makeFakeSharp({ onOptions: () => {
      enteredCount += 1;
      if (enteredCount === 2) notifyBothEntered();
    }, gate }),
    maxConcurrent: 2,
  });
  const first = validator({ buffer: png });
  const second = validator({ buffer: png });
  await bothEntered;
  assert.equal(enteredCount, 2);
  await expectValidationCode(validator({ buffer: png }), 'IMAGE_VALIDATION_BUSY');
  release();
  await Promise.all([first, second]);
  assert.equal((await validator({ buffer: png })).valid, true);
});

test('the concurrency cap is shared across independent validator instances', async () => {
  const png = await createRaster('png');
  let release;
  let notifyBothEntered;
  let entered = 0;
  const gate = new Promise((resolve) => { release = resolve; });
  const bothEntered = new Promise((resolve) => { notifyBothEntered = resolve; });
  const sharpImpl = makeFakeSharp({ onOptions: () => {
    entered += 1;
    if (entered === 2) notifyBothEntered();
  }, gate });
  const firstInstance = createImageValidator({ sharpImpl, maxConcurrent: 2 });
  const secondInstance = createImageValidator({ sharpImpl, maxConcurrent: 2 });
  const first = firstInstance({ buffer: png });
  const second = firstInstance({ buffer: png });
  await bothEntered;
  await expectValidationCode(secondInstance({ buffer: png }), 'IMAGE_VALIDATION_BUSY');
  release();
  await Promise.all([first, second]);
});

test('capacity is released after a synchronous decoder failure', async () => {
  const png = await createRaster('png');
  let shouldThrow = true;
  const validator = createImageValidator({ sharpImpl: (...args) => {
    if (shouldThrow) throw new Error('synthetic synchronous decoder marker');
    return makeFakeSharp()(...args);
  }, maxConcurrent: 1 });
  await expectValidationCode(validator({ buffer: png }), 'INVALID_IMAGE');
  shouldThrow = false;
  assert.equal((await validator({ buffer: png })).valid, true);
});

test('concurrency capacity is released after metadata failure', async () => {
  const png = await createRaster('png');
  let fail = true;
  const validator = createImageValidator({
    sharpImpl: (...args) => makeFakeSharp({ metadataError: fail ? new Error('native error') : undefined })(...args),
    maxConcurrent: 1,
  });
  await expectValidationCode(validator({ buffer: png }), 'INVALID_IMAGE');
  fail = false;
  assert.equal((await validator({ buffer: png })).valid, true);
});

test('validation errors have safe messages and no decoder exception details', async () => {
  const png = await createRaster('png');
  const validator = createImageValidator({ sharpImpl: (...args) => makeFakeSharp({
    metadataError: new Error('D:\\private\\native\\secret path'),
  })(...args) });
  await assert.rejects(validator({ buffer: png }), (error) => {
    assert.equal(error.code, 'INVALID_IMAGE');
    assert.equal(error.statusCode, 400);
    assert.equal(error.message.includes('private'), false);
    assert.equal(JSON.stringify(error).includes('native'), false);
    assert.equal(error.cause, undefined);
    return true;
  });
});

test('validator has no database, HTTP, or network dependency', () => {
  const fs = require('node:fs');
  const source = fs.readFileSync(require.resolve('../src/shared/validation/imageValidation'), 'utf8');
  assert.doesNotMatch(source, /express|fetch\(|https?\.request|shared[\\/]db|require\([^)]*(?:auth|staff)/i);
});

test('canonical storage image removes metadata and applies EXIF orientation', async () => {
  const source = await sharp({ create: { width: 12, height: 8, channels: 3, background: 'orange' } })
    .jpeg().withMetadata({ orientation: 6 }).toBuffer();
  const prepared = await prepareImageForStorage({ buffer: source, declaredMimeType: 'image/jpeg' });
  const metadata = await sharp(prepared.canonicalBuffer).metadata();
  assert.equal(prepared.valid, true);
  assert.equal(prepared.width, 8);
  assert.equal(prepared.height, 12);
  assert.equal(metadata.orientation, undefined);
  assert.equal(metadata.exif, undefined);
  assert.equal(metadata.format, 'jpeg');
});
