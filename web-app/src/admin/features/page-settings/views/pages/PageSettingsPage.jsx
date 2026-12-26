import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown, ArrowUp, CalendarDays, Clock, Dumbbell, FileText, LoaderCircle, Plus, ShieldCheck, Smartphone, Target, Trash2, Users,
} from 'lucide-react';
import usePageSettings from '../../viewmodels/usePageSettings';
import AdminDialog from '../../../../../shared/components/Dialog';
import PageSettingsFooterPreview from '../components/PageSettingsFooterPreview';
import PageSettingsHeaderPreview from '../components/PageSettingsHeaderPreview';
import PageSettingsCustomerPagePreview from '../components/PageSettingsCustomerPagePreview';
import PageSettingsDraftReview from '../components/PageSettingsDraftReview';
import {
  approvedFeatureIcons,
  HEADER_BOOKING_CTA_ROUTE,
  footerRouteMap,
  headerNavigationDefinitions,
  headerRouteMap,
  isSafeImageReference,
  pendingWebsitePages,
} from '../../models/pageSettingsModel';

const featureIconComponents = { ShieldCheck, Smartphone, Dumbbell, Users, CalendarDays, Target };
const podIconComponents = { Dumbbell, Target, Users, Clock, ShieldCheck };

const inputClass = 'mt-1 min-h-11 w-full min-w-0 rounded-lg border border-adm-line bg-adm-chip px-3 py-2.5 text-sm text-white outline-none focus:border-adm-lime focus-visible:ring-2 focus-visible:ring-adm-lime focus-visible:ring-offset-2 focus-visible:ring-offset-adm-card';
const textFieldClass = 'block min-w-0 text-xs font-medium text-adm-muted';

const sharedSurfaceDescriptions = {
  'shared-header': 'Shown on the public marketing pages: Home, About Us, Our Pod, Services, FAQ and Contact Us. Café and protected auth surfaces use their own headers.',
  'shared-footer': 'Shown on the public marketing pages and their marketing footer. Registration uses an application-controlled legal footer.',
};

function ImageReferencePreview({ src, alt }) {
  const [failedSource, setFailedSource] = useState('');
  if (!isSafeImageReference(src)) {
    return <div className="grid min-h-36 place-items-center rounded-lg border border-dashed border-adm-line bg-adm-chip p-4 text-center text-xs text-adm-muted">Enter a valid image reference to preview it.</div>;
  }
  return (
    <div className="overflow-hidden rounded-lg border border-adm-line bg-adm-chip">
      {failedSource === src
        ? <div className="grid min-h-36 place-items-center p-4 text-center text-xs text-adm-muted">Image preview could not be loaded. Check the reference.</div>
        : <img src={src} alt={alt || ''} onError={() => setFailedSource(src)} className="max-h-64 min-h-36 w-full object-cover" />}
      <p className="truncate border-t border-adm-line px-3 py-2 text-[10px] text-adm-muted">{src}</p>
    </div>
  );
}

function PageSettingsImageField({ label, value, alt, fieldPath, validationError, uploadState, canUpload, onChange, onUpload, onReset, onApplyUpload }) {
  const fileInput = useRef(null);
  const uploading = uploadState?.status === 'uploading';
  const uploadDisabled = !canUpload || uploading || uploadState?.status === 'uncertain';
  const errorId = `page-settings-error-${fieldPath}`;
  return (
    <div className="space-y-2 rounded-lg border border-adm-line bg-adm-chip/40 p-3">
      <label className={textFieldClass}>{label}
        <input type="text" maxLength={2048} value={value} aria-invalid={Boolean(validationError)} aria-describedby={validationError ? errorId : undefined}
          onChange={(event) => onChange(fieldPath, event.target.value)} className={inputClass} />
      </label>
      {validationError && <p role="alert" id={errorId} className="text-xs text-adm-red">{validationError}</p>}
      <ImageReferencePreview src={value} alt={alt} />
      <div className="flex flex-wrap gap-2">
        <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" className="sr-only"
          tabIndex="-1" aria-label={`Choose ${label.toLowerCase()}`} disabled={uploadDisabled}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) onUpload(fieldPath, file);
          }} />
        <button type="button" aria-describedby={uploadState?.message ? `${errorId}-upload` : undefined} onClick={() => fileInput.current?.click()} disabled={uploadDisabled}
          className="rounded-lg border border-adm-lime px-3 py-2 text-xs font-semibold text-adm-lime focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adm-lime focus-visible:ring-offset-2 focus-visible:ring-offset-adm-card disabled:cursor-not-allowed disabled:opacity-40">
          {uploading ? 'Uploading image…' : value ? 'Replace Image' : 'Upload Image'}
        </button>
        <button type="button" onClick={() => onReset(fieldPath)} disabled={uploading}
          className="rounded-lg border border-adm-line px-3 py-2 text-xs font-semibold text-white disabled:opacity-40">Reset to Default</button>
        {uploadState?.status === 'stale' && <button type="button" disabled={!canUpload} onClick={() => onApplyUpload(fieldPath, uploadState.secureUrl)}
          className="rounded-lg border border-adm-line px-3 py-2 text-xs font-semibold text-adm-lime">Use completed upload</button>}
      </div>
      {uploading && <p id={`${errorId}-upload`} role="status" aria-live="polite" className="text-xs text-adm-muted">Uploading to secure image storage. This does not save or publish website content.</p>}
      {uploadState?.message && <p id={`${errorId}-upload`} role={uploadState.status === 'success' ? 'status' : 'alert'} aria-live="polite" className={`text-xs ${uploadState.status === 'success' ? 'text-adm-green' : 'text-adm-orange'}`}>{uploadState.message}</p>}
    </div>
  );
}

