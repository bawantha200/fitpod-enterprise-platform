import { PAGE_SETTINGS_IMAGE_FIELDS, validatePageSettingsImageFile } from './pageSettingsImageUpload.js';

const unwrap = (payload) => {
  if (!payload || payload.success !== true || !Object.hasOwn(payload, 'data')) {
    throw new Error(payload?.message || 'The Page Settings API returned an unexpected response.');
  }
  return payload.data;
};
export const createPageSettingsApi = (request) => {
  const send = async (path, method = 'GET', data, signal) => {
    const response = await request({ path, method, data, signal });
    return unwrap(response?.data);
  };

  return {
    async list(signal) {
      const data = await send('/website-contents', 'GET', undefined, signal);
      if (!Array.isArray(data)) throw new Error('The Page Settings API returned an invalid content list.');
      return data;
    },
    async get(contentKey, signal) {
      return send(`/website-contents/${encodeURIComponent(contentKey)}`, 'GET', undefined, signal);
    },
    async saveDraft(contentKey, content, expectedVersion, signal) {
      return send(`/website-contents/${encodeURIComponent(contentKey)}/draft`, 'PUT', { content, expectedVersion }, signal);
    },
    async publish(contentKey, expectedVersion, signal) {
      return send(`/website-contents/${encodeURIComponent(contentKey)}/publish`, 'POST', { expectedVersion }, signal);
    },
    async uploadImage(contentKey, fieldPath, expectedVersion, file, signal) {
      const fileCheck = validatePageSettingsImageFile(file);
      if (!fileCheck.valid) throw new Error(fileCheck.error);
      if (!Object.hasOwn(PAGE_SETTINGS_IMAGE_FIELDS[contentKey] || {}, fieldPath)) {
        throw new Error('This Page Settings field does not support image uploads.');
      }
      if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) {
        throw new Error('Load and review the current database version before uploading an image.');
      }
      const response = await request({
        path: `/website-contents/${encodeURIComponent(contentKey)}/images`,
        method: 'POST',
        data: file,
        signal,
        timeout: 60_000,
        headers: {
          'Content-Type': fileCheck.mimeType,
          'X-Website-Content-Field': fieldPath,
          'X-Website-Content-Version': String(expectedVersion),
        },
      });
      const data = unwrap(response?.data);
      let imageUrl;
      try { imageUrl = new URL(data?.secureUrl); } catch { throw new Error('The image upload returned an invalid secure URL.'); }
      if (imageUrl.protocol !== 'https:' || imageUrl.hostname !== 'res.cloudinary.com'
        || imageUrl.port || imageUrl.username || imageUrl.password || imageUrl.search || imageUrl.hash) {
        throw new Error('The image upload returned an untrusted secure URL.');
      }
      if (!['jpeg', 'png', 'webp'].includes(data.format) || !Number.isSafeInteger(data.bytes)
        || !Number.isSafeInteger(data.width) || !Number.isSafeInteger(data.height)) {
        throw new Error('The image upload returned invalid image metadata.');
      }
      return { secureUrl: imageUrl.href, format: data.format, bytes: data.bytes, width: data.width, height: data.height };
    },
  };
};
