import { contentTargetDefinitions, validateContentTarget } from '../models/pageSettingsModel.js';

const clone = (value) => JSON.parse(JSON.stringify(value));
const unavailableMessage = 'Admin Page Settings API is unavailable until verified Admin authorization is integrated.';

const validateRecord = (record, expectedKey) => {
  if (!record || typeof record.id !== 'string' || record.content_key !== expectedKey
    || !Number.isSafeInteger(record.version) || record.version < 1
    || typeof record.created_at !== 'string' || typeof record.updated_at !== 'string'
    || !record.draft_content || typeof record.draft_content !== 'object' || Array.isArray(record.draft_content)) {
    throw new Error(`The Page Settings API returned an invalid record for ${expectedKey}.`);
  }
  const errors = validateContentTarget(expectedKey, record.draft_content);
  if (Object.keys(errors).length) throw new Error(`The server draft for ${expectedKey} does not match the approved content structure.`);
  const unpublished = record.published_content === null && record.published_version === null && record.published_at === null;
  const published = record.published_content && typeof record.published_content === 'object'
    && !Array.isArray(record.published_content) && Number.isSafeInteger(record.published_version)
    && record.published_version > 0 && record.published_version <= record.version && typeof record.published_at === 'string';
  if (!unpublished && !published) throw new Error(`The Page Settings API returned inconsistent publication metadata for ${expectedKey}.`);
  if (published && Object.keys(validateContentTarget(expectedKey, record.published_content)).length) {
    throw new Error(`The published content for ${expectedKey} does not match the approved content structure.`);
  }
  return record;
};

