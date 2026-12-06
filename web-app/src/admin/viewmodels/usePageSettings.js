import { useMemo, useState } from 'react';
import {
  contentTargetDefinitions,
  createInitialContentForTarget,
  parseDevelopmentDraft,
  validateContentSection,
  validateContentTarget,
} from '../models/pageSettingsModel';

const clone = (value) => JSON.parse(JSON.stringify(value));

const readDevelopmentDrafts = () => Object.fromEntries(contentTargetDefinitions.map((target) => {
  if (!import.meta.env.DEV) {
    return [target.id, { ...parseDevelopmentDraft(target.id, null), error: '' }];
  }
  try {
    return [target.id, parseDevelopmentDraft(target.id, window.localStorage.getItem(target.draftKey))];
  } catch {
    return [target.id, {
      content: createInitialContentForTarget(target.id),
      savedAt: '',
      error: 'The local development draft could not be read.',
    }];
  }
}));

export default function usePageSettings() {
  const [boot] = useState(readDevelopmentDrafts);
  const [contentByTarget, setContentByTarget] = useState(() => Object.fromEntries(
    contentTargetDefinitions.map(({ id }) => [id, clone(boot[id].content)])
  ));
  const [savedContentByTarget, setSavedContentByTarget] = useState(() => Object.fromEntries(
    contentTargetDefinitions.map(({ id }) => [id, clone(boot[id].content)])
  ));
  const [draftSavedAtByTarget, setDraftSavedAtByTarget] = useState(() => Object.fromEntries(
    contentTargetDefinitions.map(({ id }) => [id, boot[id].savedAt])
  ));
  const [selectedTargetId, setSelectedTargetId] = useState('home');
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
  const unsavedChangesByTarget = Object.fromEntries(contentTargetDefinitions.map(({ id }) => [
    id,
    JSON.stringify(contentByTarget[id]) !== JSON.stringify(savedContentByTarget[id]),
  ]));

  const updateSection = (sectionId, updater) => {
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

  const selectPage = (targetId) => {
    const target = contentTargetDefinitions.find(({ id }) => id === targetId);
    if (!target) return;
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
    setContentByTarget((current) => ({ ...current, [selectedTarget.id]: clone(savedContent) }));
    setValidationErrorsByTarget((current) => ({ ...current, [selectedTarget.id]: {} }));
    setErrorByTarget((current) => ({ ...current, [selectedTarget.id]: '' }));
    setSuccessByTarget((current) => ({
      ...current,
      [selectedTarget.id]: 'Unsaved edits discarded. The saved local draft, if any, is unchanged.',
    }));
  };

  const saveDevelopmentDraft = () => {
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
    error: errorByTarget[selectedTarget.id],
    success: successByTarget[selectedTarget.id],
    selectPage,
    selectSection,
    updateField,
    updateItemField,
    validateSection: validateCurrentSection,
    resetSection,
    discardChanges,
    saveDevelopmentDraft,
    setPreviewOpen,
  };
}