function PageSettingsPage() {
  const {
    content, selectedPageId, selectedTarget, targets, sections, selectedSection, selectedSectionId, sectionContent,
    selectedSectionErrors, validationErrors, hasUnsavedChanges, previewOpen,
    unsavedChangesByTarget, developmentMode, error, success,
    apiConnection, apiLoading, apiLoadError, serverRecord, databaseRecordReady,
    serverVersion, isPublished, publishedVersion,
    localDraft, browserDraftCompatible, hasDatabaseChanges, databaseSaving, databasePublishing,
    databaseRefreshing, versionConflict, databaseUncertain, recordError, reviewRequired, canReview, retryDatabaseLoad,
    imageUploadByField, imageUploadInProgress,
    selectPage, selectSection, updateField, updateItemField, updateSectionCollection, validateSection,
    resetSection, discardChanges, saveDevelopmentDraft, saveDatabaseDraft, publishDatabaseDraft,
    getImageFieldPath, updateImageReference, resetImageReference, uploadImageForField, applyCompletedImageUpload,
    refreshDatabaseVersion, loadDatabaseDraftIntoEditor, getDraftReview, reconcileDraft, discardBrowserDraft, setPreviewOpen,
  } = usePageSettings();
  const [confirmation, setConfirmation] = useState('');
  const [publishConfirmation, setPublishConfirmation] = useState(null);
  const [review, setReview] = useState(null);
  const [resetImagePath, setResetImagePath] = useState(null);
  const busy = databaseSaving || databasePublishing || databaseRefreshing || imageUploadInProgress;
  const dirty = Object.values(unsavedChangesByTarget).some(Boolean);
  const dismissConfirmation = () => { setConfirmation(''); setPublishConfirmation(null); };
  const sectionError = (field) => selectedSectionErrors[field] || '';
  const fullError = (key) => validationErrors[`${selectedSectionId}.${key}`] || '';
  const requestImageReset = (path) => {
    setResetImagePath(path);
    setConfirmation('resetImage');
  };

  const confirmations = {
    reset: ['Reset this section?', 'Restore source defaults in this section. Saving and publishing are separate actions.', resetSection],
    resetImage: ['Reset this image reference?', 'Restore the source image reference in the editor.', () => resetImageReference(resetImagePath)],
    discard: ['Discard unsaved edits?', 'Restore the draft last loaded or saved to the database in this editor.', discardChanges],
    database: ['Load database draft?', 'Replace the editor values for this target with the latest database draft you fetched. Any saved browser recovery copy stays available.', loadDatabaseDraftIntoEditor],
    discardBrowser: ['Discard saved browser draft?', 'Remove this recovery copy from this browser.', discardBrowserDraft],
    saveBrowser: ['Replace saved browser draft?', 'Store the current editor values in place of the existing browser recovery copy.', saveDevelopmentDraft],
    publish: ['Publish database draft?', `Publish the saved database draft for ${selectedTarget.label} at version ${publishConfirmation?.expectedVersion ?? 'unknown'} to the public website.`, () => publishDatabaseDraft(publishConfirmation)],
  };
  const activeConfirmation = confirmations[confirmation];

  useEffect(() => {
    if (!dirty) return undefined;
    const message = 'Leave Page Settings with unsaved edits?';
    const unload = (event) => { event.preventDefault(); event.returnValue = ''; };
    const link = (event) => {
      const anchor = event.target.closest?.('a[href]');
      if (!anchor || anchor.target || anchor.hasAttribute('download') || event.button !== 0
        || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (anchor.origin === location.origin && anchor.pathname === location.pathname && anchor.search === location.search) return;
      if (!window.confirm(message)) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    const traverse = (event) => {
      if (event.navigationType === 'traverse' && event.cancelable && !event.hashChange && !window.confirm(message)) event.preventDefault();
    };
    window.addEventListener('beforeunload', unload);
    document.addEventListener('click', link, true);
    window.navigation?.addEventListener('navigate', traverse);
    return () => {
      window.removeEventListener('beforeunload', unload);
      document.removeEventListener('click', link, true);
      window.navigation?.removeEventListener('navigate', traverse);
    };
  }, [dirty]);

  const renderField = (field) => {
    const value = sectionContent[field.key] ?? '';
    const invalid = sectionError(field.key);
    const isImage = field.type === 'image';
    const imageFieldPath = isImage ? getImageFieldPath(selectedSectionId, field.key) : null;
    if (imageFieldPath) {
      const uploadState = imageUploadByField[`${selectedPageId}\u0000${imageFieldPath}`];
      return <PageSettingsImageField key={field.key} label={field.label} value={value} alt={sectionContent.imageAlt}
        fieldPath={imageFieldPath} validationError={invalid} uploadState={uploadState} canUpload={databaseRecordReady}
        onChange={updateImageReference} onUpload={uploadImageForField} onReset={requestImageReset}
        onApplyUpload={(path, url) => applyCompletedImageUpload(selectedPageId, path, url)} />;
    }
    if (field.type === 'readonly') return <div key={field.key} className="rounded-lg border border-adm-line bg-adm-chip p-3 text-xs"><span className="block font-medium text-adm-muted">{field.label}</span><span className="mt-1 block whitespace-pre-wrap text-white">{value}</span>{field.hint && <span className="mt-1 block text-[11px] text-adm-orange">{field.hint}</span>}</div>;
    const fieldErrorId = `page-settings-error-${selectedSectionId}-${field.key}`;
    return (
      <label key={field.key} className={textFieldClass}>
        {field.label}
        {field.type === 'textarea'
          ? <textarea id={`page-settings-field-${selectedSectionId}-${field.key}`} rows={4} maxLength={field.maxLength || 2000} value={value} aria-invalid={Boolean(invalid)} aria-describedby={invalid || field.hint ? fieldErrorId : undefined} onChange={(event) => updateField(field.key, event.target.value)} className={`${inputClass} resize-y`} />
          : <input id={`page-settings-field-${selectedSectionId}-${field.key}`} type="text" maxLength={isImage ? 2048 : field.maxLength || 500} value={value} aria-invalid={Boolean(invalid)} aria-describedby={invalid || field.hint ? fieldErrorId : undefined} onChange={(event) => updateField(field.key, event.target.value)} className={inputClass} />}
        {field.hint && <span id={fieldErrorId} className="mt-1 block text-[11px] text-adm-orange">{field.hint}</span>}
        {invalid && <span id={fieldErrorId} role="alert" aria-live="polite" className="mt-1 block text-xs text-adm-red">{invalid}</span>}
        {isImage && <div className="mt-3"><ImageReferencePreview src={value} alt={sectionContent.imageAlt} /></div>}
      </label>
    );
  };

  const renderRepeatedFields = () => {
    if (selectedTarget.id === 'shared-footer' && selectedSectionId === 'brand') {
      return <p className="rounded-lg bg-adm-chip p-3 text-xs text-adm-muted">The wordmark remains linked to the application-controlled Home route <code>/</code>.</p>;
    }
    if (selectedTarget.id === 'shared-footer' && ['explore', 'discover'].includes(selectedSectionId)) {
      return <div className="space-y-3">
        <div className="rounded-lg border border-adm-line bg-adm-chip p-3 text-xs text-adm-muted">Labels are editable. Link identifiers, destinations, count, and order are controlled by the application.</div>
        {sectionContent.links.map((link, index) => <fieldset key={link.id} className="grid gap-2 rounded-lg border border-adm-line p-3 sm:grid-cols-[minmax(0,1fr)_140px] sm:items-end">
          <label className={textFieldClass}>Link {index + 1} label<input value={link.label} onChange={(event) => updateItemField('links', index, 'label', event.target.value)} className={inputClass} />{fullError(`links.${index}.label`) && <span role="alert" className="mt-1 block text-xs text-adm-red">{fullError(`links.${index}.label`)}</span>}</label>
          <div className="rounded-lg bg-adm-chip px-3 py-2.5 text-xs text-adm-muted"><span className="block text-[10px] uppercase tracking-wide">Protected route</span><code>{footerRouteMap[link.id]}</code></div>
        </fieldset>)}
      </div>;
    }
    if (selectedTarget.id === 'shared-footer' && selectedSectionId === 'getInTouch') {
      return <div className="space-y-3">
        <p className="text-xs text-adm-muted">The existing two-line message break is preserved.</p>
        {sectionContent.messageLines.map((line, index) => <label key={`message-${index}`} className={textFieldClass}>Message line {index + 1}<textarea rows={2} value={line} onChange={(event) => updateItemField('messageLines', index, null, event.target.value)} className={`${inputClass} resize-y`} />{fullError(`messageLines.${index}`) && <span role="alert" className="mt-1 block text-xs text-adm-red">{fullError(`messageLines.${index}`)}</span>}</label>)}
        <div className="rounded-lg bg-adm-chip px-3 py-2.5 text-xs text-adm-muted"><span className="block text-[10px] uppercase tracking-wide">Protected CTA route · ArrowRight icon fixed</span><code>/contact</code></div>
      </div>;
    }
    if (selectedTarget.id === 'shared-footer' && selectedSectionId === 'bottomRow') {
      return <p className="rounded-lg border border-adm-line bg-adm-chip p-3 text-xs text-adm-orange">The copyright symbol and current year are generated by the preview. Copyright wording is editable here, but requires business confirmation before live publication.</p>;
    }
    if (selectedTarget.id === 'shared-header' && selectedSectionId === 'brand') {
      return <p className="rounded-lg border border-adm-line bg-adm-chip p-3 text-xs text-adm-orange">The brand stays linked to the application-controlled Home route <code>/</code>. The decorative image alt value and accessible link label “FitPod home” remain fixed. Changing the wordmark may have accessibility implications; review it before publication.</p>;
    }
    if (selectedTarget.id === 'shared-header' && selectedSectionId === 'navigation') {
      return <div className="space-y-3">
        <p className="rounded-lg border border-adm-line bg-adm-chip p-3 text-xs text-adm-muted">Labels are editable. The six IDs, destinations, order, icons, and Home exact-route matching are controlled by the application. “Bookings” currently points to <code>/our-pod</code>; confirm this pairing before publication.</p>
        {sectionContent.items.map((item, index) => {
          const definition = headerNavigationDefinitions[index];
          return <fieldset key={item.id} className="grid min-w-0 gap-2 rounded-lg border border-adm-line p-3 sm:grid-cols-[minmax(0,1fr)_150px] sm:items-end">
            <label className={textFieldClass}>Navigation label<input maxLength={60} value={item.label} onChange={(event) => updateItemField('items', index, 'label', event.target.value)} className={inputClass} />{fullError(`items.${index}.label`) && <span role="alert" className="mt-1 block text-xs text-adm-red">{fullError(`items.${index}.label`)}</span>}</label>
            <div className="min-w-0 rounded-lg bg-adm-chip px-3 py-2.5 text-xs text-adm-muted"><span className="block text-[10px] uppercase tracking-wide">Protected destination</span><code className="break-all">{headerRouteMap[item.id]}</code>{definition.end && <span className="mt-1 block text-[10px]">Exact route match</span>}</div>
          </fieldset>;
        })}
      </div>;
    }
    if (selectedTarget.id === 'shared-header' && selectedSectionId === 'bookingCta') {
      return <p className="rounded-lg border border-adm-line bg-adm-chip p-3 text-xs text-adm-muted">The desktop and mobile previews use this same label. Destination <code>{HEADER_BOOKING_CTA_ROUTE}</code> and the <code>ArrowUpRight</code> icon are fixed by the application.</p>;
    }
    if (selectedTarget.id === 'faq' && selectedSectionId === 'questions') {
      const categories = sectionContent.categories || [];
      const items = sectionContent.items || [];
      const makeId = (prefix, values) => { let id = `${prefix}-${Date.now().toString(36)}`; let suffix = 1; while (values.some((value) => value.id === id)) id = `${prefix}-${Date.now().toString(36)}-${suffix++}`; return id; };
      const move = (collection, index, direction) => { const next = [...(sectionContent[collection] || [])]; const targetIndex = index + direction; if (targetIndex < 0 || targetIndex >= next.length) return; [next[index], next[targetIndex]] = [next[targetIndex], next[index]]; updateSectionCollection(collection, next); };
      return <div className="space-y-5"><div className="rounded-lg border border-adm-line bg-adm-chip p-3 text-xs text-adm-muted">Manage FAQ categories and questions here. Changes stay private until Save Draft and Publish.</div>
        <section className="space-y-3" aria-labelledby="faq-categories-heading"><div className="flex items-center justify-between"><h3 id="faq-categories-heading" className="text-sm font-semibold text-white">Categories</h3><button type="button" onClick={() => updateSectionCollection('categories', [...categories, { id: makeId('category', categories), label: '' }])} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-adm-lime px-3 text-xs font-semibold text-adm-lime"><Plus size={14} /> Add category</button></div>{categories.length === 0 && <p className="rounded-lg border border-dashed border-adm-line p-4 text-xs text-adm-muted">Add a category before creating questions.</p>}{categories.map((category, index) => <div key={category.id || index} className="flex items-end gap-2"><label className={`${textFieldClass} min-w-0 flex-1`}>Category label<input value={category.label} onChange={(event) => updateItemField('categories', index, 'label', event.target.value)} className={inputClass} />{fullError(`categories.${index}.label`) && <span role="alert" className="mt-1 block text-xs text-adm-red">{fullError(`categories.${index}.label`)}</span>}</label><button type="button" aria-label={`Move category ${index + 1} up`} disabled={index === 0} onClick={() => move('categories', index, -1)} className="min-h-11 rounded-lg border border-adm-line px-2 text-white disabled:opacity-30"><ArrowUp size={15} /></button><button type="button" aria-label={`Move category ${index + 1} down`} disabled={index === categories.length - 1} onClick={() => move('categories', index, 1)} className="min-h-11 rounded-lg border border-adm-line px-2 text-white disabled:opacity-30"><ArrowDown size={15} /></button><button type="button" aria-label={`Delete category ${category.label || index + 1}`} onClick={() => { if (window.confirm('Delete this category? Questions assigned to it must be reassigned.')) updateSectionCollection('categories', categories.filter((_, categoryIndex) => categoryIndex !== index)); }} className="min-h-11 rounded-lg border border-adm-line px-2 text-adm-red"><Trash2 size={15} /></button></div>)}</section>
        <section className="space-y-3" aria-labelledby="faq-items-heading"><div className="flex items-center justify-between"><h3 id="faq-items-heading" className="text-sm font-semibold text-white">Questions and answers</h3><button type="button" disabled={!categories.length} onClick={() => updateSectionCollection('items', [...items, { id: makeId('question', items), question: '', answer: '', categoryId: categories[0]?.id || '' }])} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-adm-lime px-3 text-xs font-semibold text-adm-lime disabled:opacity-40"><Plus size={14} /> Add FAQ</button></div>{items.length === 0 && <p className="rounded-lg border border-dashed border-adm-line p-4 text-xs text-adm-muted">No FAQ entries yet. Add the first question and answer.</p>}{items.map((item, index) => <fieldset key={item.id || index} className="space-y-3 rounded-xl border border-adm-line p-4"><legend className="px-2 text-xs font-semibold text-white">Question {index + 1}</legend><label className={textFieldClass}>Question<input value={item.question} onChange={(event) => updateItemField('items', index, 'question', event.target.value)} className={inputClass} />{fullError(`items.${index}.question`) && <span role="alert" className="mt-1 block text-xs text-adm-red">{fullError(`items.${index}.question`)}</span>}</label><label className={textFieldClass}>Answer<textarea rows={4} value={item.answer} onChange={(event) => updateItemField('items', index, 'answer', event.target.value)} className={`${inputClass} resize-y`} />{fullError(`items.${index}.answer`) && <span role="alert" className="mt-1 block text-xs text-adm-red">{fullError(`items.${index}.answer`)}</span>}</label><label className={textFieldClass}>Category<select value={item.categoryId} onChange={(event) => updateItemField('items', index, 'categoryId', event.target.value)} className={inputClass}>{categories.map((category) => <option key={category.id} value={category.id}>{category.label || 'Unnamed category'}</option>)}</select>{fullError(`items.${index}.categoryId`) && <span role="alert" className="mt-1 block text-xs text-adm-red">{fullError(`items.${index}.categoryId`)}</span>}</label><div className="flex flex-wrap gap-2"><button type="button" aria-label={`Move question ${index + 1} up`} disabled={index === 0} onClick={() => move('items', index, -1)} className="min-h-10 rounded-lg border border-adm-line px-2 text-white disabled:opacity-30"><ArrowUp size={15} /></button><button type="button" aria-label={`Move question ${index + 1} down`} disabled={index === items.length - 1} onClick={() => move('items', index, 1)} className="min-h-10 rounded-lg border border-adm-line px-2 text-white disabled:opacity-30"><ArrowDown size={15} /></button><button type="button" onClick={() => { if (window.confirm('Delete this FAQ entry?')) updateSectionCollection('items', items.filter((_, itemIndex) => itemIndex !== index)); }} className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-adm-line px-3 text-xs text-adm-red"><Trash2 size={14} /> Delete</button></div></fieldset>)}</section></div>;
    }
    const repeatedDefinition = selectedTarget.repeatedDefinitions?.[selectedSectionId];
    if (repeatedDefinition) {
      const collections = repeatedDefinition.collections || [repeatedDefinition];
      return <div className="space-y-4">
        {repeatedDefinition.hint && <p className="rounded-lg border border-adm-line bg-adm-chip p-3 text-xs text-adm-orange">{repeatedDefinition.hint}</p>}
        {collections.map((definition) => <div key={definition.collection} className="space-y-3">
          <div className="rounded-lg border border-adm-line bg-adm-chip p-3 text-xs text-adm-muted">{definition.label}: {definition.fixedCount} fixed items. IDs, count, order, and protected behavior cannot be changed.</div>
          {sectionError(definition.collection) && <p role="alert" className="text-xs text-adm-red">{sectionError(definition.collection)}</p>}
          {(sectionContent[definition.collection] || []).map((item, index) => <fieldset key={item?.id || `${definition.collection}-${index}`} className="min-w-0 space-y-3 rounded-xl border border-adm-line p-3">
            <legend className="px-2 text-xs font-semibold text-white">{definition.label.replace(/^Fixed /, '').replace(/s$/, '')} {index + 1}{item?.id ? ` · ${item.id}` : ''}</legend>
            {definition.fields.map((field) => {
              const fieldValue = field.key == null ? item : item[field.key];
              const errorKey = field.key == null ? `${definition.collection}.${index}` : `${definition.collection}.${index}.${field.key}`;
              const message = fullError(errorKey);
              const onChange = (nextValue) => updateItemField(definition.collection, index, field.key, nextValue);
              const imageFieldPath = field.type === 'image' ? getImageFieldPath(selectedSectionId, field.key, index) : null;
              if (imageFieldPath) {
                const uploadState = imageUploadByField[`${selectedPageId}\u0000${imageFieldPath}`];
                return <PageSettingsImageField key={field.key || `value-${index}`} label={field.label} value={fieldValue} alt={item.imageAlt}
                  fieldPath={imageFieldPath} validationError={message} uploadState={uploadState}
                  canUpload={databaseRecordReady}
                  onChange={updateImageReference} onUpload={uploadImageForField} onReset={requestImageReset}
                  onApplyUpload={(path, url) => applyCompletedImageUpload(selectedPageId, path, url)} />;
              }
              return <label key={field.key || `value-${index}`} className={textFieldClass}>{field.label}
                {field.type === 'textarea'
                  ? <textarea rows={4} maxLength={field.maxLength || 2000} value={fieldValue ?? ''} onChange={(event) => onChange(event.target.value)} className={`${inputClass} resize-y`} />
                  : <input type="text" maxLength={field.maxLength || 500} value={fieldValue ?? ''} onChange={(event) => onChange(event.target.value)} className={inputClass} />}
                {message && <span role="alert" className="mt-1 block text-xs text-adm-red">{message}</span>}
                {field.type === 'image' && <div className="mt-2"><ImageReferencePreview src={fieldValue} alt={item.imageAlt} /></div>}
              </label>;
            })}
          </fieldset>)}
        </div>)}
      </div>;
    }
    if (selectedSectionId === 'features') return (
      <div className="space-y-4">
        <div className="rounded-lg border border-adm-line bg-adm-chip p-3 text-xs text-adm-muted">The six cards stay in their existing numbered order in this phase. Adding, removing, and reordering cards are future enhancements.</div>
        {sectionContent.cards.map((card, index) => {
          const Icon = featureIconComponents[card.icon];
          return <fieldset key={card.number} className="space-y-3 rounded-xl border border-adm-line p-4">
            <legend className="px-2 text-sm font-semibold text-white">{card.number} · Feature card</legend>
            <label className={textFieldClass}>Card title<input value={card.title} onChange={(event) => updateItemField('cards', index, 'title', event.target.value)} className={inputClass} />{fullError(`cards.${index}.title`) && <span role="alert" className="mt-1 block text-xs text-adm-red">{fullError(`cards.${index}.title`)}</span>}</label>
            <label className={textFieldClass}>Card description<textarea rows={3} value={card.description} onChange={(event) => updateItemField('cards', index, 'description', event.target.value)} className={`${inputClass} resize-y`} />{fullError(`cards.${index}.description`) && <span role="alert" className="mt-1 block text-xs text-adm-red">{fullError(`cards.${index}.description`)}</span>}</label>
            <label className={textFieldClass}>Icon<select value={card.icon} onChange={(event) => updateItemField('cards', index, 'icon', event.target.value)} className={inputClass}>{Object.entries(approvedFeatureIcons).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
            <div className="flex items-center gap-2 text-xs text-adm-muted"><Icon size={18} className="text-adm-lime" /> Preview icon: {approvedFeatureIcons[card.icon]}</div>
          </fieldset>;
        })}
      </div>
    );
    if (selectedSectionId === 'howItWorks') return (
      <div className="space-y-4">
        <div className="rounded-lg border border-adm-line bg-adm-chip p-3 text-xs text-adm-muted">The four steps and their sequence are fixed in this phase. Booking behavior is unchanged.</div>
        {sectionContent.steps.map((step, index) => <fieldset key={step.number} className="space-y-3 rounded-xl border border-adm-line p-4">
          <legend className="px-2 text-sm font-semibold text-white">Step {step.number}</legend>
          <label className={textFieldClass}>Step title<input value={step.title} onChange={(event) => updateItemField('steps', index, 'title', event.target.value)} className={inputClass} />{fullError(`steps.${index}.title`) && <span role="alert" className="mt-1 block text-xs text-adm-red">{fullError(`steps.${index}.title`)}</span>}</label>
          <label className={textFieldClass}>Step description<textarea rows={3} value={step.description} onChange={(event) => updateItemField('steps', index, 'description', event.target.value)} className={`${inputClass} resize-y`} />{fullError(`steps.${index}.description`) && <span role="alert" className="mt-1 block text-xs text-adm-red">{fullError(`steps.${index}.description`)}</span>}</label>
        </fieldset>)}
      </div>
    );
    if (selectedSectionId === 'ourPod') return (
      <div className="space-y-3">
        <div className="rounded-lg border border-adm-line bg-adm-chip p-3 text-xs text-adm-orange">Equipment and facility statements should be confirmed by the business before publication.</div>
        {sectionContent.items.map((item, index) => <label key={`${item.icon}-${index}`} className={textFieldClass}>List item {index + 1}<input value={item.text} onChange={(event) => updateItemField('items', index, 'text', event.target.value)} className={inputClass} />{fullError(`items.${index}.text`) && <span role="alert" className="mt-1 block text-xs text-adm-red">{fullError(`items.${index}.text`)}</span>}</label>)}
      </div>
    );
    return null;
  };

  const renderPreview = () => {
    const value = sectionContent;
    if (selectedTarget.previewKind === 'footer') return <PageSettingsFooterPreview content={content} />;
    if (selectedTarget.previewKind === 'header') return <PageSettingsHeaderPreview content={content} />;
    if (selectedTarget.previewKind !== 'home') return <PageSettingsCustomerPagePreview targetId={selectedTarget.id} content={content} />;
    if (selectedSectionId === 'hero') return <div className="relative flex min-h-72 items-center overflow-hidden rounded-xl bg-[#151515] p-6 sm:p-9">
      {isSafeImageReference(value.backgroundImage) && <img src={value.backgroundImage} alt="" className="absolute inset-0 h-full w-full object-cover object-center" />}
      <div className="absolute inset-0 bg-gradient-to-r from-black/95 via-black/70 to-black/20" />
      <div className="relative z-10 max-w-xl"><p className="text-[10px] font-bold tracking-[1.8px] text-adm-lime">{value.eyebrow}</p><h2 className="my-4 text-4xl font-black leading-tight sm:text-5xl">{value.headingLine1}<br /><span className="text-adm-lime">{value.headingLine2}</span></h2><p className="max-w-md text-sm leading-6 text-neutral-300">{value.description}</p><div className="mt-5 flex flex-wrap gap-2"><span className="rounded-lg bg-adm-lime px-3 py-2 text-xs font-bold text-black">{value.primaryCtaLabel}</span><span className="rounded-lg border border-neutral-500 px-3 py-2 text-xs font-bold">{value.secondaryCtaLabel}</span></div><p className="mt-5 text-[10px] font-bold tracking-wider">{value.microcopyPrimary}{' '}{value.microcopySecondary}</p><p className="mt-2 text-[10px] tracking-wider text-adm-lime">{value.scrollPrompt}</p></div>
    </div>;
    if (selectedSectionId === 'about') return <div className="rounded-xl bg-[#0A0A0A] p-6 sm:p-9"><p className="text-xs font-bold tracking-widest text-adm-lime">{value.eyebrow}</p><h2 className="mt-4 text-3xl font-bold">{value.headingLine1}<br />{value.headingLine2}</h2><p className="mt-4 max-w-xl text-sm leading-7 text-neutral-400">{value.description}</p></div>;
    if (selectedSectionId === 'features') return <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">{value.cards.map((card) => { const Icon = featureIconComponents[card.icon]; return <article key={card.number} className="min-h-40 rounded-xl border border-adm-line bg-[#171717] p-4"><p className="text-[10px] font-bold tracking-widest text-adm-lime">{card.number} / FEATURE</p><Icon size={22} className="my-3 text-adm-lime" /><h3 className="font-bold">{card.title}</h3><p className="mt-2 text-xs leading-5 text-neutral-400">{card.description}</p></article>; })}</div>;
    if (selectedSectionId === 'howItWorks') return <div className="rounded-xl bg-[#171717] p-6 sm:p-9"><p className="text-xs font-bold tracking-widest text-adm-lime">{value.eyebrow}</p><h2 className="mt-4 text-3xl font-bold">{value.headingLine1}<br />{value.headingLine2}</h2><div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">{value.steps.map((step) => <article key={step.number} className="border-t border-neutral-700 pt-3"><span className="text-xl font-bold text-adm-lime">{step.number}</span><h3 className="mt-2 font-bold">{step.title}</h3><p className="mt-1 text-xs leading-5 text-neutral-400">{step.description}</p></article>)}</div></div>;
    if (selectedSectionId === 'ourPod') return <div className="grid grid-cols-1 items-center gap-5 rounded-xl bg-[#0A0A0A] p-5 lg:grid-cols-2"><div><p className="text-xs font-bold tracking-widest text-adm-lime">{value.eyebrow}</p><h2 className="mt-3 text-3xl font-bold">{value.headingLine1}<br />{value.headingLine2}</h2><ImageReferencePreview src={value.image} alt={value.imageAlt} /></div><div><h3 className="text-xl font-bold">{value.detailHeadingLine1}<br />{value.detailHeadingLine2}</h3><ul className="my-4 space-y-3">{value.items.map((item, index) => { const Icon = podIconComponents[item.icon] || Dumbbell; return <li key={index} className="flex items-center gap-2 text-xs text-neutral-300"><Icon size={16} className="text-adm-lime" />{item.text}</li>; })}</ul><span className="inline-flex rounded-lg border border-neutral-500 px-3 py-2 text-xs">{value.ctaLabel}</span></div></div>;
    if (selectedSectionId === 'cafe') return <div className="grid grid-cols-1 items-center gap-5 rounded-xl bg-[#171717] p-5 lg:grid-cols-2"><div><p className="text-xs font-bold tracking-widest text-adm-lime">{value.eyebrow}</p><h2 className="mt-4 text-3xl font-bold">{value.headingLine1}<br />{value.headingLine2}</h2><p className="my-4 text-sm leading-6 text-neutral-400">{value.description}</p><span className="inline-flex rounded-lg bg-adm-lime px-3 py-2 text-xs font-bold text-black">{value.ctaLabel}</span></div><ImageReferencePreview src={value.image} alt={value.imageAlt} /></div>;
    return <div className="rounded-xl bg-[#263018] p-6 sm:p-9"><p className="text-xs font-bold tracking-widest text-adm-lime">{value.eyebrow}</p><h2 className="my-5 text-3xl font-black sm:text-5xl">{value.headingLine1}<br />{value.headingLine2}</h2><span className="inline-flex rounded-lg bg-adm-lime px-3 py-2 text-xs font-bold text-black">{value.buttonLabel}</span></div>;
  };

  return (
    <div className="min-w-0 space-y-5 overflow-x-hidden text-white">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div><p className="text-xs font-semibold uppercase tracking-widest text-adm-lime">Website content</p><h1 className="mt-2 text-2xl font-bold">Page Settings</h1><p className="mt-1 max-w-2xl text-sm text-adm-muted">Edit website copy and shared content. Save changes as a draft, then publish them when they are ready.</p></div>
        {developmentMode && <span className="rounded-full border border-amber-700/60 bg-amber-950/40 px-3 py-1.5 text-xs font-semibold text-amber-200">Development draft mode</span>}
      </div>

      <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-adm-line bg-adm-card p-4" aria-live="polite">
        <div className="flex items-start gap-3">
          {apiLoading ? <LoaderCircle size={17} className="mt-0.5 animate-spin text-adm-lime" aria-hidden="true" /> : <span className={`mt-1 h-2.5 w-2.5 rounded-full ${apiConnection === 'available' ? 'bg-adm-green' : 'bg-adm-orange'}`} aria-hidden="true" />}
          <div><p className="text-sm font-semibold">{apiLoading ? 'Loading website content…' : apiConnection === 'available' ? 'Website content available' : apiConnection === 'error' ? 'Website content unavailable' : 'Connecting to website content'}</p>
            <p className="mt-1 text-xs text-adm-muted">{apiConnection === 'available' ? 'Drafts are versioned. Publishing is a separate, explicit action.' : apiLoadError || 'Connecting to the authenticated website content service.'}</p>
            {apiConnection === 'error' && <button type="button" onClick={retryDatabaseLoad} disabled={apiLoading} className="mt-2 rounded-lg border border-adm-line bg-adm-chip px-3 py-2 text-xs font-semibold disabled:opacity-40">Retry loading</button>}</div>
        </div>
      </section>

      <div className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-[220px_minmax(0,1fr)]">
        <aside className="min-w-0 space-y-4">
          <section className="rounded-xl border border-adm-line bg-adm-card p-3" aria-label="Page Settings targets">
            <h2 className="px-2 pb-2 text-[10px] font-bold uppercase tracking-widest text-adm-muted">Pages</h2>
            {targets.filter((target) => target.category === 'page').map((target) => <button key={target.id} type="button" onClick={() => selectPage(target.id)} aria-current={selectedPageId === target.id ? 'page' : undefined} className={`mb-1 flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adm-lime ${selectedPageId === target.id ? 'bg-adm-lime font-bold text-black' : 'text-white hover:bg-adm-chip'}`}><span>{target.label}</span>{unsavedChangesByTarget[target.id] && <span className="text-[9px] uppercase">Unsaved</span>}</button>)}
            <p className="px-3 pb-1 pt-4 text-[10px] font-bold uppercase tracking-widest text-adm-muted">Shared content</p>
            {targets.filter((target) => target.category === 'shared').map((target) => <button key={target.id} type="button" onClick={() => selectPage(target.id)} aria-current={selectedPageId === target.id ? 'page' : undefined} className={`mb-1 flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adm-lime ${selectedPageId === target.id ? 'bg-adm-lime font-bold text-black' : 'text-white hover:bg-adm-chip'}`}><span>{target.label}</span>{unsavedChangesByTarget[target.id] && <span className="text-[9px] uppercase">Unsaved</span>}</button>)}
          </section>
          {pendingWebsitePages.length > 0 && <section className="rounded-xl border border-adm-line bg-adm-card p-3">
            <h2 className="px-2 pb-2 text-[10px] font-bold uppercase tracking-widest text-adm-muted">Other website pages</h2>
            {pendingWebsitePages.map((page) => <div key={page.id} className="mb-1 flex items-center justify-between gap-2 rounded-lg px-2 py-2 text-xs text-neutral-400"><span>{page.label}</span><span className="shrink-0 text-[9px] uppercase text-adm-orange">Pending</span></div>)}
          </section>}
        </aside>

        <div className="min-w-0 space-y-4">
          <section className="rounded-xl border border-adm-line bg-adm-card p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3"><div><div className="flex items-center gap-2"><FileText size={17} className="text-adm-lime" /><h2 className="text-lg font-semibold">{selectedTarget.id === 'home' ? 'Home Page editor' : selectedTarget.category === 'shared' ? `Shared ${selectedTarget.label} editor` : `${selectedTarget.label} editor`}</h2></div><p className="mt-1 max-w-3xl text-xs text-adm-muted">{selectedTarget.id === 'home' ? 'Seven sections · routes and business behavior are locked' : selectedTarget.category === 'shared' ? sharedSurfaceDescriptions[selectedTarget.id] : `${sections.length} sections · application behavior and internal routes are locked`}</p></div><span role="status" className={`rounded-full px-3 py-1 text-xs font-semibold ${hasUnsavedChanges ? 'bg-adm-amber-bg text-adm-orange' : 'bg-adm-chip text-adm-muted'}`}>{hasUnsavedChanges ? 'Unsaved editor changes' : serverRecord ? (isPublished && publishedVersion === serverVersion ? 'Published and current' : 'Saved draft · not published') : 'Database status unavailable'}</span></div>
            <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 2xl:grid-cols-4">
              {sections.map((section, index) => {
                const invalid = Object.keys(validationErrors).some((key) => key.startsWith(`${section.id}.`));
                return <button key={section.id} type="button" onClick={() => selectSection(section.id)} aria-current={selectedSectionId === section.id ? 'step' : undefined} className={`rounded-lg border p-3 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adm-lime ${selectedSectionId === section.id ? 'border-adm-lime bg-adm-lime/10' : 'border-adm-line bg-adm-chip hover:border-neutral-500'}`}><span className="flex items-center justify-between gap-2"><span className="text-sm font-semibold">{String(index + 1).padStart(2, '0')} · {section.label}</span>{invalid && <span className="text-[10px] text-adm-red">Needs attention</span>}</span><span className="mt-1 block text-[11px] leading-4 text-adm-muted">{section.description}</span></button>;
              })}
            </div>
            <p className="mt-3 text-xs text-adm-muted">Your edits remain in this editor when you switch targets or sections. {localDraft?.savedAt && `Browser draft saved ${new Date(localDraft.savedAt).toLocaleString()}.`}</p>
          </section>

          <div className="grid min-w-0 grid-cols-1 gap-4 2xl:grid-cols-2">
            <section className="min-w-0 space-y-4 rounded-xl border border-adm-line bg-adm-card p-4 sm:p-5">
              <div><p className="text-[10px] font-bold uppercase tracking-widest text-adm-lime">{selectedSection.label}</p><h2 className="mt-1 text-lg font-semibold">Edit section content</h2><p className="mt-1 text-xs text-adm-muted">Text is rendered as plain text. HTML and executable values are not accepted.</p></div>
              {!serverRecord && <p className="rounded-lg border border-adm-orange/40 bg-amber-950/20 p-3 text-xs text-amber-100" role="status">The database draft is unavailable. This editor shows a working copy for reference. Save and Publish require a verified database draft.</p>}
              {error && <div role="alert" className="rounded-lg border border-adm-red/40 bg-adm-red-bg p-3 text-xs text-adm-red">{error}</div>}
              {success && <div role="status" className="rounded-lg border border-adm-green/40 bg-adm-green-bg p-3 text-xs text-adm-green">{success}</div>}
              {selectedTarget.fieldDefinitions[selectedSectionId]?.map(renderField)}
              {renderRepeatedFields()}
              {selectedTarget.sectionWarnings?.[selectedSectionId] && <p className="rounded-lg border border-amber-700/50 bg-amber-950/30 p-3 text-xs text-amber-200">{selectedTarget.sectionWarnings[selectedSectionId]}</p>}
              {selectedTarget.protectedDestinations?.[selectedSectionId] && <p className="rounded-lg bg-adm-chip p-3 text-xs text-adm-muted">Protected application destination: <code className="break-all">{selectedTarget.protectedDestinations[selectedSectionId]}</code>. Preview actions are inert.</p>}
              {Object.keys(selectedSectionErrors).length > 0 && <div role="alert" className="rounded-lg border border-adm-red/40 bg-adm-red-bg p-3 text-xs text-adm-red">This section has validation errors. Correct the marked fields before saving a draft.
                <ul className="mt-1 list-disc pl-4">{Object.entries(selectedSectionErrors).map(([field, message]) => <li key={field}>{field} · {message}</li>)}</ul>
              </div>}
              <div className="flex flex-wrap gap-2 border-t border-adm-line pt-4">
                <button onClick={validateSection} className="rounded-lg border border-adm-line bg-adm-chip px-3 py-2 text-xs font-semibold hover:border-adm-lime">Validate section</button>
                <button onClick={() => setConfirmation('reset')} disabled={busy} className="rounded-lg border border-adm-line bg-adm-chip px-3 py-2 text-xs font-semibold hover:border-adm-lime">Reset section</button>
                <button onClick={() => setConfirmation('discard')} disabled={!hasUnsavedChanges || busy} className="rounded-lg border border-adm-line bg-adm-chip px-3 py-2 text-xs font-semibold disabled:opacity-40">Discard unsaved edits</button>
              </div>
            </section>

            <section className="min-w-0 rounded-xl border border-adm-line bg-adm-card p-4 sm:p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><p className="text-[10px] font-bold uppercase tracking-widest text-adm-lime">Admin only</p><h2 className="mt-1 text-lg font-semibold">Section preview</h2></div><button onClick={() => setPreviewOpen((open) => !open)} className="rounded-lg border border-adm-line bg-adm-chip px-3 py-2 text-xs">{previewOpen ? 'Hide preview' : 'Show preview'}</button></div>
              <div className="min-w-0 [overflow-wrap:anywhere]">
                {previewOpen ? renderPreview() : <p className="rounded-lg bg-adm-chip p-4 text-sm text-adm-muted">Preview hidden.</p>}
              </div>
              <p className="mt-3 text-[11px] text-adm-muted">Preview only. Buttons and links are visual and do not start bookings, payments, authentication, or wallet operations.</p>
            </section>
          </div>

          <section className="space-y-4 rounded-xl border border-adm-line bg-adm-card p-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div><p className="text-sm font-semibold">Content status</p><p className="mt-1 text-xs text-adm-muted">{serverRecord ? `Version ${serverVersion} · ${isPublished ? `Published version ${publishedVersion}` : 'Not published'} · Updated ${serverRecord.updated_at}${isPublished ? ` · Published ${serverRecord.published_at}` : ''}` : 'No saved version loaded.'} Saving updates the draft only.</p></div>
              {databaseSaving || databasePublishing || databaseRefreshing ? <span className="inline-flex items-center gap-2 text-xs text-adm-muted"><LoaderCircle size={14} className="animate-spin" />{databaseSaving ? 'Saving draft…' : databasePublishing ? 'Publishing…' : 'Refreshing latest version…'}</span> : null}
            </div>
            {recordError && <p role="alert" className="text-xs text-adm-red">{recordError}</p>}
            {localDraft && <div className="rounded-lg border border-amber-700/40 bg-amber-950/20 p-3">
              <p className="text-xs text-amber-100">{localDraft.error || (browserDraftCompatible
                ? 'A browser recovery draft matches the current database version. Review it before applying.'
                : 'A saved browser draft has an older or unverified baseline. Review individual changes before applying.')}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {!localDraft.error && <button onClick={() => setReview(getDraftReview('browser'))} disabled={!canReview || busy} className="rounded-lg border border-adm-line bg-adm-chip px-3 py-2 text-xs disabled:opacity-40">Review saved browser draft</button>}
                {localDraft.raw != null && <button onClick={() => setConfirmation('discardBrowser')} disabled={busy} className="rounded-lg border border-adm-line bg-adm-chip px-3 py-2 text-xs disabled:opacity-40">Discard browser draft</button>}
              </div>
            </div>}
            {canReview && reviewRequired && <div className="rounded-lg border border-adm-orange/50 bg-amber-950/20 p-3 text-xs text-adm-orange" role="status">The editor is based on a different database draft. Review and reconcile your edits or load the latest draft before saving.</div>}
            {versionConflict && <div className="rounded-lg border border-adm-orange/50 bg-amber-950/20 p-3 text-xs text-adm-orange" role="alert">Version conflict: your editor changes are retained. Refresh the latest server version and review before saving again.</div>}
            {databaseUncertain && !versionConflict && <div className="rounded-lg border border-adm-orange/50 bg-amber-950/20 p-3 text-xs text-adm-orange" role="alert">The last database operation could not be confirmed. Refresh the server version before trying another operation.</div>}
            <div className="flex flex-wrap gap-2 border-t border-adm-line pt-4">
              <button onClick={saveDatabaseDraft} disabled={!databaseRecordReady || !hasDatabaseChanges || versionConflict || databaseSaving || databasePublishing || databaseRefreshing || imageUploadInProgress} className="rounded-lg bg-adm-lime px-4 py-2.5 text-sm font-bold text-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adm-lime focus-visible:ring-offset-2 focus-visible:ring-offset-adm-card disabled:cursor-not-allowed disabled:opacity-40">{databaseSaving ? 'Saving…' : 'Save draft'}</button>
              <button onClick={() => { setPublishConfirmation({ contentKey: selectedPageId, expectedVersion: serverRecord?.version }); setConfirmation('publish'); }} disabled={!databaseRecordReady || hasDatabaseChanges || versionConflict || databaseSaving || databasePublishing || databaseRefreshing || imageUploadInProgress || (isPublished && publishedVersion === serverVersion)} aria-describedby="page-settings-publication-help" className="rounded-lg border border-adm-lime px-4 py-2.5 text-sm font-semibold text-adm-lime focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adm-lime disabled:cursor-not-allowed disabled:opacity-40">Publish</button>
              {(serverRecord || recordError) && <button onClick={refreshDatabaseVersion} disabled={busy} className="rounded-lg border border-adm-line bg-adm-chip px-3 py-2 text-xs disabled:opacity-40">{recordError ? 'Retry this target' : 'Refresh latest version'}</button>}
              {serverRecord && <button onClick={() => setConfirmation('database')} disabled={!canReview || busy} className="rounded-lg border border-adm-line bg-adm-chip px-3 py-2 text-xs disabled:opacity-40">Load saved draft</button>}
              {reviewRequired && <button onClick={() => setReview(getDraftReview('editor'))} disabled={!canReview || busy} className="rounded-lg border border-adm-line bg-adm-chip px-3 py-2 text-xs disabled:opacity-40">Review and reconcile changes</button>}
            </div>
            {!databaseRecordReady && <p className="text-xs text-adm-muted">Save and publish are unavailable until the latest content version is loaded.</p>}
            {hasDatabaseChanges && serverRecord && <p id="page-settings-publication-help" className="text-xs text-adm-orange" role="status">Editor content differs from the database draft. Save it before publishing.</p>}
            {!hasDatabaseChanges && isPublished && publishedVersion === serverVersion && <p id="page-settings-publication-help" className="text-xs text-adm-muted" role="status">This draft is already published at version {serverVersion}. Make a content change before publishing again.</p>}
          </section>

          {developmentMode && <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-adm-line bg-adm-card p-4">
            <div><p className="text-sm font-semibold">Local development draft</p><p className="mt-1 text-xs text-adm-muted">{selectedTarget.label} draft is saved independently in this browser only. Not written to Neon or published to customers.</p></div>
            <button onClick={() => localDraft?.raw != null ? setConfirmation('saveBrowser') : saveDevelopmentDraft()} disabled={!developmentMode || busy} className="rounded-lg bg-adm-lime px-4 py-2.5 text-sm font-bold text-black disabled:cursor-not-allowed disabled:opacity-40">Save {selectedTarget.label} draft</button>
          </section>}
        </div>
      </div>

      {activeConfirmation && <AdminDialog labelledBy="page-settings-confirm-title" describedBy="page-settings-confirm-description" onDismiss={dismissConfirmation}>
        <div className="w-full max-w-md rounded-xl border border-adm-line bg-adm-card p-5">
          <h2 id="page-settings-confirm-title" className="text-lg font-semibold">{activeConfirmation[0]}</h2>
          <p id="page-settings-confirm-description" className="mt-2 text-sm text-adm-muted">{activeConfirmation[1]}</p>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <button type="button" data-dialog-focus onClick={dismissConfirmation} className="rounded-lg border border-adm-line px-3 py-2 text-sm">Cancel</button>
            <button type="button" disabled={busy} onClick={() => { dismissConfirmation(); activeConfirmation[2](); }}
              className="rounded-lg bg-adm-lime px-3 py-2 text-sm font-semibold text-black disabled:opacity-40">{confirmation === 'publish' ? 'Publish now' : 'Confirm'}</button>
          </div>
        </div>
      </AdminDialog>}
      {review && <PageSettingsDraftReview review={review} hasUnsavedChanges={hasUnsavedChanges}
        onDismiss={() => setReview(null)} onApply={reconcileDraft} />}
      <span className="sr-only">Editor state content id {content.pageId || content.contentId}</span>
    </div>
  );
}

export default PageSettingsPage;
