import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useAdminSession } from '../../../auth/adminSessionContext.js';
import {
  contentTargetDefinitions,
  createInitialContentForTarget,
  parseDevelopmentDraft,
  validateContentSection,
  validateContentTarget,
} from '../models/pageSettingsModel';
import { createPageSettingsApi, pageSettingsApiAvailable } from '../services/pageSettingsApi';
import {
  createPageSettingsImageUploadGuard,
  getPageSettingsImageFieldPath,
  validatePageSettingsImageFile,
} from '../services/pageSettingsImageUpload.js';
import { createPageSettingsWorkflow } from './pageSettingsWorkflow';
import { MAX_WEBSITE_CONTENT_BYTES } from '../../../../shared/models/website-content/websiteContentContract.js';
import { applyDraftReview, draftBaseline, matchesDraftBaseline, reviewDraft, sameDraft } from '../models/pageSettingsRecovery.js';
import { classifyPageSettingsUploadError } from '../services/pageSettingsUploadErrors.js';

const clone = (value) => JSON.parse(JSON.stringify(value));
const pathSegments = (path) => path.replace(/\[(\d+)\]/g, '.$1').split('.');
const readPath = (value, path) => pathSegments(path).reduce((current, key) => current?.[key], value);

const readDevelopmentDrafts = () => Object.fromEntries(contentTargetDefinitions.map((target) => {
  if (!import.meta.env.DEV) {
    return [target.id, null];
  }
  try {
    const raw = window.localStorage.getItem(target.draftKey);
    return [target.id, raw == null ? null : { ...parseDevelopmentDraft(target.id, raw), raw }];
  } catch {
    return [target.id, {
      error: 'The local development draft could not be read.',
      raw: null,
    }];
  }
}));

