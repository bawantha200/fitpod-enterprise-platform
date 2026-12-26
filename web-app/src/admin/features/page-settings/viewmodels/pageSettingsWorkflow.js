import { contentTargetDefinitions, validateContentTarget } from '../models/pageSettingsModel.js';
import { sameDraft } from '../models/pageSettingsRecovery.js';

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
  if (error?.websiteContent?.code === 'UNREGISTERED_MANAGED_IMAGE') return 'Use an image uploaded through Page Settings or restore an approved image reference.';
  if (status === 413) return 'The content is too large to save. Reduce the content size and try again.';
  if (status === 400 || error?.kind === 'input') return 'The content request was rejected. Review the content fields and try again.';
  if (status === 401 || error?.kind === 'unauthorized') return 'Your Admin session has expired. Sign in again to continue.';
  if (status === 403 || error?.kind === 'forbidden') return 'Your account is not authorized to manage website content.';
  if (status === 404) return 'This website content record was not found. Refresh the content list before continuing.';
  if (status === 409) return 'This database draft changed since it was loaded. Refresh the server version and review it before saving or publishing.';
  if (status === 429) return 'Too many requests. Wait before trying again.';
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
    recordErrors: {},
    savingByTarget: {},
    publishingByTarget: {},
    refreshingByTarget: {},
    errorByTarget: {},
    successByTarget: {},
    conflictByTarget: {},
    uncertainByTarget: {},
    fieldErrorsByTarget: {},
  };
  let loadSequence = 0;
  let loadController;
  const refreshSequences = new Map();
  const refreshControllers = new Map();
  const mutationLocks = new Set();
  const targetRequests = new Map();
  const markTargetRequest = (key) => targetRequests.set(key, (targetRequests.get(key) || 0) + 1);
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
    const status = error?.status ?? error?.response?.status;
    patchTarget('errorByTarget', key, error?.kind === 'cancelled'
      ? 'The database operation was interrupted. Refresh the server version before trying again.'
      : requestErrorMessage(error));
    patchTarget('successByTarget', key, '');
    patchTarget('uncertainByTarget', key, !status || status >= 500);
    if (status === 409) patchTarget('conflictByTarget', key, true);
    if (status === 404) patchTarget('recordErrors', key, requestErrorMessage(error));
    patchTarget('fieldErrorsByTarget', key, Object.fromEntries(
      (error?.websiteContent?.errors || []).map(({ field, message }) => [field.slice('sections.'.length), message])
    ));
    throw error;
  };

  return {
    snapshot,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    clearMessage: clearTargetMessage,
    markConflict(key) { patchTarget('conflictByTarget', key, true); },
    async load() {
      if (!available) return null;
      loadController?.abort();
      const controller = new AbortController();
      loadController = controller;
      const requestId = ++loadSequence;
      const requestsAtStart = new Map(targetRequests);
      const busyAtStart = new Set([...mutationLocks, ...refreshControllers.keys()]);
      publishState({ loading: true, connection: 'loading', loadError: '' });
      try {
        const rows = await api.list(controller.signal);
        if (controller.signal.aborted || requestId !== loadSequence) return null;
        const records = { ...state.records };
        const recordErrors = { ...state.recordErrors };
        for (const { id } of contentTargetDefinitions) {
          if (busyAtStart.has(id) || requestsAtStart.get(id) !== targetRequests.get(id)) continue;
          const matches = rows.filter((row) => row?.content_key === id);
          try {
            if (!matches.length) throw new Error(`The Page Settings API did not return ${id}.`);
            if (matches.length > 1) throw new Error(`The Page Settings API returned duplicate ${id} records.`);
            records[id] = validateRecord(matches[0], id);
            delete recordErrors[id];
          } catch (error) {
            delete records[id];
            recordErrors[id] = error.message;
          }
        }
        publishState({ records, recordErrors, loading: false, connection: 'available', loadError: '' });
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
      markTargetRequest(contentKey);
      const requestId = (refreshSequences.get(contentKey) || 0) + 1;
      refreshSequences.set(contentKey, requestId);
      patchTarget('refreshingByTarget', contentKey, true);
      try {
        const record = validateRecord(await api.get(contentKey, controller.signal), contentKey);
        if (controller.signal.aborted || refreshSequences.get(contentKey) !== requestId) return null;
        publishState({ records: { ...state.records, [contentKey]: record } });
        patchTarget('recordErrors', contentKey, '');
        patchTarget('conflictByTarget', contentKey, false);
        patchTarget('uncertainByTarget', contentKey, false);
        patchTarget('errorByTarget', contentKey, '');
        patchTarget('successByTarget', contentKey, 'Latest database version loaded. Your editor changes were kept.');
        return record;
      } catch (error) {
        if (controller.signal.aborted || refreshSequences.get(contentKey) !== requestId || error?.kind === 'cancelled') return null;
        patchTarget('recordErrors', contentKey, requestErrorMessage(error));
        throw error;
      } finally {
        if (refreshSequences.get(contentKey) === requestId) {
          refreshControllers.delete(contentKey);
          patchTarget('refreshingByTarget', contentKey, false);
        }
      }
    },
    async saveDraft(contentKey, content, expectedVersion) {
      if (!available) throw unavailableError();
      if (mutationLocks.has(contentKey) || refreshControllers.has(contentKey)) return null;
      const record = state.records[contentKey];
      if (!record || state.recordErrors[contentKey]) throw new Error('Load the database version before saving a draft.');
      if (state.uncertainByTarget[contentKey] || state.conflictByTarget[contentKey]) {
        throw new Error('Refresh and review the database version before saving a draft.');
      }
      if (expectedVersion !== record.version) throw new Error('Load and review the database version before saving a draft.');
      const errors = validateContentTarget(contentKey, content);
      if (Object.keys(errors).length) throw new Error('Fix Page Settings validation errors before saving to the database.');
      mutationLocks.add(contentKey);
      markTargetRequest(contentKey);
      patchTarget('fieldErrorsByTarget', contentKey, {});
      patchTarget('savingByTarget', contentKey, true);
      clearTargetMessage(contentKey);
      try {
        const saved = validateRecord(await api.saveDraft(contentKey, clone(content), expectedVersion), contentKey);
        if (saved.id !== record.id || saved.version !== expectedVersion + 1 || !sameDraft(saved.draft_content, content)) {
          throw new Error('The server did not confirm the submitted draft. Refresh before trying again.');
        }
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
    async publish(contentKey, expectedVersion) {
      if (!available) throw unavailableError();
      if (mutationLocks.has(contentKey) || refreshControllers.has(contentKey)) return null;
      const record = state.records[contentKey];
      if (!record || state.recordErrors[contentKey]) throw new Error('Load the database version before publishing.');
      if (!Number.isSafeInteger(expectedVersion) || expectedVersion !== record.version) {
        throw new Error('The database version changed after the publish confirmation opened. Refresh and review it before publishing.');
      }
      if (state.uncertainByTarget[contentKey] || state.conflictByTarget[contentKey]) throw new Error('Refresh and review the database version before publishing.');
      mutationLocks.add(contentKey);
      markTargetRequest(contentKey);
      patchTarget('fieldErrorsByTarget', contentKey, {});
      patchTarget('publishingByTarget', contentKey, true);
      clearTargetMessage(contentKey);
      try {
        const published = validateRecord(await api.publish(contentKey, expectedVersion), contentKey);
        if (published.id !== record.id || published.version !== expectedVersion + 1 || published.published_version !== published.version
          || !sameDraft(published.draft_content, record.draft_content) || !sameDraft(published.published_content, record.draft_content)) {
          throw new Error('The server did not confirm publication of the reviewed draft. Refresh before trying again.');
        }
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
