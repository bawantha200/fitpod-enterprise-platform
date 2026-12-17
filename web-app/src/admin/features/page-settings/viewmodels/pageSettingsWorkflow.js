import { contentTargetDefinitions, validateContentTarget } from '../models/pageSettingsModel.js';

const clone = (value) => JSON.parse(JSON.stringify(value));
const unavailableMessage = 'Admin Page Settings API is unavailable until verified Admin authorization is integrated.';

const validateRecord = (record, expectedKey) => {
  if (!record || record.content_key !== expectedKey || !Number.isSafeInteger(record.version) || record.version < 1
    || !record.draft_content || typeof record.draft_content !== 'object' || Array.isArray(record.draft_content)) {
    throw new Error(`The Page Settings API returned an invalid record for ${expectedKey}.`);
  }
  const errors = validateContentTarget(expectedKey, record.draft_content);
  if (Object.keys(errors).length) throw new Error(`The server draft for ${expectedKey} does not match the approved content structure.`);
  return record;
};

export const createPageSettingsWorkflow = ({ api, available = false }) => {
  const listeners = new Set();
  let state = {
    available,
    connection: available ? 'idle' : 'unavailable',
    loading: false,
    loadError: available ? '' : unavailableMessage,
    records: {},
    savingByTarget: {},
    publishingByTarget: {},
    refreshingByTarget: {},
    errorByTarget: {},
    successByTarget: {},
    conflictByTarget: {},
  };
  const snapshot = () => state;
  const publishState = (patch) => {
    state = { ...state, ...patch };
    listeners.forEach((listener) => listener());
  };
  const patchTarget = (field, key, value) => publishState({
    [field]: { ...state[field], [key]: value },
  });
  const clearTargetMessage = (key) => publishState({
    errorByTarget: { ...state.errorByTarget, [key]: '' },
    successByTarget: { ...state.successByTarget, [key]: '' },
  });
  const unavailableError = () => new Error(unavailableMessage);
  const reportFailure = (key, error) => {
    const isConflict = error?.response?.status === 409 || error?.status === 409;
    const body = error?.response?.data;
    const message = isConflict
      ? 'This database draft changed elsewhere. Your edits are still here. Refresh the server version, review the changes, then save again.'
      : body?.message || error?.message || 'Page Settings request failed. Your edits are still here.';
    patchTarget('errorByTarget', key, message);
    patchTarget('successByTarget', key, '');
    if (isConflict) patchTarget('conflictByTarget', key, true);
    throw error;
  };

  return {
    snapshot,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    clearMessage: clearTargetMessage,
    async load() {
      if (!available) return null;
      publishState({ loading: true, connection: 'loading', loadError: '' });
      try {
        const rows = await api.list();
        const records = {};
        rows.forEach((record) => {
          if (records[record?.content_key]) throw new Error(`The Page Settings API returned duplicate ${record.content_key} records.`);
          records[record?.content_key] = validateRecord(record, record?.content_key);
        });
        const missing = contentTargetDefinitions.find(({ id }) => !records[id]);
        if (missing) throw new Error(`The Page Settings API did not return ${missing.id}.`);
        publishState({ records, loading: false, connection: 'available', loadError: '' });
        return records;
      } catch (error) {
        publishState({ loading: false, connection: 'error', loadError: error?.response?.data?.message || error?.message || 'Unable to load Page Settings.' });
        return null;
      }
    },
    async refresh(contentKey) {
      if (!available) throw unavailableError();
      patchTarget('refreshingByTarget', contentKey, true);
      try {
        const record = validateRecord(await api.get(contentKey), contentKey);
        publishState({ records: { ...state.records, [contentKey]: record } });
        patchTarget('conflictByTarget', contentKey, false);
        patchTarget('errorByTarget', contentKey, '');
        patchTarget('successByTarget', contentKey, 'Latest database version loaded. Your editor changes were kept; review them before saving.');
        return record;
      } catch (error) {
        reportFailure(contentKey, error);
      } finally {
        patchTarget('refreshingByTarget', contentKey, false);
      }
    },
    async saveDraft(contentKey, content) {
      if (!available) throw unavailableError();
      const record = state.records[contentKey];
      if (!record) throw new Error('Load the database version before saving a draft.');
      const errors = validateContentTarget(contentKey, content);
      if (Object.keys(errors).length) throw new Error('Fix Page Settings validation errors before saving to the database.');
      patchTarget('savingByTarget', contentKey, true);
      clearTargetMessage(contentKey);
      try {
        const saved = validateRecord(await api.saveDraft(contentKey, clone(content), record.version), contentKey);
        publishState({ records: { ...state.records, [contentKey]: saved }, conflictByTarget: { ...state.conflictByTarget, [contentKey]: false } });
        patchTarget('successByTarget', contentKey, `Database draft saved at version ${saved.version}. It has not been published.`);
        return saved;
      } catch (error) {
        reportFailure(contentKey, error);
      } finally {
        patchTarget('savingByTarget', contentKey, false);
      }
    },
    async publish(contentKey) {
      if (!available) throw unavailableError();
      const record = state.records[contentKey];
      if (!record) throw new Error('Load the database version before publishing.');
      patchTarget('publishingByTarget', contentKey, true);
      clearTargetMessage(contentKey);
      try {
        const published = validateRecord(await api.publish(contentKey, record.version), contentKey);
        publishState({ records: { ...state.records, [contentKey]: published }, conflictByTarget: { ...state.conflictByTarget, [contentKey]: false } });
        patchTarget('successByTarget', contentKey, `Database draft published at version ${published.published_version}.`);
        return published;
      } catch (error) {
        reportFailure(contentKey, error);
      } finally {
        patchTarget('publishingByTarget', contentKey, false);
      }
    },
  };
};

export { unavailableMessage as pageSettingsUnavailableMessage };
