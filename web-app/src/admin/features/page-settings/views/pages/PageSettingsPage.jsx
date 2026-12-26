import { useRef, useState } from 'react';
import {
  CalendarDays, Clock, Dumbbell, FileText, LoaderCircle, ShieldCheck, Smartphone, Target, Users,
} from 'lucide-react';
import usePageSettings from '../../viewmodels/usePageSettings';
import AdminDialog from '../../../../../shared/components/Dialog';
import PageSettingsFooterPreview from '../components/PageSettingsFooterPreview';
import PageSettingsHeaderPreview from '../components/PageSettingsHeaderPreview';
import PageSettingsCustomerPagePreview from '../components/PageSettingsCustomerPagePreview';
import {
  approvedFeatureIcons,
  excludedWebsitePages,
  HEADER_BOOKING_CTA_ROUTE,
  footerRouteMap,
  headerNavigationDefinitions,
  headerRouteMap,
  isSafeImageReference,
  pendingWebsitePages,
} from '../../models/pageSettingsModel';

const featureIconComponents = { ShieldCheck, Smartphone, Dumbbell, Users, CalendarDays, Target };
const podIconComponents = { Dumbbell, Target, Users, Clock, ShieldCheck };

const inputClass = 'mt-1 min-h-11 w-full min-w-0 rounded-lg border border-adm-line bg-adm-chip px-3 py-2.5 text-sm text-white outline-none focus:border-adm-lime';
const textFieldClass = 'block min-w-0 text-xs font-medium text-adm-muted';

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

function PageSettingsImageField({ label, value, alt, fieldPath, uploadState, canUpload, onChange, onUpload, onReset, onApplyUpload }) {
  const fileInput = useRef(null);
  const uploading = uploadState?.status === 'uploading';
  return (
    <div className="space-y-2 rounded-lg border border-adm-line bg-adm-chip/40 p-3">
      <label className={textFieldClass}>{label}
        <input type="text" maxLength={2048} value={value} onChange={(event) => onChange(fieldPath, event.target.value)} className={inputClass} />
      </label>
      <ImageReferencePreview src={value} alt={alt} />
      <div className="flex flex-wrap gap-2">
        <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" className="sr-only"
          aria-label={`Choose ${label.toLowerCase()}`} disabled={!canUpload || uploading}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) onUpload(fieldPath, file);
          }} />
        <button type="button" onClick={() => fileInput.current?.click()} disabled={!canUpload || uploading}
          className="rounded-lg border border-adm-lime px-3 py-2 text-xs font-semibold text-adm-lime disabled:cursor-not-allowed disabled:opacity-40">
          {uploading ? 'Uploading image…' : value ? 'Replace Image' : 'Upload Image'}
        </button>
        <button type="button" onClick={() => onReset(fieldPath)} disabled={uploading}
          className="rounded-lg border border-adm-line px-3 py-2 text-xs font-semibold text-white disabled:opacity-40">Reset to Default</button>
        {uploadState?.status === 'stale' && <button type="button" onClick={() => onApplyUpload(fieldPath, uploadState.secureUrl)}
          className="rounded-lg border border-adm-line px-3 py-2 text-xs font-semibold text-adm-lime">Use completed upload</button>}
      </div>
      {uploading && <p role="status" className="text-xs text-adm-muted">Uploading to secure image storage. This does not save or publish website content.</p>}
      {uploadState?.message && <p role={uploadState.status === 'error' ? 'alert' : 'status'} className={`text-xs ${uploadState.status === 'error' || uploadState.status === 'stale' ? 'text-adm-orange' : 'text-adm-green'}`}>{uploadState.message}</p>}
    </div>
  );
}

