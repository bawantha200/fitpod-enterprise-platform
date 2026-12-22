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
  };
};
