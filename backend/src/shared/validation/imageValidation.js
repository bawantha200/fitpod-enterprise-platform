const sharp = require('sharp');

const MAX_IMAGE_BYTES = 5_242_880;
const MAX_WIDTH = 4096;
const MAX_HEIGHT = 4096;
const MAX_PIXELS = 16_777_216;
const MAX_CONCURRENT_VALIDATIONS = 2;
const MAX_CONTAINER_CHUNKS = 10_000;

const MIME_TYPES = Object.freeze({
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
});

const ERROR_DEFINITIONS = Object.freeze({
  INVALID_IMAGE: { statusCode: 400, message: 'The supplied image is invalid or unsupported.' },
  IMAGE_FILE_TOO_LARGE: { statusCode: 413, message: 'The image exceeds the maximum allowed file size.' },
  UNSUPPORTED_IMAGE_FORMAT: { statusCode: 415, message: 'Only JPEG, PNG, and WebP images are supported.' },
  IMAGE_MIME_TYPE_MISMATCH: { statusCode: 400, message: 'The declared image MIME type does not match the image data.' },
  IMAGE_DIMENSIONS_EXCEEDED: { statusCode: 413, message: 'The image dimensions exceed the allowed limits.' },
  ANIMATED_IMAGE_NOT_ALLOWED: { statusCode: 400, message: 'Animated and multi-frame images are not supported.' },
  IMAGE_VALIDATION_UNAVAILABLE: { statusCode: 503, message: 'Image validation is temporarily unavailable.' },
  IMAGE_VALIDATION_BUSY: { statusCode: 503, message: 'Image validation is temporarily busy. Try again shortly.' },
});

let activeValidations = 0;

const createImageValidationError = (code) => {
  const definition = ERROR_DEFINITIONS[code] || ERROR_DEFINITIONS.INVALID_IMAGE;
  const error = new Error(definition.message);
  error.name = 'ImageValidationError';
  error.code = ERROR_DEFINITIONS[code] ? code : 'INVALID_IMAGE';
  error.statusCode = definition.statusCode;
  return error;
};

