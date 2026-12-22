import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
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

const clone = (value) => JSON.parse(JSON.stringify(value));
const pathSegments = (path) => path.replace(/\[(\d+)\]/g, '.$1').split('.');
const readPath = (value, path) => pathSegments(path).reduce((current, key) => current?.[key], value);

const readDevelopmentDrafts = () => Object.fromEntries(contentTargetDefinitions.map((target) => {
  if (!import.meta.env.DEV) {
    return [target.id, { ...parseDevelopmentDraft(target.id, null), error: '', exists: false }];
  }
  try {
    const raw = window.localStorage.getItem(target.draftKey);
    return [target.id, { ...parseDevelopmentDraft(target.id, raw), exists: raw != null }];
  } catch {
    return [target.id, {
      content: createInitialContentForTarget(target.id),
      savedAt: '',
      error: 'The local development draft could not be read.',
      exists: false,
    }];
  }
}));

export default function usePageSettings() {
  const { session } = useAdminSession();
  const api = useMemo(() => createPageSettingsApi(session.request), [session]);
  const apiAvailable = pageSettingsApiAvailable;
  const [boot] = useState(readDevelopmentDrafts);
  const [workflow] = useState(() => createPageSettingsWorkflow({ api, available: apiAvailable }));
  const workflowState = useSyncExternalStore(workflow.subscribe, workflow.snapshot, workflow.snapshot);
  const editedTargetsRef = useRef(new Set());
  const [contentByTarget, setContentByTarget] = useState(() => Object.fromEntries(
    contentTargetDefinitions.map(({ id }) => [id, clone(boot[id].content)])
  ));
  const targetEditRevisionRef = useRef({});
  const [imageUploadGuard] = useState(() => createPageSettingsImageUploadGuard('home'));
  const [imageUploadByField, setImageUploadByField] = useState({});
  const [savedContentByTarget, setSavedContentByTarget] = useState(() => Object.fromEntries(
    contentTargetDefinitions.map(({ id }) => [id, clone(boot[id].content)])
  ));
  const [draftSavedAtByTarget, setDraftSavedAtByTarget] = useState(() => Object.fromEntries(
    contentTargetDefinitions.map(({ id }) => [id, boot[id].savedAt])
  ));
  const [selectedTargetId, setSelectedTargetId] = useState('home');
  const [retryVersion, setRetryVersion] = useState(0);
  const [editorVersionByTarget, setEditorVersionByTarget] = useState(() => Object.fromEntries(
    contentTargetDefinitions.map(({ id }) => [id, null])
  ));
  const [selectedSectionId, setSelectedSectionId] = useState('hero');
  const [previewOpen, setPreviewOpen] = useState(true);
  const [validationErrorsByTarget, setValidationErrorsByTarget] = useState(() => Object.fromEntries(
    contentTargetDefinitions.map(({ id }) => [id, {}])
  ));
  const [errorByTarget, setErrorByTarget] = useState(() => Object.fromEntries(
    contentTargetDefinitions.map(({ id }) => [id, boot[id].error])
  ));
  const [successByTarget, setSuccessByTarget] = useState(() => Object.fromEntries(
    contentTargetDefinitions.map(({ id }) => [id, ''])
  ));
  const [localDraftByTarget, setLocalDraftByTarget] = useState(() => Object.fromEntries(
    contentTargetDefinitions.map(({ id }) => [id, boot[id].exists ? clone(boot[id].content) : null])
  ));

  useEffect(() => {
    if (!apiAvailable) return undefined;
    let active = true;
    workflow.load().then((records) => {
      if (!active || !records) return;
      const pristineKeys = contentTargetDefinitions
        .filter(({ id }) => !boot[id].exists && !editedTargetsRef.current.has(id))
        .map(({ id }) => id);
      setEditorVersionByTarget((current) => Object.fromEntries(contentTargetDefinitions.map(({ id }) => [
        id, current[id] ?? records[id].version,
      ])));
      if (!pristineKeys.length) return;
      setContentByTarget((current) => ({
        ...current,
        ...Object.fromEntries(pristineKeys.map((id) => [id, clone(records[id].draft_content)])),
      }));
      setSavedContentByTarget((current) => ({
        ...current,
        ...Object.fromEntries(pristineKeys.map((id) => [id, clone(records[id].draft_content)])),
      }));
    });
    return () => { active = false; };
  }, [apiAvailable, boot, retryVersion, workflow]);

  const selectedTarget = contentTargetDefinitions.find(({ id }) => id === selectedTargetId) || contentTargetDefinitions[0];
  const content = contentByTarget[selectedTarget.id];
  const savedContent = savedContentByTarget[selectedTarget.id];
  const sections = selectedTarget.sectionDefinitions;
  const selectedSection = sections.find(({ id }) => id === selectedSectionId) || sections[0];
  const sectionContent = content.sections[selectedSection.id];
  const validationErrors = validationErrorsByTarget[selectedTarget.id];
  const selectedSectionErrors = useMemo(() => Object.fromEntries(
    Object.entries(validationErrors)
      .filter(([key]) => key.startsWith(`${selectedSection.id}.`))
      .map(([key, message]) => [key.slice(selectedSection.id.length + 1), message])
  ), [validationErrors, selectedSection.id]);
  const hasUnsavedChanges = JSON.stringify(content) !== JSON.stringify(savedContent);
  const serverRecord = workflowState.records[selectedTarget.id] || null;
  const apiConnection = workflowState.connection;
  const versionConflict = Boolean(workflowState.conflictByTarget[selectedTarget.id]);
  const hasDatabaseChanges = Boolean(serverRecord && JSON.stringify(content) !== JSON.stringify(serverRecord.draft_content));
  const browserDraftDiffersFromDatabase = Boolean(localDraftByTarget[selectedTarget.id] && serverRecord
    && JSON.stringify(localDraftByTarget[selectedTarget.id]) !== JSON.stringify(serverRecord.draft_content));
  const unsavedChangesByTarget = Object.fromEntries(contentTargetDefinitions.map(({ id }) => [
    id,
    JSON.stringify(contentByTarget[id]) !== JSON.stringify(savedContentByTarget[id]),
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

  const setImageReferenceForTarget = (targetId, fieldPath, value) => {
    const currentContent = contentByTarget[targetId];
    if (!currentContent) return;
    const nextContent = clone(currentContent);
    const segments = pathSegments(fieldPath);
    let cursor = nextContent;
    for (const segment of segments.slice(0, -1)) cursor = cursor[segment];
    cursor[segments.at(-1)] = value;
    editedTargetsRef.current.add(targetId);
    targetEditRevisionRef.current[targetId] = (targetEditRevisionRef.current[targetId] || 0) + 1;
    workflow.clearMessage(targetId);
    setContentByTarget((current) => ({ ...current, [targetId]: nextContent }));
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
    const fileCheck = validatePageSettingsImageFile(file);
    if (!fileCheck.valid) {
      setImageUploadByField((current) => ({ ...current, [stateKey]: { status: 'error', message: fileCheck.error } }));
      return false;
    }
    const record = workflowState.records[targetId];
    const expectedVersion = editorVersionByTarget[targetId] ?? record?.version;
    if (!apiAvailable || workflowState.connection !== 'available' || !record
      || !Number.isSafeInteger(expectedVersion) || workflowState.uncertainByTarget[targetId]
      || workflowState.conflictByTarget[targetId] || workflowState.savingByTarget[targetId]
      || workflowState.publishingByTarget[targetId]) {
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
        && (targetEditRevisionRef.current[targetId] || 0) === startingRevision) {
        setImageReferenceForTarget(targetId, fieldPath, result.secureUrl);
        setImageUploadByField((current) => ({ ...current, [stateKey]: { status: 'success', message: 'Uploaded to the editor. Save Draft explicitly to store this image reference.', secureUrl: result.secureUrl } }));
      } else {
        setImageUploadByField((current) => ({ ...current, [stateKey]: {
          status: 'stale', message: 'Upload completed after the editor changed. Apply it only after returning to this field.', secureUrl: result.secureUrl,
        } }));
      }
      return true;
    } catch (error) {
      const message = error?.status === 413 ? 'Images must be 5 MiB or smaller.'
        : error?.status === 415 ? 'Choose a JPEG, PNG, or WebP image.'
          : error?.status === 409 ? 'The database version changed. Refresh and review it before saving this image.'
            : error?.status === 429 ? 'Too many uploads. Wait before trying again.'
              : error?.status >= 500 ? 'The upload could not be confirmed. Check with an Admin before retrying.'
                : error?.message || 'The image upload failed.';
      setImageUploadByField((current) => ({ ...current, [stateKey]: { status: 'error', message } }));
      return false;
    } finally {
      imageUploadGuard.end(ticket);
    }
  };

  const applyCompletedImageUpload = (targetId, fieldPath, secureUrl) => {
    if (selectedTargetId !== targetId) return false;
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
      [selectedTarget.id]: `${selectedSection.label} reset to the current website content. Save a development draft to keep this reset locally.`,
    }));
  };

  const discardChanges = () => {
    targetEditRevisionRef.current[selectedTarget.id] = (targetEditRevisionRef.current[selectedTarget.id] || 0) + 1;
    setContentByTarget((current) => ({ ...current, [selectedTarget.id]: clone(savedContent) }));
    setValidationErrorsByTarget((current) => ({ ...current, [selectedTarget.id]: {} }));
    setErrorByTarget((current) => ({ ...current, [selectedTarget.id]: '' }));
    setSuccessByTarget((current) => ({
      ...current,
      [selectedTarget.id]: 'Unsaved edits discarded. The saved local draft, if any, is unchanged.',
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
      const payload = { ...content, savedAt };
      window.localStorage.setItem(selectedTarget.draftKey, JSON.stringify(payload));
      setSavedContentByTarget((current) => ({ ...current, [selectedTarget.id]: clone(content) }));
      setLocalDraftByTarget((current) => ({ ...current, [selectedTarget.id]: clone(content) }));
      setDraftSavedAtByTarget((current) => ({ ...current, [selectedTarget.id]: savedAt }));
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
    if (!apiAvailable || apiConnection !== 'available' || !serverRecord
      || workflowState.uncertainByTarget[targetId] || versionConflict) {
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
    const expectedVersion = editorVersionByTarget[targetId] ?? workflowState.records[targetId]?.version;
    try {
      const saved = await workflow.saveDraft(targetId, content, expectedVersion);
      if (!saved) return false;
      setSavedContentByTarget((current) => ({ ...current, [targetId]: clone(saved.draft_content) }));
      setEditorVersionByTarget((current) => ({ ...current, [targetId]: saved.version }));
      setErrorByTarget((current) => ({ ...current, [targetId]: '' }));
      return true;
    } catch {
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
    if (!apiAvailable || apiConnection !== 'available' || !serverRecord || versionConflict
      || workflowState.uncertainByTarget[targetId] || hasDatabaseChanges) {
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
      setSavedContentByTarget((current) => ({ ...current, [targetId]: clone(published.draft_content) }));
      setEditorVersionByTarget((current) => ({ ...current, [targetId]: published.version }));
      return true;
    } catch {
      return false;
    }
  };

  const refreshDatabaseVersion = async () => {
    const targetId = selectedTarget.id;
    try {
      const refreshed = await workflow.refresh(targetId);
      if (!refreshed) return false;
      setEditorVersionByTarget((current) => ({ ...current, [targetId]: refreshed.version }));
      return true;
    } catch {
      return false;
    }
  };

  const retryDatabaseLoad = () => setRetryVersion((current) => current + 1);

  const loadDatabaseDraftIntoEditor = () => {
    if (!serverRecord) return false;
    targetEditRevisionRef.current[selectedTarget.id] = (targetEditRevisionRef.current[selectedTarget.id] || 0) + 1;
    workflow.clearMessage(selectedTarget.id);
    const next = clone(serverRecord.draft_content);
    editedTargetsRef.current.delete(selectedTarget.id);
    setContentByTarget((current) => ({ ...current, [selectedTarget.id]: next }));
    setSavedContentByTarget((current) => ({ ...current, [selectedTarget.id]: clone(next) }));
    setValidationErrorsByTarget((current) => ({ ...current, [selectedTarget.id]: {} }));
    setErrorByTarget((current) => ({ ...current, [selectedTarget.id]: '' }));
    setSuccessByTarget((current) => ({ ...current, [selectedTarget.id]: 'Database draft loaded into the editor. The browser draft remains stored locally.' }));
    return true;
  };

  const loadBrowserDraftIntoEditor = () => {
    const localDraft = localDraftByTarget[selectedTarget.id];
    if (!localDraft) return false;
    targetEditRevisionRef.current[selectedTarget.id] = (targetEditRevisionRef.current[selectedTarget.id] || 0) + 1;
    workflow.clearMessage(selectedTarget.id);
    editedTargetsRef.current.add(selectedTarget.id);
    setContentByTarget((current) => ({ ...current, [selectedTarget.id]: clone(localDraft) }));
    setValidationErrorsByTarget((current) => ({ ...current, [selectedTarget.id]: {} }));
    setErrorByTarget((current) => ({ ...current, [selectedTarget.id]: '' }));
    setSuccessByTarget((current) => ({ ...current, [selectedTarget.id]: 'Browser draft loaded into the editor only. Save to database is a separate action.' }));
    return true;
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
    draftSavedAt: draftSavedAtByTarget[selectedTarget.id],
    developmentMode: import.meta.env.DEV,
    error: workflowState.errorByTarget[selectedTarget.id] || errorByTarget[selectedTarget.id] || (!apiAvailable ? workflowState.loadError : ''),
    success: workflowState.successByTarget[selectedTarget.id] || successByTarget[selectedTarget.id],
    apiConnection: workflowState.connection,
    apiLoading: workflowState.loading,
    apiLoadError: workflowState.loadError,
    serverRecord,
    databaseRecordReady: apiAvailable && apiConnection === 'available' && Boolean(serverRecord)
      && !workflowState.uncertainByTarget[selectedTarget.id],
    databaseUncertain: Boolean(workflowState.uncertainByTarget[selectedTarget.id]),
    serverVersion: serverRecord?.version ?? null,
    isPublished: Boolean(serverRecord?.published_content),
    publishedVersion: serverRecord?.published_version ?? null,
    localDraftAvailable: Boolean(localDraftByTarget[selectedTarget.id]),
    browserDraftDiffersFromDatabase,
    hasDatabaseChanges,
    databaseSaving: Boolean(workflowState.savingByTarget[selectedTarget.id]),
    databasePublishing: Boolean(workflowState.publishingByTarget[selectedTarget.id]),
    databaseRefreshing: Boolean(workflowState.refreshingByTarget[selectedTarget.id]),
    imageUploadByField,
    imageUploadInProgress: imageUploadGuard.hasPending(selectedTarget.id),
    versionConflict,
    retryDatabaseLoad,
    selectPage,
    selectSection,
    updateField,
    updateItemField,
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
    loadBrowserDraftIntoEditor,
    setPreviewOpen,
  };
}