const requestErrorMessage = (error) => {
  const status = error?.status ?? error?.response?.status;
  if (error?.kind === 'cancelled') return '';
  if (status === 400 || error?.kind === 'input') return 'The content request was rejected. Review the content fields and try again.';
  if (status === 401 || error?.kind === 'unauthorized') return 'Your Admin session has expired. Sign in again to continue.';
  if (status === 403 || error?.kind === 'forbidden') return 'Your account is not authorized to manage website content.';
  if (status === 404) return 'This website content record was not found. Refresh the content list before continuing.';
  if (status === 409) return 'This database draft changed since it was loaded. Refresh the server version and review it before saving or publishing.';
  if (status === 413) return 'The content is too large to save. Reduce the content size and try again.';
  if (status === 503 || error?.kind === 'unavailable') return 'The website content service is temporarily unavailable. Retry in a moment.';
  if (error?.kind === 'network') return 'Could not reach the website content service. Check the connection and retry.';
  if (status >= 500 || error?.kind === 'failed' || error?.kind === 'response') return 'The server could not complete the website content request.';
  return error?.message || 'The Page Settings request failed.';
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
    uncertainByTarget: {},
  };
  let loadSequence = 0;
  let loadController;
  const refreshSequences = new Map();
  const refreshControllers = new Map();
  const mutationLocks = new Set();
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
    if (error?.kind === 'cancelled') return;
    const isConflict = error?.status === 409 || error?.response?.status === 409;
    const message = requestErrorMessage(error);
    patchTarget('errorByTarget', key, message);
    patchTarget('successByTarget', key, '');
    patchTarget('uncertainByTarget', key, true);
    if (isConflict) {
      patchTarget('conflictByTarget', key, true);
    }
    throw error;
  };

  return {
    snapshot,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    clearMessage: clearTargetMessage,
    async load() {
      if (!available) return null;
      loadController?.abort();
      const controller = new AbortController();
      loadController = controller;
      const requestId = ++loadSequence;
      publishState({ loading: true, connection: 'loading', loadError: '' });
      try {
        const rows = await api.list(controller.signal);
        if (controller.signal.aborted || requestId !== loadSequence) return null;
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
        if (controller.signal.aborted || requestId !== loadSequence || error?.kind === 'cancelled') return null;
        publishState({ loading: false, connection: 'error', loadError: requestErrorMessage(error) });
        return null;
      } finally {
        if (requestId === loadSequence) loadController = undefined;
      }
    },
    async refresh(contentKey) {
      if (!available) throw unavailableError();
      if (mutationLocks.has(contentKey)) return null;
      refreshControllers.get(contentKey)?.abort();
      const controller = new AbortController();
      refreshControllers.set(contentKey, controller);
      const requestId = (refreshSequences.get(contentKey) || 0) + 1;
      refreshSequences.set(contentKey, requestId);
      patchTarget('refreshingByTarget', contentKey, true);
      try {
        const record = validateRecord(await api.get(contentKey, controller.signal), contentKey);
        if (controller.signal.aborted || refreshSequences.get(contentKey) !== requestId) return null;
        publishState({ records: { ...state.records, [contentKey]: record } });
        patchTarget('conflictByTarget', contentKey, false);
        patchTarget('uncertainByTarget', contentKey, false);
        patchTarget('errorByTarget', contentKey, '');
        patchTarget('successByTarget', contentKey, 'Latest database version loaded. Your editor changes were kept; review them before saving.');
        return record;
      } catch (error) {
        if (controller.signal.aborted || refreshSequences.get(contentKey) !== requestId || error?.kind === 'cancelled') return null;
        patchTarget('uncertainByTarget', contentKey, true);
        reportFailure(contentKey, error);
      } finally {
        if (refreshSequences.get(contentKey) === requestId) {
          refreshControllers.delete(contentKey);
          patchTarget('refreshingByTarget', contentKey, false);
        }
      }
    },
    async saveDraft(contentKey, content, expectedVersion = state.records[contentKey]?.version) {
      if (!available) throw unavailableError();
      if (mutationLocks.has(contentKey)) return null;
      const record = state.records[contentKey];
      if (!record) throw new Error('Load the database version before saving a draft.');
      if (state.uncertainByTarget[contentKey] || state.conflictByTarget[contentKey]) {
        throw new Error('Refresh and review the database version before saving a draft.');
      }
      if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) throw new Error('Load and review the database version before saving a draft.');
      const errors = validateContentTarget(contentKey, content);
      if (Object.keys(errors).length) throw new Error('Fix Page Settings validation errors before saving to the database.');
      mutationLocks.add(contentKey);
      patchTarget('savingByTarget', contentKey, true);
      clearTargetMessage(contentKey);
      try {
        const saved = validateRecord(await api.saveDraft(contentKey, clone(content), expectedVersion), contentKey);
        publishState({ records: { ...state.records, [contentKey]: saved }, conflictByTarget: { ...state.conflictByTarget, [contentKey]: false } });
        patchTarget('uncertainByTarget', contentKey, false);
        patchTarget('successByTarget', contentKey, `Database draft saved at version ${saved.version}. It has not been published.`);
        return saved;
      } catch (error) {
        reportFailure(contentKey, error);
      } finally {
        mutationLocks.delete(contentKey);
        patchTarget('savingByTarget', contentKey, false);
      }
    },
    async publish(contentKey, expectedVersion = state.records[contentKey]?.version) {
      if (!available) throw unavailableError();
      if (mutationLocks.has(contentKey)) return null;
      const record = state.records[contentKey];
      if (!record) throw new Error('Load the database version before publishing.');
      if (!Number.isSafeInteger(expectedVersion) || expectedVersion !== record.version) {
        throw new Error('The database version changed after the publish confirmation opened. Refresh and review it before publishing.');
      }
      if (state.uncertainByTarget[contentKey] || state.conflictByTarget[contentKey]) throw new Error('Refresh and review the database version before publishing.');
      mutationLocks.add(contentKey);
      patchTarget('publishingByTarget', contentKey, true);
      clearTargetMessage(contentKey);
      try {
        const published = validateRecord(await api.publish(contentKey, expectedVersion), contentKey);
        publishState({ records: { ...state.records, [contentKey]: published }, conflictByTarget: { ...state.conflictByTarget, [contentKey]: false } });
        patchTarget('uncertainByTarget', contentKey, false);
        patchTarget('successByTarget', contentKey, `Database draft published at version ${published.published_version}.`);
        return published;
      } catch (error) {
        reportFailure(contentKey, error);
      } finally {
        mutationLocks.delete(contentKey);
        patchTarget('publishingByTarget', contentKey, false);
      }
    },
  };
};

export { unavailableMessage as pageSettingsUnavailableMessage };