function PageSettingsPage() {
  const {
    content, selectedPageId, selectedTarget, targets, sections, selectedSection, selectedSectionId, sectionContent,
    selectedSectionErrors, validationErrors, hasUnsavedChanges, previewOpen,
    unsavedChangesByTarget, draftSavedAt, developmentMode, error, success,
    apiConnection, apiLoading, apiLoadError, serverRecord, databaseRecordReady,
    serverVersion, isPublished, publishedVersion,
    localDraftAvailable, browserDraftDiffersFromDatabase, hasDatabaseChanges, databaseSaving, databasePublishing,
    databaseRefreshing, versionConflict, databaseUncertain, retryDatabaseLoad,
    imageUploadByField, imageUploadInProgress,
    selectPage, selectSection, updateField, updateItemField, validateSection,
    resetSection, discardChanges, saveDevelopmentDraft, saveDatabaseDraft, publishDatabaseDraft,
    getImageFieldPath, updateImageReference, resetImageReference, uploadImageForField, applyCompletedImageUpload,
    refreshDatabaseVersion, loadDatabaseDraftIntoEditor, loadBrowserDraftIntoEditor, setPreviewOpen,
  } = usePageSettings();
  const [confirmation, setConfirmation] = useState('');
  const [publishConfirmation, setPublishConfirmation] = useState(null);
  const dismissConfirmation = () => { setConfirmation(''); setPublishConfirmation(null); };
  const sectionError = (field) => selectedSectionErrors[field] || '';
  const fullError = (key) => validationErrors[`${selectedSectionId}.${key}`] || '';

  const renderField = (field) => {
    const value = sectionContent[field.key] ?? '';
    const invalid = sectionError(field.key);
    const isImage = field.type === 'image';
    const imageFieldPath = isImage ? getImageFieldPath(selectedSectionId, field.key) : null;
    if (imageFieldPath) {
      const uploadState = imageUploadByField[`${selectedPageId}\u0000${imageFieldPath}`];
      return <PageSettingsImageField key={field.key} label={field.label} value={value} alt={sectionContent.imageAlt}
        fieldPath={imageFieldPath} uploadState={uploadState} canUpload={databaseRecordReady && !versionConflict && !databaseUncertain}
        onChange={updateImageReference} onUpload={uploadImageForField} onReset={resetImageReference}
        onApplyUpload={(path, url) => applyCompletedImageUpload(selectedPageId, path, url)} />;
    }
    if (field.type === 'readonly') return <div key={field.key} className="rounded-lg border border-adm-line bg-adm-chip p-3 text-xs"><span className="block font-medium text-adm-muted">{field.label}</span><span className="mt-1 block whitespace-pre-wrap text-white">{value}</span>{field.hint && <span className="mt-1 block text-[11px] text-adm-orange">{field.hint}</span>}</div>;
    return (
      <label key={field.key} className={textFieldClass}>
        {field.label}
        {field.type === 'textarea'
          ? <textarea rows={4} maxLength={field.maxLength || 2000} value={value} onChange={(event) => updateField(field.key, event.target.value)} className={`${inputClass} resize-y`} />
          : <input type="text" maxLength={field.maxLength || 500} value={value} onChange={(event) => updateField(field.key, event.target.value)} className={inputClass} />}
        {field.hint && <span className="mt-1 block text-[11px] text-adm-orange">{field.hint}</span>}
        {invalid && <span role="alert" className="mt-1 block text-xs text-adm-red">{invalid}</span>}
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
                  fieldPath={imageFieldPath} uploadState={uploadState}
                  canUpload={databaseRecordReady && !versionConflict && !databaseUncertain}
                  onChange={updateImageReference} onUpload={uploadImageForField} onReset={resetImageReference}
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
    <div className="min-w-0 space-y-5 text-white">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div><p className="text-xs font-semibold uppercase tracking-widest text-adm-lime">Website content</p><h1 className="mt-2 text-2xl font-bold">Page Settings</h1><p className="mt-1 max-w-2xl text-sm text-adm-muted">Edit website copy and shared content. Browser drafts stay local; database drafts require a separate save and are published only after explicit confirmation.</p></div>
        {developmentMode && <span className="rounded-full border border-amber-700/60 bg-amber-950/40 px-3 py-1.5 text-xs font-semibold text-amber-200">Development draft mode</span>}
      </div>

      <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-adm-line bg-adm-card p-4" aria-live="polite">
        <div className="flex items-start gap-3">
          {apiLoading ? <LoaderCircle size={17} className="mt-0.5 animate-spin text-adm-lime" aria-hidden="true" /> : <span className={`mt-1 h-2.5 w-2.5 rounded-full ${apiConnection === 'available' ? 'bg-adm-green' : 'bg-adm-orange'}`} aria-hidden="true" />}
          <div><p className="text-sm font-semibold">{apiLoading ? 'Loading database content…' : apiConnection === 'available' ? 'Database CMS available' : apiConnection === 'error' ? 'Database CMS unavailable' : 'Database CMS not connected'}</p>
            <p className="mt-1 text-xs text-adm-muted">{apiConnection === 'available' ? 'Database drafts are versioned. Publication is a separate, explicit action.' : apiLoadError || 'Connecting to the authenticated Admin Website Content API.'}</p>
            {apiConnection === 'error' && <button type="button" onClick={retryDatabaseLoad} disabled={apiLoading} className="mt-2 rounded-lg border border-adm-line bg-adm-chip px-3 py-2 text-xs font-semibold disabled:opacity-40">Retry database loading</button>}</div>
        </div>
      </section>

      <div className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-[220px_minmax(0,1fr)]">
        <aside className="min-w-0 space-y-4">
          <section className="rounded-xl border border-adm-line bg-adm-card p-3">
            <h2 className="px-2 pb-2 text-[10px] font-bold uppercase tracking-widest text-adm-muted">Pages</h2>
            {targets.filter((target) => target.category === 'page').map((target) => <button key={target.id} onClick={() => selectPage(target.id)} className={`mb-1 flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left text-sm ${selectedPageId === target.id ? 'bg-adm-lime font-bold text-black' : 'text-white hover:bg-adm-chip'}`}><span>{target.label}</span>{unsavedChangesByTarget[target.id] && <span className="text-[9px] uppercase">Unsaved</span>}</button>)}
            <p className="px-3 pb-1 pt-4 text-[10px] font-bold uppercase tracking-widest text-adm-muted">Shared content</p>
            {targets.filter((target) => target.category === 'shared').map((target) => <button key={target.id} onClick={() => selectPage(target.id)} className={`mb-1 flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left text-sm ${selectedPageId === target.id ? 'bg-adm-lime font-bold text-black' : 'text-white hover:bg-adm-chip'}`}><span>{target.label}</span>{unsavedChangesByTarget[target.id] ? <span className="text-[9px] uppercase">Unsaved</span> : <span className="text-[9px] uppercase text-adm-orange">Ready</span>}</button>)}
          </section>
          {pendingWebsitePages.length > 0 && <section className="rounded-xl border border-adm-line bg-adm-card p-3">
            <h2 className="px-2 pb-2 text-[10px] font-bold uppercase tracking-widest text-adm-muted">Other website pages</h2>
            {pendingWebsitePages.map((page) => <div key={page.id} className="mb-1 flex items-center justify-between gap-2 rounded-lg px-2 py-2 text-xs text-neutral-400"><span>{page.label}</span><span className="shrink-0 text-[9px] uppercase text-adm-orange">Pending</span></div>)}
          </section>}
          {excludedWebsitePages.map((page) => <p key={page.id} title={page.reason} className="rounded-lg border border-adm-line bg-adm-card px-3 py-2 text-[10px] text-adm-muted">{page.label}: application-managed; not editable here.</p>)}
        </aside>

        <div className="min-w-0 space-y-4">
          <section className="rounded-xl border border-adm-line bg-adm-card p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3"><div><div className="flex items-center gap-2"><FileText size={17} className="text-adm-lime" /><h2 className="text-lg font-semibold">{selectedTarget.id === 'home' ? 'Home Page editor' : selectedTarget.category === 'shared' ? `Shared ${selectedTarget.label} editor` : `${selectedTarget.label} editor`}</h2></div><p className="mt-1 text-xs text-adm-muted">{selectedTarget.id === 'home' ? 'Seven sections · routes and business behavior are locked' : selectedTarget.category === 'shared' ? `Shared across ${selectedTarget.sharedPageCount} customer pages · destinations are locked` : `${sections.length} sections · application behavior and internal routes are locked`}</p></div><span className={`rounded-full px-3 py-1 text-xs font-semibold ${hasUnsavedChanges ? 'bg-adm-amber-bg text-adm-orange' : 'bg-adm-chip text-adm-muted'}`}>{hasUnsavedChanges ? 'Unsaved changes' : 'No unsaved changes'}</span></div>
            <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 2xl:grid-cols-4">
              {sections.map((section, index) => {
                const invalid = Object.keys(validationErrors).some((key) => key.startsWith(`${section.id}.`));
                return <button key={section.id} onClick={() => selectSection(section.id)} aria-current={selectedSectionId === section.id ? 'step' : undefined} className={`rounded-lg border p-3 text-left transition ${selectedSectionId === section.id ? 'border-adm-lime bg-adm-lime/10' : 'border-adm-line bg-adm-chip hover:border-neutral-500'}`}><span className="flex items-center justify-between gap-2"><span className="text-sm font-semibold">{String(index + 1).padStart(2, '0')} · {section.label}</span>{invalid && <span className="text-[10px] text-adm-red">Needs attention</span>}</span><span className="mt-1 block text-[11px] leading-4 text-adm-muted">{section.description}</span></button>;
              })}
            </div>
            <p className="mt-3 text-xs text-adm-muted">Your edits remain in this editor when you switch sections. {draftSavedAt && `Browser draft saved ${new Date(draftSavedAt).toLocaleString()}.`}</p>
          </section>

          <div className="grid min-w-0 grid-cols-1 gap-4 2xl:grid-cols-2">
            <section className="min-w-0 space-y-4 rounded-xl border border-adm-line bg-adm-card p-4 sm:p-5">
              <div><p className="text-[10px] font-bold uppercase tracking-widest text-adm-lime">{selectedSection.label}</p><h2 className="mt-1 text-lg font-semibold">Edit section content</h2><p className="mt-1 text-xs text-adm-muted">Text is rendered as plain text. HTML and executable values are not accepted.</p></div>
              {!serverRecord && <p className="rounded-lg border border-adm-orange/40 bg-amber-950/20 p-3 text-xs text-amber-100" role="status">This is a local-only working copy. No database record has loaded; database save and publish are unavailable.</p>}
              {error && <div role="alert" className="rounded-lg border border-adm-red/40 bg-adm-red-bg p-3 text-xs text-adm-red">{error}</div>}
              {success && <div role="status" className="rounded-lg border border-adm-green/40 bg-adm-green-bg p-3 text-xs text-adm-green">{success}</div>}
              {selectedTarget.fieldDefinitions[selectedSectionId]?.map(renderField)}
              {renderRepeatedFields()}
              {selectedTarget.sectionWarnings?.[selectedSectionId] && <p className="rounded-lg border border-amber-700/50 bg-amber-950/30 p-3 text-xs text-amber-200">{selectedTarget.sectionWarnings[selectedSectionId]}</p>}
              {selectedTarget.protectedDestinations?.[selectedSectionId] && <p className="rounded-lg bg-adm-chip p-3 text-xs text-adm-muted">Protected application destination: <code className="break-all">{selectedTarget.protectedDestinations[selectedSectionId]}</code>. Preview actions are inert.</p>}
              {Object.keys(selectedSectionErrors).length > 0 && <div role="alert" className="rounded-lg border border-adm-red/40 bg-adm-red-bg p-3 text-xs text-adm-red">This section has validation errors. Correct the marked fields before saving a draft.</div>}
              <div className="flex flex-wrap gap-2 border-t border-adm-line pt-4">
                <button onClick={validateSection} className="rounded-lg border border-adm-line bg-adm-chip px-3 py-2 text-xs font-semibold hover:border-adm-lime">Validate section</button>
                <button onClick={() => setConfirmation('reset')} className="rounded-lg border border-adm-line bg-adm-chip px-3 py-2 text-xs font-semibold hover:border-adm-lime">Reset section</button>
                <button onClick={() => setConfirmation('discard')} disabled={!hasUnsavedChanges} className="rounded-lg border border-adm-line bg-adm-chip px-3 py-2 text-xs font-semibold disabled:opacity-40">Discard unsaved edits</button>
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
              <div><p className="text-sm font-semibold">Database draft</p><p className="mt-1 text-xs text-adm-muted">{serverRecord ? `Version ${serverVersion} · ${isPublished ? `Published version ${publishedVersion}` : 'Not published'} · Updated ${serverRecord.updated_at}${isPublished ? ` · Published ${serverRecord.published_at}` : ''}` : 'No database version loaded.'} Saving updates the CMS draft only.</p></div>
              {databaseSaving || databasePublishing || databaseRefreshing ? <span className="inline-flex items-center gap-2 text-xs text-adm-muted"><LoaderCircle size={14} className="animate-spin" />{databaseSaving ? 'Saving database draft…' : databasePublishing ? 'Publishing…' : 'Refreshing server version…'}</span> : null}
            </div>
            {localDraftAvailable && serverRecord && <div className="rounded-lg border border-amber-700/40 bg-amber-950/20 p-3">
              <p className="text-xs text-amber-100">{browserDraftDiffersFromDatabase ? 'The saved browser draft differs from the database draft. It remains stored locally and has not been uploaded.' : 'A browser draft is also saved locally. It remains separate from the database draft.'}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button onClick={() => setConfirmation('database')} disabled={databaseSaving || databasePublishing || databaseRefreshing} className="rounded-lg border border-adm-line bg-adm-chip px-3 py-2 text-xs disabled:opacity-40">Load database draft into editor</button>
                <button onClick={() => setConfirmation('browser')} disabled={databaseSaving || databasePublishing || databaseRefreshing} className="rounded-lg border border-adm-line bg-adm-chip px-3 py-2 text-xs disabled:opacity-40">Load saved browser draft</button>
              </div>
            </div>}
            {versionConflict && <div className="rounded-lg border border-adm-orange/50 bg-amber-950/20 p-3 text-xs text-adm-orange" role="alert">Version conflict: your editor changes are retained. Refresh the latest server version and review before saving again.</div>}
            {databaseUncertain && !versionConflict && <div className="rounded-lg border border-adm-orange/50 bg-amber-950/20 p-3 text-xs text-adm-orange" role="alert">The last database operation could not be confirmed. Refresh the server version before trying another operation.</div>}
            <div className="flex flex-wrap gap-2 border-t border-adm-line pt-4">
              <button onClick={saveDatabaseDraft} disabled={!databaseRecordReady || !hasDatabaseChanges || versionConflict || databaseSaving || databasePublishing || databaseRefreshing || imageUploadInProgress} className="rounded-lg bg-adm-lime px-4 py-2.5 text-sm font-bold text-black disabled:cursor-not-allowed disabled:opacity-40">{databaseSaving ? 'Saving…' : 'Save database draft'}</button>
              <button onClick={() => { setPublishConfirmation({ contentKey: selectedPageId, expectedVersion: serverRecord?.version }); setConfirmation('publish'); }} disabled={!databaseRecordReady || hasDatabaseChanges || versionConflict || databaseSaving || databasePublishing || databaseRefreshing || imageUploadInProgress} className="rounded-lg border border-adm-lime px-4 py-2.5 text-sm font-semibold text-adm-lime disabled:cursor-not-allowed disabled:opacity-40">Publish database draft</button>
              {serverRecord && <button onClick={refreshDatabaseVersion} disabled={databaseSaving || databasePublishing || databaseRefreshing} className="rounded-lg border border-adm-line bg-adm-chip px-3 py-2.5 text-sm disabled:opacity-40">Refresh server version</button>}
            </div>
            {!databaseRecordReady && <p className="text-xs text-adm-muted">Database save and publish are disabled until an authoritative database record is loaded and current.</p>}
            {hasDatabaseChanges && serverRecord && <p className="text-xs text-adm-orange">Editor content differs from the database draft. Save it before publishing.</p>}
          </section>

          <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-adm-line bg-adm-card p-4">
            <div><p className="text-sm font-semibold">Local development draft</p><p className="mt-1 text-xs text-adm-muted">{selectedTarget.label} draft is saved independently in this browser only. Not written to Neon or published to customers.</p></div>
            <button onClick={saveDevelopmentDraft} disabled={!developmentMode} className="rounded-lg bg-adm-lime px-4 py-2.5 text-sm font-bold text-black disabled:cursor-not-allowed disabled:opacity-40">Save {selectedTarget.label} draft</button>
          </section>
        </div>
      </div>

      {confirmation && <AdminDialog labelledBy="page-settings-confirm-title" onDismiss={dismissConfirmation}><div className="w-full max-w-md rounded-xl border border-adm-line bg-adm-card p-5"><h2 id="page-settings-confirm-title" className="text-lg font-semibold">{confirmation === 'reset' ? 'Reset this section?' : confirmation === 'discard' ? 'Discard unsaved edits?' : confirmation === 'publish' ? 'Publish database draft?' : confirmation === 'database' ? 'Load database draft?' : 'Load saved browser draft?'}</h2><p className="mt-2 text-sm text-adm-muted">{confirmation === 'reset' ? 'This replaces the current section values with the website source defaults. The change remains unsaved until you save a local draft.' : confirmation === 'discard' ? 'This restores the last locally saved draft or the original website content.' : confirmation === 'publish' ? `This publishes the saved database draft for ${targets.find((target) => target.id === publishConfirmation?.contentKey)?.label || selectedTarget.label} at version ${publishConfirmation?.expectedVersion ?? 'unknown'} and makes it available through the public website content API. Unsaved editor changes are not included.` : confirmation === 'database' ? 'This replaces the editor content with the current database draft. The saved browser draft remains stored locally.' : 'This replaces the editor content with the saved browser draft only. It will not be uploaded until you save it to the database.'}</p><div className="mt-5 flex flex-wrap justify-end gap-2"><button type="button" data-dialog-focus onClick={dismissConfirmation} className="rounded-lg border border-adm-line px-3 py-2 text-sm">Cancel</button><button disabled={confirmation === 'publish' && databasePublishing} onClick={async () => { const action = confirmation; const target = publishConfirmation; dismissConfirmation(); if (action === 'reset') resetSection(); else if (action === 'discard') discardChanges(); else if (action === 'database') loadDatabaseDraftIntoEditor(); else if (action === 'browser') loadBrowserDraftIntoEditor(); else if (action === 'publish') await publishDatabaseDraft(target); }} className="rounded-lg bg-adm-lime px-3 py-2 text-sm font-semibold text-black disabled:opacity-40">{confirmation === 'publish' ? databasePublishing ? 'Publishing…' : 'Publish now' : 'Confirm'}</button></div></div></AdminDialog>}
      <span className="sr-only">Editor state content id {content.pageId || content.contentId}</span>
    </div>
  );
}

export default PageSettingsPage;