const detectFormat = (buffer) => {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpeg';
  if (buffer.length >= 8
    && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF'
    && buffer.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
};

const inspectPng = (buffer) => {
  let offset = 8;
  let chunks = 0;
  let seenHeader = false;
  let seenData = false;
  let seenAnimationControl = false;
  let seenAnimationFrameChunk = false;
  let ended = false;

  while (offset < buffer.length) {
    chunks += 1;
    if (chunks > MAX_CONTAINER_CHUNKS || buffer.length - offset < 12) {
      throw createImageValidationError('INVALID_IMAGE');
    }
    const dataLength = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    const chunkEnd = offset + 12 + dataLength;
    if (!Number.isSafeInteger(chunkEnd) || chunkEnd > buffer.length) {
      throw createImageValidationError('INVALID_IMAGE');
    }

    if (!seenHeader) {
      if (type !== 'IHDR' || dataLength !== 13) throw createImageValidationError('INVALID_IMAGE');
      seenHeader = true;
    } else if (type === 'IHDR') {
      throw createImageValidationError('INVALID_IMAGE');
    }

    if (type === 'IDAT') seenData = true;
    if (type === 'acTL') {
      if (dataLength !== 8 || seenAnimationControl || seenData) {
        throw createImageValidationError('INVALID_IMAGE');
      }
      if (buffer.readUInt32BE(offset + 8) === 0) throw createImageValidationError('INVALID_IMAGE');
      seenAnimationControl = true;
    }
    if (type === 'fcTL' || type === 'fdAT') {
      if (!seenAnimationControl) throw createImageValidationError('INVALID_IMAGE');
      seenAnimationFrameChunk = true;
    }
    if (type === 'IEND') {
      if (dataLength !== 0 || chunkEnd !== buffer.length) throw createImageValidationError('INVALID_IMAGE');
      ended = true;
      break;
    }
    offset = chunkEnd;
  }

  if (!seenHeader || !seenData || !ended) throw createImageValidationError('INVALID_IMAGE');
  return seenAnimationControl || seenAnimationFrameChunk;
};

const inspectWebp = (buffer) => {
  if (buffer.length < 20) throw createImageValidationError('INVALID_IMAGE');
  const declaredContainerBytes = buffer.readUInt32LE(4) + 8;
  if (declaredContainerBytes !== buffer.length) throw createImageValidationError('INVALID_IMAGE');

  let offset = 12;
  let chunks = 0;
  let hasImageChunk = false;
  let animated = false;
  while (offset < declaredContainerBytes) {
    chunks += 1;
    if (chunks > MAX_CONTAINER_CHUNKS || declaredContainerBytes - offset < 8) {
      throw createImageValidationError('INVALID_IMAGE');
    }
    const type = buffer.toString('ascii', offset, offset + 4);
    const dataLength = buffer.readUInt32LE(offset + 4);
    const dataStart = offset + 8;
    const chunkEnd = dataStart + dataLength + (dataLength % 2);
    if (!Number.isSafeInteger(chunkEnd) || chunkEnd > declaredContainerBytes) {
      throw createImageValidationError('INVALID_IMAGE');
    }

    if (type === 'VP8 ' || type === 'VP8L' || type === 'ANMF') hasImageChunk = true;
    if (type === 'VP8X') {
      if (dataLength !== 10) throw createImageValidationError('INVALID_IMAGE');
      if ((buffer[dataStart] & 0x02) !== 0) animated = true;
    }
    if (type === 'ANIM' || type === 'ANMF') animated = true;
    offset = chunkEnd;
  }
  if (offset !== declaredContainerBytes || !hasImageChunk) throw createImageValidationError('INVALID_IMAGE');
  return animated;
};

const getOrientationDimensions = (metadata) => {
  if (metadata.autoOrient && Number.isInteger(metadata.autoOrient.width)
    && Number.isInteger(metadata.autoOrient.height)) {
    return { width: metadata.autoOrient.width, height: metadata.autoOrient.height };
  }
  const swapsDimensions = [5, 6, 7, 8].includes(metadata.orientation);
  return swapsDimensions
    ? { width: metadata.height, height: metadata.width }
    : { width: metadata.width, height: metadata.height };
};

const validateBufferCore = async ({ buffer, filename, declaredMimeType, sharpImpl }) => {
  if (!Buffer.isBuffer(buffer)) throw createImageValidationError('INVALID_IMAGE');
  if (buffer.length === 0) throw createImageValidationError('INVALID_IMAGE');
  if (buffer.length > MAX_IMAGE_BYTES) throw createImageValidationError('IMAGE_FILE_TOO_LARGE');
  if (filename !== undefined && typeof filename !== 'string') throw createImageValidationError('INVALID_IMAGE');

  const detectedFormat = detectFormat(buffer);
  if (!detectedFormat) throw createImageValidationError('UNSUPPORTED_IMAGE_FORMAT');
  if (declaredMimeType !== undefined) {
    if (typeof declaredMimeType !== 'string') throw createImageValidationError('IMAGE_MIME_TYPE_MISMATCH');
    const declaredType = declaredMimeType.trim().toLowerCase();
    if (!Object.values(MIME_TYPES).includes(declaredType) || declaredType !== MIME_TYPES[detectedFormat]) {
      throw createImageValidationError('IMAGE_MIME_TYPE_MISMATCH');
    }
  }
  if (detectedFormat === 'png' && inspectPng(buffer)) throw createImageValidationError('ANIMATED_IMAGE_NOT_ALLOWED');
  if (detectedFormat === 'webp' && inspectWebp(buffer)) throw createImageValidationError('ANIMATED_IMAGE_NOT_ALLOWED');

  const options = { failOn: 'warning', limitInputPixels: MAX_PIXELS, unlimited: false, animated: false };
  let metadata;
  try { metadata = await sharpImpl(buffer, options).metadata(); }
  catch (_error) { throw createImageValidationError('INVALID_IMAGE'); }
  if (!metadata || metadata.format !== detectedFormat) throw createImageValidationError('INVALID_IMAGE');

  const frames = metadata.pages === undefined ? 1 : metadata.pages;
  if (!Number.isSafeInteger(frames) || frames < 1) throw createImageValidationError('INVALID_IMAGE');
  if (frames !== 1) throw createImageValidationError('ANIMATED_IMAGE_NOT_ALLOWED');

  const rawWidth = metadata.width;
  const rawHeight = metadata.height;
  const oriented = getOrientationDimensions(metadata);
  if (!Number.isSafeInteger(rawWidth) || rawWidth < 1 || !Number.isSafeInteger(rawHeight) || rawHeight < 1
    || !Number.isSafeInteger(oriented.width) || oriented.width < 1
    || !Number.isSafeInteger(oriented.height) || oriented.height < 1) {
    throw createImageValidationError('INVALID_IMAGE');
  }
  if (rawWidth > MAX_WIDTH || rawHeight > MAX_HEIGHT || oriented.width > MAX_WIDTH || oriented.height > MAX_HEIGHT
    || rawWidth * rawHeight > MAX_PIXELS || oriented.width * oriented.height > MAX_PIXELS) {
    throw createImageValidationError('IMAGE_DIMENSIONS_EXCEEDED');
  }
  if (!Number.isSafeInteger(metadata.channels) || metadata.channels < 1 || metadata.channels > 4
    || metadata.depth !== 'uchar') throw createImageValidationError('INVALID_IMAGE');

  let decoded;
  try {
    decoded = await sharpImpl(buffer, options).rotate().raw().toBuffer({ resolveWithObject: true });
  } catch (_error) { throw createImageValidationError('INVALID_IMAGE'); }
  const info = decoded?.info;
  const decodedBytes = decoded?.data?.length;
  if (!info || !Buffer.isBuffer(decoded.data) || info.width !== oriented.width || info.height !== oriented.height
    || !Number.isSafeInteger(info.channels) || info.channels < 1 || info.channels > 4
    || !Number.isSafeInteger(decodedBytes) || decodedBytes > MAX_PIXELS * 4
    || decodedBytes !== info.width * info.height * info.channels) {
    throw createImageValidationError('INVALID_IMAGE');
  }

  return { valid: true, format: detectedFormat, mimeType: MIME_TYPES[detectedFormat], bytes: buffer.length,
    width: oriented.width, height: oriented.height, frames };
};

const createImageValidator = ({ sharpImpl = sharp, maxConcurrent = MAX_CONCURRENT_VALIDATIONS } = {}) => {
  if (typeof sharpImpl !== 'function' || !Number.isSafeInteger(maxConcurrent)
    || maxConcurrent < 1 || maxConcurrent > MAX_CONCURRENT_VALIDATIONS) {
    throw createImageValidationError('IMAGE_VALIDATION_UNAVAILABLE');
  }

  const withCapacity = async (operation) => {
    if (activeValidations >= maxConcurrent) throw createImageValidationError('IMAGE_VALIDATION_BUSY');
    activeValidations += 1;
    try { return await operation(); } finally { activeValidations -= 1; }
  };

  const validateImage = ({ buffer, filename, declaredMimeType } = {}) => withCapacity(
    () => validateBufferCore({ buffer, filename, declaredMimeType, sharpImpl })
  );

  const prepareImageForStorage = ({ buffer, filename, declaredMimeType } = {}) => withCapacity(async () => {
    await validateBufferCore({ buffer, filename, declaredMimeType, sharpImpl });
    let canonicalBuffer;
    try {
      let pipeline = sharpImpl(buffer, { failOn: 'warning', limitInputPixels: MAX_PIXELS, unlimited: false, animated: false }).rotate();
      if (detectFormat(buffer) === 'jpeg') pipeline = pipeline.jpeg({ quality: 90 });
      else if (detectFormat(buffer) === 'png') pipeline = pipeline.png({ compressionLevel: 9 });
      else pipeline = pipeline.webp({ quality: 90 });
      canonicalBuffer = await pipeline.toBuffer();
    } catch (_error) { throw createImageValidationError('INVALID_IMAGE'); }
    if (!Buffer.isBuffer(canonicalBuffer) || canonicalBuffer.length === 0) {
      throw createImageValidationError('INVALID_IMAGE');
    }
    if (canonicalBuffer.length > MAX_IMAGE_BYTES) throw createImageValidationError('IMAGE_FILE_TOO_LARGE');
    const normalized = await validateBufferCore({ buffer: canonicalBuffer, declaredMimeType: MIME_TYPES[detectFormat(canonicalBuffer)], sharpImpl });
    return { ...normalized, canonicalBuffer };
  });

  validateImage.prepareImageForStorage = prepareImageForStorage;

  return validateImage;
};

const validateImage = createImageValidator();
const prepareImageForStorage = validateImage.prepareImageForStorage;

module.exports = {
  MAX_IMAGE_BYTES,
  MAX_WIDTH,
  MAX_HEIGHT,
  MAX_PIXELS,
  MAX_CONCURRENT_VALIDATIONS,
  createImageValidationError,
  createImageValidator,
  validateImage,
  prepareImageForStorage,
};
