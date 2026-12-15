const unwrap = (response) => {
  const payload = response?.data;
  if (!payload || payload.success !== true || !Object.hasOwn(payload, 'data')) {
    throw new Error(payload?.message || 'The Page Settings API returned an unexpected response.');
  }
  return payload.data;
};

export const createPageSettingsApi = (client) => ({
  async list() {
    const data = unwrap(await client.get('/admin/website-contents'));
    if (!Array.isArray(data)) throw new Error('The Page Settings API returned an invalid content list.');
    return data;
  },
  async get(contentKey) {
    return unwrap(await client.get(`/admin/website-contents/${encodeURIComponent(contentKey)}`));
  },
  async saveDraft(contentKey, content, expectedVersion) {
    return unwrap(await client.put(`/admin/website-contents/${encodeURIComponent(contentKey)}/draft`, { content, expectedVersion }));
  },
  async publish(contentKey, expectedVersion) {
    return unwrap(await client.post(`/admin/website-contents/${encodeURIComponent(contentKey)}/publish`, { expectedVersion }));
  },
});