export default function usePageSettings() {
  const { session } = useAdminSession();
  const api = useMemo(() => createPageSettingsApi(session.request), [session]);
  const apiAvailable = pageSettingsApiAvailable;
  const [localDraftByTarget, setLocalDraftByTarget] = useState(readDevelopmentDrafts);
  const [workflow] = useState(() => createPageSettingsWorkflow({ api, available: apiAvailable }));
  const workflowState = useSyncExternalStore(workflow.subscribe, workflow.snapshot, workflow.snapshot);
  const editedTargetsRef = useRef(new Set());
  const initializedTargetsRef = useRef(new Set());
  const [contentByTarget, setContentByTarget] = useState(() => Object.fromEntries(
    contentTargetDefinitions.map(({ id }) => [id, createInitialContentForTarget(id)])
  ));
  const targetEditRevisionRef = useRef({});
  const [imageUploadGuard] = useState(() => createPageSettingsImageUploadGuard('home'));
  const [imageUploadByField, setImageUploadByField] = useState({});
  const [baselineByTarget, setBaselineByTarget] = useState({});
  const [selectedTargetId, setSelectedTargetId] = useState('home');
  const [retryVersion, setRetryVersion] = useState(0);
  const [selectedSectionId, setSelectedSectionId] = useState('hero');
  const [previewOpen, setPreviewOpen] = useState(true);
  const [validationErrorsByTarget, setValidationErrorsByTarget] = useState(() => Object.fromEntries(
    contentTargetDefinitions.map(({ id }) => [id, {}])
  ));
  const [errorByTarget, setErrorByTarget] = useState(() => Object.fromEntries(
    contentTargetDefinitions.map(({ id }) => [id, ''])
  ));
  const [successByTarget, setSuccessByTarget] = useState(() => Object.fromEntries(
    contentTargetDefinitions.map(({ id }) => [id, ''])
  ));
  const adoptRecord = useCallback((targetId, record, next = record.draft_content) => {
    initializedTargetsRef.current.add(targetId);
    targetEditRevisionRef.current[targetId] = (targetEditRevisionRef.current[targetId] || 0) + 1;
    setContentByTarget((current) => ({ ...current, [targetId]: clone(next) }));
    setBaselineByTarget((current) => ({ ...current, [targetId]: draftBaseline(record) }));
    setValidationErrorsByTarget((current) => ({ ...current, [targetId]: {} }));
    setErrorByTarget((current) => ({ ...current, [targetId]: '' }));
  }, []);

  useEffect(() => {
    if (!apiAvailable) return undefined;
    let active = true;
    workflow.load().then((records) => {
      if (!active || !records) return;
      Object.entries(records).forEach(([id, record]) => {
        if (!initializedTargetsRef.current.has(id) && !editedTargetsRef.current.has(id)) adoptRecord(id, record);
      });
    });
    return () => { active = false; };
  }, [adoptRecord, apiAvailable, retryVersion, workflow]);

  const selectedTarget = contentTargetDefinitions.find(({ id }) => id === selectedTargetId) || contentTargetDefinitions[0];
  const content = contentByTarget[selectedTarget.id];
  const baseline = baselineByTarget[selectedTarget.id];
  const savedContent = baseline?.draft_content ?? createInitialContentForTarget(selectedTarget.id);
  const sections = selectedTarget.sectionDefinitions;
  const selectedSection = sections.find(({ id }) => id === selectedSectionId) || sections[0];
  const sectionContent = content.sections[selectedSection.id];
  const validationErrors = validationErrorsByTarget[selectedTarget.id];
  const selectedSectionErrors = Object.fromEntries(
    Object.entries(validationErrors)
      .filter(([key]) => key.startsWith(`${selectedSection.id}.`))
      .map(([key, message]) => [key.slice(selectedSection.id.length + 1), message])
  );
  const hasUnsavedChanges = !sameDraft(content, savedContent);
  const serverRecord = workflowState.records[selectedTarget.id] || null;
  const recordError = workflowState.recordErrors[selectedTarget.id];
  const apiConnection = workflowState.connection;
  const versionConflict = Boolean(workflowState.conflictByTarget[selectedTarget.id]);
  const databaseUncertain = Boolean(workflowState.uncertainByTarget[selectedTarget.id]);
  const databaseRefreshing = Boolean(workflowState.refreshingByTarget[selectedTarget.id]);
  const canReview = Boolean(apiConnection === 'available' && serverRecord && !recordError && !versionConflict && !databaseUncertain && !databaseRefreshing
    && !workflowState.savingByTarget[selectedTarget.id] && !workflowState.publishingByTarget[selectedTarget.id]);
  const reviewRequired = Boolean(serverRecord && !matchesDraftBaseline(baseline, serverRecord));
  const databaseRecordReady = apiAvailable && apiConnection === 'available' && canReview && !reviewRequired;
  const hasDatabaseChanges = Boolean(serverRecord && !sameDraft(content, serverRecord.draft_content));
  const localDraft = localDraftByTarget[selectedTarget.id];
  const browserDraftCompatible = Boolean(localDraft && !localDraft.error && matchesDraftBaseline(localDraft.base, serverRecord));
  const unsavedChangesByTarget = Object.fromEntries(contentTargetDefinitions.map(({ id }) => [
    id,
    !sameDraft(contentByTarget[id], baselineByTarget[id]?.draft_content ?? createInitialContentForTarget(id)),
  ]));

  const updateSection = (sectionId, updater) => {
    editedTargetsRef.current.add(selectedTarget.id);
    targetEditRevisionRef.current[selectedTarget.id] = (targetEditRevisionRef.current[selectedTarget.id] || 0) + 1;
    workflow.clearMessage(selectedTarget.id);
    setContentByTarget((current) => ({
      ...current,
      [selectedTarget.id]: {
        ...current[selectedTarget.id],
        sections: { ...current[selectedTarget.id].sections, [sectionId]: updater(current[selectedTarget.id].sections[sectionId]) },
      },
    }));
    setSuccessByTarget((current) => ({ ...current, [selectedTarget.id]: '' }));
    setErrorByTarget((current) => ({ ...current, [selectedTarget.id]: '' }));
  };

  const clearFieldError = (path) => setValidationErrorsByTarget((current) => {
    const next = { ...current[selectedTarget.id] };
    delete next[`${selectedSection.id}.${path}`];
    return { ...current, [selectedTarget.id]: next };
  });

  const updateField = (field, value) => {
    clearFieldError(field);
    updateSection(selectedSection.id, (current) => ({ ...current, [field]: value }));
  };

  const updateItemField = (collection, index, field, value) => {
    clearFieldError(field == null ? `${collection}.${index}` : `${collection}.${index}.${field}`);
    updateSection(selectedSection.id, (current) => ({
      ...current,
      [collection]: current[collection].map((item, itemIndex) => {
        if (itemIndex !== index) return item;
        return field == null ? value : { ...item, [field]: value };
      }),
    }));
  };

  const updateSectionCollection = (collection, value) => {
    clearFieldError(collection);
    updateSection(selectedSection.id, (current) => ({ ...current, [collection]: value }));
  };

  const setImageReferenceForTarget = (targetId, fieldPath, value) => {
    const segments = pathSegments(fieldPath);
    editedTargetsRef.current.add(targetId);
    targetEditRevisionRef.current[targetId] = (targetEditRevisionRef.current[targetId] || 0) + 1;
    workflow.clearMessage(targetId);
    setContentByTarget((current) => {
      const nextContent = clone(current[targetId]);
      const cursor = segments.slice(0, -1).reduce((value, segment) => value[segment], nextContent);
      cursor[segments.at(-1)] = value;
      return { ...current, [targetId]: nextContent };
    });
    const errorPath = segments.slice(1).join('.').replace(/\[(\d+)\]/g, '.$1');
    setValidationErrorsByTarget((current) => {
      const next = { ...current[targetId] };
      delete next[errorPath];
      return { ...current, [targetId]: next };
    });
    setSuccessByTarget((current) => ({ ...current, [targetId]: '' }));
    setErrorByTarget((current) => ({ ...current, [targetId]: '' }));
  };

  const updateImageReference = (fieldPath, value) => setImageReferenceForTarget(selectedTarget.id, fieldPath, value);
  const resetImageReference = (fieldPath) => {
    const defaultValue = readPath(createInitialContentForTarget(selectedTarget.id), fieldPath);
    if (typeof defaultValue === 'string') setImageReferenceForTarget(selectedTarget.id, fieldPath, defaultValue);
  };

  const imageUploadStateKey = (targetId, fieldPath) => `${targetId}\u0000${fieldPath}`;
  const uploadImageForField = async (fieldPath, file) => {
    const targetId = selectedTarget.id;
    const stateKey = imageUploadStateKey(targetId, fieldPath);
    if (imageUploadByField[stateKey]?.status === 'uncertain') return false;
    const fileCheck = validatePageSettingsImageFile(file);
    if (!fileCheck.valid) {
      setImageUploadByField((current) => ({ ...current, [stateKey]: { status: 'error', message: fileCheck.error } }));
      return false;
    }
    const expectedVersion = baseline?.version;
    if (!databaseRecordReady) {
      setImageUploadByField((current) => ({ ...current, [stateKey]: {
        status: 'error', message: 'Load and review the current database version before uploading an image.',
      } }));
      return false;
    }
    const ticket = imageUploadGuard.begin(targetId, fieldPath);
    if (!ticket) return false;
    const startingRevision = targetEditRevisionRef.current[targetId] || 0;
    setImageUploadByField((current) => ({ ...current, [stateKey]: { status: 'uploading', message: '' } }));
    try {
      const result = await api.uploadImage(targetId, fieldPath, expectedVersion, file);
      if (imageUploadGuard.isCurrent(ticket)
        && (targetEditRevisionRef.current[targetId] || 0) === startingRevision
        && matchesDraftBaseline(baseline, workflow.snapshot().records[targetId])) {
        setImageReferenceForTarget(targetId, fieldPath, result.secureUrl);
        setImageUploadByField((current) => ({ ...current, [stateKey]: { status: 'success', message: 'Uploaded to the editor. Save Draft explicitly to store this image reference.', secureUrl: result.secureUrl } }));
      } else {
        setImageUploadByField((current) => ({ ...current, [stateKey]: {
          status: 'stale', message: 'Upload completed after the editor changed. Apply it only after returning to this field.', secureUrl: result.secureUrl,
        } }));
      }
      return true;
    } catch (error) {
      const failure = classifyPageSettingsUploadError(error);
      if (failure.status === 'conflict') workflow.markConflict(targetId);
      setImageUploadByField((current) => ({ ...current, [stateKey]: failure }));
      return false;
    } finally {
      imageUploadGuard.end(ticket);
    }
  };

  const applyCompletedImageUpload = (targetId, fieldPath, secureUrl) => {
    if (selectedTargetId !== targetId || !databaseRecordReady) return false;
    setImageReferenceForTarget(targetId, fieldPath, secureUrl);
    setImageUploadByField((current) => ({ ...current, [imageUploadStateKey(targetId, fieldPath)]: {
      status: 'success', message: 'Uploaded image added to the editor. Save Draft explicitly to store this image reference.', secureUrl,
    } }));
    return true;
  };

  const selectPage = (targetId) => {
    const target = contentTargetDefinitions.find(({ id }) => id === targetId);
    if (!target) return;
    imageUploadGuard.select(target.id);
    setSelectedTargetId(target.id);
    setSelectedSectionId(target.sectionDefinitions[0].id);
  };

  const selectSection = (sectionId) => {
    if (!sections.some((section) => section.id === sectionId)) return;
    // Edits remain stored independently per target when moving between Home and shared Footer.
    setSelectedSectionId(sectionId);
  };

  const resetSection = () => {
    const defaults = createInitialContentForTarget(selectedTarget.id).sections[selectedSection.id];
    updateSection(selectedSection.id, () => clone(defaults));
    setValidationErrorsByTarget((current) => ({
      ...current,
      [selectedTarget.id]: Object.fromEntries(Object.entries(current[selectedTarget.id])
        .filter(([key]) => !key.startsWith(`${selectedSection.id}.`))),
    }));
    setSuccessByTarget((current) => ({
      ...current,
      [selectedTarget.id]: `${selectedSection.label} reset to source defaults in the editor. Save Draft to keep this change in the database.`,
    }));
  };

  const discardChanges = () => {
    targetEditRevisionRef.current[selectedTarget.id] = (targetEditRevisionRef.current[selectedTarget.id] || 0) + 1;
    workflow.clearMessage(selectedTarget.id);
    if (!baseline) editedTargetsRef.current.delete(selectedTarget.id);
    setContentByTarget((current) => ({ ...current, [selectedTarget.id]: clone(savedContent) }));
    setValidationErrorsByTarget((current) => ({ ...current, [selectedTarget.id]: {} }));
    setErrorByTarget((current) => ({ ...current, [selectedTarget.id]: '' }));
    setSuccessByTarget((current) => ({
      ...current,
      [selectedTarget.id]: 'Unsaved edits discarded. The editor returned to its loaded baseline.',
    }));
  };

  const saveDevelopmentDraft = () => {
    workflow.clearMessage(selectedTarget.id);
    if (!import.meta.env.DEV) {
      setErrorByTarget((current) => ({ ...current, [selectedTarget.id]: 'Local development drafts are disabled outside development builds.' }));
      setSuccessByTarget((current) => ({ ...current, [selectedTarget.id]: '' }));
      return false;
    }
    const errors = validateContentTarget(selectedTarget.id, content);
    setValidationErrorsByTarget((current) => ({ ...current, [selectedTarget.id]: errors }));
    if (Object.keys(errors).length) {
      setErrorByTarget((current) => ({ ...current, [selectedTarget.id]: 'Fix the validation errors before saving this local development draft.' }));
      setSuccessByTarget((current) => ({ ...current, [selectedTarget.id]: '' }));
      return false;
    }
    const savedAt = new Date().toISOString();
    try {
      const payload = { ...content, savedAt, base: baseline ?? null };
      const raw = JSON.stringify(payload);
      if (window.localStorage.getItem(selectedTarget.draftKey) !== (localDraft?.raw ?? null)) {
        throw new Error('Browser draft changed in another tab.');
      }
      window.localStorage.setItem(selectedTarget.draftKey, raw);
      setLocalDraftByTarget((current) => ({
        ...current, [selectedTarget.id]: { content, base: baseline ?? null, savedAt, raw, error: '' },
      }));
      setErrorByTarget((current) => ({ ...current, [selectedTarget.id]: '' }));
      setSuccessByTarget((current) => ({
        ...current,
        [selectedTarget.id]: `Saved as a local development draft. This does not update Neon or publish the ${selectedTarget.label}.`,
      }));
      return true;
    } catch {
      setErrorByTarget((current) => ({ ...current, [selectedTarget.id]: 'Could not save the local draft in this browser. Your current edits remain open.' }));
      setSuccessByTarget((current) => ({ ...current, [selectedTarget.id]: '' }));
      return false;
    }
  };

  const saveDatabaseDraft = async () => {
    const targetId = selectedTarget.id;
    if (imageUploadGuard.hasPending(targetId)) {
      setErrorByTarget((current) => ({ ...current, [targetId]: 'Wait for this image upload to finish before saving the database draft.' }));
      return false;
    }
    if (!databaseRecordReady) {
      setErrorByTarget((current) => ({
        ...current,
        [targetId]: 'Refresh and review the current database record before saving.',
      }));
      return false;
    }
    setSuccessByTarget((current) => ({ ...current, [selectedTarget.id]: '' }));
    const errors = validateContentTarget(targetId, content);
    setValidationErrorsByTarget((current) => ({ ...current, [targetId]: errors }));
    if (Object.keys(errors).length) {
      setErrorByTarget((current) => ({ ...current, [targetId]: 'Fix the validation errors before saving to the database.' }));
      return false;
    }
    const expectedVersion = baseline.version;
    if (new TextEncoder().encode(JSON.stringify({ content, expectedVersion })).length > MAX_WEBSITE_CONTENT_BYTES) {
      setErrorByTarget((current) => ({ ...current, [targetId]: 'The draft exceeds the request size limit. Shorten the content and try again.' }));
      return false;
    }
    try {
      const saved = await workflow.saveDraft(targetId, content, expectedVersion);
      if (!saved) return false;
      setBaselineByTarget((current) => ({ ...current, [targetId]: draftBaseline(saved) }));
      setErrorByTarget((current) => ({ ...current, [targetId]: '' }));
      return true;
    } catch {
      const errors = workflow.snapshot().fieldErrorsByTarget[targetId];
      if (errors) setValidationErrorsByTarget((current) => ({ ...current, [targetId]: errors }));
      return false;
    }
  };

  const publishDatabaseDraft = async (confirmation) => {
    const targetId = confirmation?.contentKey ?? selectedTarget.id;
    if (imageUploadGuard.hasPending(targetId)) {
      setErrorByTarget((current) => ({ ...current, [targetId]: 'Wait for this image upload to finish before publishing.' }));
      return false;
    }
    if (targetId !== selectedTarget.id) {
      setErrorByTarget((current) => ({ ...current, [targetId]: 'The selected content changed after confirmation opened. Reopen the publish confirmation for the intended page.' }));
      return false;
    }
    if (!databaseRecordReady || hasDatabaseChanges) {
      const message = !apiAvailable || apiConnection !== 'available' || !serverRecord
        ? 'Load a current database record before publishing.'
        : versionConflict || workflowState.uncertainByTarget[targetId]
          ? 'Refresh and review the database version before publishing.'
          : 'Save your current edits to the database draft before publishing.';
      setErrorByTarget((current) => ({ ...current, [targetId]: message }));
      return false;
    }
    try {
      const published = await workflow.publish(targetId, confirmation?.expectedVersion);
      if (!published) return false;
      setBaselineByTarget((current) => ({ ...current, [targetId]: draftBaseline(published) }));
      return true;
    } catch {
      const errors = workflow.snapshot().fieldErrorsByTarget[targetId];
      if (errors) setValidationErrorsByTarget((current) => ({ ...current, [targetId]: errors }));
      return false;
    }
  };

  const refreshDatabaseVersion = async () => {
    const targetId = selectedTarget.id;
    try {
      const refreshed = await workflow.refresh(targetId);
      if (!refreshed) return false;
      // Refresh must leave an open editor on its original baseline until review.
      if (!initializedTargetsRef.current.has(targetId) && !editedTargetsRef.current.has(targetId)) adoptRecord(targetId, refreshed);
      return true;
    } catch {
      return false;
    }
  };

  const retryDatabaseLoad = () => setRetryVersion((current) => current + 1);

  const loadDatabaseDraftIntoEditor = () => {
    if (!canReview || workflow.snapshot().records[selectedTarget.id] !== serverRecord) return false;
    workflow.clearMessage(selectedTarget.id);
    adoptRecord(selectedTarget.id, serverRecord);
    setSuccessByTarget((current) => ({ ...current, [selectedTarget.id]: 'Database draft loaded into the editor.' }));
    return true;
  };

  const getDraftReview = (source) => {
    if (!canReview || (source === 'browser' && (!localDraft || localDraft.error))) return null;
    const local = source === 'browser' ? localDraft.content : content;
    const base = source === 'browser' ? localDraft.base : baseline;
    return { ...reviewDraft(base, local, serverRecord), targetId: selectedTarget.id, record: serverRecord, local, source };
  };

  const reconcileDraft = (review, selected) => {
    const targetId = selectedTarget.id;
    const currentLocal = review.source === 'browser' ? localDraft?.content : content;
    if (!canReview || review.targetId !== targetId || review.record !== workflow.snapshot().records[targetId]
      || !sameDraft(review.local, currentLocal)) return false;
    const next = applyDraftReview(review.record, review.fields, selected);
    workflow.clearMessage(targetId);
    adoptRecord(targetId, review.record, next);
    setSuccessByTarget((current) => ({ ...current, [targetId]: 'Review applied in the editor. Save Draft to update the database.' }));
    return true;
  };

  const discardBrowserDraft = () => {
    if (localDraft?.raw == null) return false;
    try {
      if (window.localStorage.getItem(selectedTarget.draftKey) !== localDraft.raw) {
        throw new Error('Browser draft changed in another tab.');
      }
      window.localStorage.removeItem(selectedTarget.draftKey);
      setLocalDraftByTarget((current) => ({ ...current, [selectedTarget.id]: null }));
      return true;
    } catch {
      setErrorByTarget((current) => ({ ...current, [selectedTarget.id]: 'The browser draft could not be removed. Reload to check the stored copy.' }));
      return false;
    }
  };

  const validateCurrentSection = () => {
    const errors = validateContentSection(selectedTarget.id, selectedSection.id, sectionContent);
    setValidationErrorsByTarget((current) => {
      const next = Object.fromEntries(Object.entries(current[selectedTarget.id])
        .filter(([key]) => !key.startsWith(`${selectedSection.id}.`)));
      Object.entries(errors).forEach(([field, message]) => { next[`${selectedSection.id}.${field}`] = message; });
      return { ...current, [selectedTarget.id]: next };
    });
    setSuccessByTarget((current) => ({
      ...current,
      [selectedTarget.id]: Object.keys(errors).length ? '' : 'Section content is valid.',
    }));
    return errors;
  };

  return {
    content,
    selectedPageId: selectedTarget.id,
    selectedTarget,
    targets: contentTargetDefinitions,
    sections,
    selectedSection,
    selectedSectionId: selectedSection.id,
    sectionContent,
    selectedSectionErrors,
    validationErrors,
    hasUnsavedChanges,
    unsavedChangesByTarget,
    previewOpen,
    developmentMode: import.meta.env.DEV,
    error: workflowState.errorByTarget[selectedTarget.id] || errorByTarget[selectedTarget.id] || (!apiAvailable ? workflowState.loadError : ''),
    success: workflowState.successByTarget[selectedTarget.id] || successByTarget[selectedTarget.id],
    apiConnection: workflowState.connection,
    apiLoading: workflowState.loading,
    apiLoadError: workflowState.loadError,
    serverRecord,
    databaseRecordReady,
    databaseUncertain,
    recordError,
    canReview,
    reviewRequired,
    serverVersion: serverRecord?.version ?? null,
    isPublished: Boolean(serverRecord?.published_content),
    publishedVersion: serverRecord?.published_version ?? null,
    localDraft,
    browserDraftCompatible,
    hasDatabaseChanges,
    databaseSaving: Boolean(workflowState.savingByTarget[selectedTarget.id]),
    databasePublishing: Boolean(workflowState.publishingByTarget[selectedTarget.id]),
    databaseRefreshing,
    imageUploadByField,
    imageUploadInProgress: imageUploadGuard.hasPending(selectedTarget.id),
    versionConflict,
    retryDatabaseLoad,
    selectPage,
    selectSection,
    updateField,
    updateItemField,
    updateSectionCollection,
    getImageFieldPath: (sectionId, fieldKey, index) => getPageSettingsImageFieldPath(selectedTarget.id, sectionId, fieldKey, index),
    updateImageReference,
    resetImageReference,
    uploadImageForField,
    applyCompletedImageUpload,
    validateSection: validateCurrentSection,
    resetSection,
    discardChanges,
    saveDevelopmentDraft,
    saveDatabaseDraft,
    publishDatabaseDraft,
    refreshDatabaseVersion,
    loadDatabaseDraftIntoEditor,
    getDraftReview,
    reconcileDraft,
    discardBrowserDraft,
    setPreviewOpen,
  };
}
