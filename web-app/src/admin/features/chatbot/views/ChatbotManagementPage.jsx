import { useState } from 'react';
import { Bot, Check, CircleAlert, Plus, Search, Settings2, ShieldCheck, Sparkles } from 'lucide-react';
import { mapExternalAiAuthorization } from '../services/chatbotAdminApi.js';
import useChatbotManagement from '../viewmodels/useChatbotManagement.js';

const tabs = ['Settings', 'Knowledge Base', 'Categories', 'Test Chatbot'];
const field = 'mt-1 min-h-10 w-full rounded-lg border border-adm-line bg-adm-chip px-3 py-2 text-sm text-white outline-none focus:border-adm-lime';
const label = 'block text-xs font-medium text-adm-muted';
const button = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-adm-line px-3 py-2 text-xs font-semibold text-white hover:border-adm-lime/60 disabled:cursor-not-allowed disabled:opacity-50';
const primary = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-adm-lime px-4 py-2 text-xs font-bold text-black hover:bg-[#c5ff36] disabled:cursor-not-allowed disabled:opacity-50';
const initialEntry = (categoryId = '') => ({ categoryId, title: '', question: '', answer: '', keywords: '', aliases: '', accessLevel: 'PUBLIC', sourceModule: 'M06', sourceReference: '', expiresAt: '', isActive: true });
const toEntryInput = (form) => ({ categoryId: form.categoryId, question: (form.question || form.title).trim(), answer: form.answer.trim(),
  keywords: form.keywords.split(',').map((x) => x.trim()).filter(Boolean), aliases: form.aliases.split(',').map((x) => x.trim()).filter(Boolean),
  accessLevel: form.accessLevel, sourceModule: form.sourceModule, sourceReference: form.sourceReference.trim() || null,
  expiresAt: form.expiresAt || null, isActive: form.isActive });

const externalAiEligibilityText = Object.freeze({
  unpublished: 'Publish this knowledge before authorizing it.',
  not_public: 'Only PUBLIC knowledge can be authorized.',
  inactive: 'Activate the published knowledge before authorizing it.',
  unapproved: 'The published knowledge approval metadata is incomplete.',
  expired: 'This published version has expired. Publish a current version before authorizing it.',
  inactive_category: 'Activate its category before authorizing this knowledge.',
});

function ExternalAiAuthorization({ item, busy, onAuthorize, onRevoke }) {
  const authorization = mapExternalAiAuthorization(item);
  return <section className="mt-4 space-y-3 rounded-xl border border-adm-line bg-black/20 p-4" aria-label="External AI authorization">
    <div className="flex flex-wrap items-center gap-2">
      <ShieldCheck size={16} className={authorization.authorized ? 'text-adm-lime' : 'text-adm-muted'} />
      <h4 className="text-sm font-semibold">External AI disclosure</h4>
      <span className={`rounded-full px-2 py-1 text-[10px] ${authorization.authorized ? 'bg-adm-lime/10 text-adm-lime' : 'bg-white/5 text-adm-muted'}`}>
        {authorization.authorized ? `Authorized for published v${authorization.approvedVersion}` : 'Not authorized'}
      </span>
    </div>
    <p className="text-xs text-adm-muted">Only this exact published version may be sent to Gemini. Publishing a new version or deactivating this entry clears authorization; reactivation does not restore it.</p>
    {authorization.approvedAt && <p className="text-xs text-adm-muted">
      {authorization.authorized ? 'Authorized' : 'Previous authorization'} at {new Date(authorization.approvedAt).toLocaleString()}
      {authorization.approvedBy ? ` by Admin ${authorization.approvedBy}` : ''}.
    </p>}
    {!authorization.authorized && !authorization.canAuthorize
      && <p className="text-xs text-adm-muted">{externalAiEligibilityText[authorization.eligibility] || 'This knowledge is not eligible for external AI processing.'}</p>}
    <div className="flex flex-wrap gap-2">
      {authorization.canAuthorize && <button type="button" className={primary} disabled={busy} onClick={onAuthorize}>Authorize for Gemini AI</button>}
      {authorization.hasStoredAuthorization && <button type="button" className={button} disabled={busy} onClick={onRevoke}>Revoke authorization</button>}
    </div>
  </section>;
}

function KnowledgeDialog({ item, categories, onClose, onSave, busy }) {
  const [form, setForm] = useState(() => item ? ({ categoryId: item.draft_category_id, title: item.draft_question,
    question: item.draft_question, answer: item.draft_answer, keywords: (item.draft_keywords || []).join(', '),
    aliases: (item.draft_aliases || []).join(', '), accessLevel: item.draft_access_level, sourceModule: item.draft_source_module,
    sourceReference: item.draft_source_reference || '', expiresAt: item.draft_expires_at ? item.draft_expires_at.slice(0, 10) : '',
    isActive: item.draft_is_active }) : initialEntry(categories[0]?.id || ''));
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  return <div className="fixed inset-0 z-[100] grid place-items-center bg-black/70 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section role="dialog" aria-modal="true" aria-labelledby="chatbot-entry-title" className="max-h-[92dvh] w-full max-w-2xl overflow-auto rounded-2xl border border-adm-line bg-adm-card p-5 shadow-2xl">
      <h2 id="chatbot-entry-title" className="text-lg font-bold">{item ? 'Edit knowledge draft' : 'Create knowledge draft'}</h2>
      <p className="mt-1 text-xs text-adm-muted">Saving a draft does not change published answers. Editing invalidates approval for this draft version.</p>
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <label className={label}>Question / title<input className={field} maxLength={300} value={form.question} onChange={(e) => { set('question', e.target.value); set('title', e.target.value); }} /></label>
        <label className={label}>Category<select className={field} value={form.categoryId} onChange={(e) => set('categoryId', e.target.value)}>{categories.map((category) => <option key={category.id} value={category.id} disabled={!category.is_active}>{category.display_name}{category.is_active ? '' : ' (inactive)'}</option>)}</select></label>
        <label className={`${label} sm:col-span-2`}>Approved answer<textarea className={`${field} min-h-32`} maxLength={4000} value={form.answer} onChange={(e) => set('answer', e.target.value)} /></label>
        <label className={label}>Keywords, comma separated<input className={field} value={form.keywords} onChange={(e) => set('keywords', e.target.value)} /></label>
        <label className={label}>Aliases, comma separated<input className={field} value={form.aliases} onChange={(e) => set('aliases', e.target.value)} /></label>
        <label className={label}>Access classification<select className={field} value={form.accessLevel} onChange={(e) => set('accessLevel', e.target.value)}><option>PUBLIC</option><option>AUTHENTICATED_CUSTOMER</option></select></label>
        <label className={label}>Source module<select className={field} value={form.sourceModule} onChange={(e) => set('sourceModule', e.target.value)}>{['M01', 'M02', 'M03', 'M04', 'M06'].map((module) => <option key={module}>{module}</option>)}</select></label>
        <label className={label}>Source reference (optional)<input className={field} maxLength={200} value={form.sourceReference} onChange={(e) => set('sourceReference', e.target.value)} /></label>
        <label className={label}>Expiry date (optional)<input type="date" className={field} value={form.expiresAt} onChange={(e) => set('expiresAt', e.target.value)} /></label>
      </div>
      <div className="mt-6 flex justify-end gap-2"><button type="button" className={button} onClick={onClose}>Cancel</button><button type="button" className={primary} disabled={busy || !form.categoryId} onClick={() => onSave(toEntryInput(form), item?.row_version)}>{busy ? 'Saving…' : 'Save draft'}</button></div>
    </section>
  </div>;
}

export default function ChatbotManagementPage() {
  const model = useChatbotManagement();
  const [tab, setTab] = useState('Settings');
  const [settingsDraft, setSettingsDraft] = useState(null);
  const [categoryForm, setCategoryForm] = useState({ categoryKey: '', displayName: '' });
  const [editingCategory, setEditingCategory] = useState(null);
  const [categoryName, setCategoryName] = useState('');
  const [dialog, setDialog] = useState(null);
  const [externalAiConfirm, setExternalAiConfirm] = useState(null);
  const [externalAiConfirmed, setExternalAiConfirmed] = useState(false);
  const [testForm, setTestForm] = useState({ question: '', accessLevel: 'GUEST', testMode: 'knowledge_access' });
  const [testResult, setTestResult] = useState(null);
  const [testBusy, setTestBusy] = useState(false);
  const [testError, setTestError] = useState('');

  const settingsForm = settingsDraft ? (model.settings
    ? { ...model.settings, suggestedQuestionsText: model.settings.suggestedQuestions.join('\n') } : null);

  const saveSettings = async (event) => {
    event.preventDefault();
    const suggestedQuestions = settingsForm.suggestedQuestionsText.split('\n').map((line) => line.trim()).filter(Boolean);
    const saved = await model.mutate(() => model.api.updateSettings({ enabled: settingsForm.enabled,
      displayName: settingsForm.displayName.trim(), launcherText: settingsForm.launcherText.trim(), subtitle: settingsForm.subtitle.trim(),
      welcomeMessage: settingsForm.welcomeMessage, suggestedQuestions, fallbackMessage: settingsForm.fallbackMessage,
      signInGuidance: settingsForm.signInGuidance, supportContact: settingsForm.supportContact,
      expectedVersion: settingsForm.rowVersion }), 'Settings saved.');
    if (saved) setSettingsDraft(null);
    else if (model.error?.includes('changed')) await model.reload();
  };
  const saveKnowledge = async (value, version) => {
    const done = await model.mutate(() => version
      ? model.api.updateKnowledge(dialog.id, { ...value, expectedVersion: version })
      : model.api.createKnowledge(value), version ? 'Draft updated. Approval was cleared until this version is approved.' : 'Draft created.');
    if (done) setDialog(null);
  };
  const authorizeExternalAi = async () => {
    if (!externalAiConfirm || !externalAiConfirmed) return;
    const done = await model.mutate(() => model.api.authorizeExternalAi(
      externalAiConfirm.id, externalAiConfirm.row_version),
    'External AI authorization saved for the current published version.');
    if (done) setExternalAiConfirm(null);
  };
  const testQuestion = async (event) => {
    event.preventDefault(); setTestBusy(true); setTestError(''); setTestResult(null);
    try { setTestResult(await model.api.testQuestion(testForm)); }
    catch (failure) { setTestError(failure.message); }
    finally { setTestBusy(false); }
  };

  return <div className="mx-auto max-w-6xl space-y-5 text-white">
    <header className="flex flex-wrap items-start justify-between gap-4"><div><p className="text-xs font-semibold uppercase tracking-[.2em] text-adm-lime">Administration</p><h1 className="mt-1 text-2xl font-bold">Chatbot Management</h1><p className="mt-1 max-w-2xl text-sm text-adm-muted">Manage approved knowledge and customer-facing settings. Customer inference remains independently gated.</p></div><span className="inline-flex items-center gap-2 rounded-full border border-adm-line px-3 py-2 text-xs text-adm-muted"><ShieldCheck size={15} className="text-adm-lime" />Admin access</span></header>
    <div className="flex flex-wrap gap-2 border-b border-adm-line pb-3" role="tablist" aria-label="Chatbot management sections">{tabs.map((name) => <button key={name} type="button" role="tab" aria-selected={tab === name} onClick={() => setTab(name)} className={`rounded-lg px-4 py-2 text-xs font-semibold ${tab === name ? 'bg-adm-lime text-black' : 'border border-adm-line text-adm-muted hover:text-white'}`}>{name}</button>)}</div>
    {(model.error || model.notice) && <div className={`flex items-start gap-2 rounded-lg border p-3 text-sm ${model.error ? 'border-red-500/30 bg-red-950/30 text-red-200' : 'border-adm-lime/20 bg-adm-lime/5 text-adm-lime'}`} role={model.error ? 'alert' : 'status'}>{model.error ? <CircleAlert size={17} /> : <Check size={17} />}{model.error || model.notice}<button type="button" className="ml-auto underline" onClick={model.error ? model.reload : model.dismissNotice}>{model.error ? 'Retry' : 'Dismiss'}</button></div>}
    <div className="min-h-[calc(100dvh-12rem)]">
      {tab === 'Settings' && (model.settingsLoading ? <div className="rounded-xl border border-adm-line bg-adm-card p-8 text-sm text-adm-muted" role="status">Loading settingsâ€¦</div> : model.settingsError ? <div className="rounded-xl border border-red-500/30 bg-red-950/30 p-4 text-sm text-red-200" role="alert">{model.settingsError}<button type="button" className="ml-3 underline" onClick={model.reload}>Retry settings</button></div> : settingsForm && <form onSubmit={saveSettings} className="max-w-3xl space-y-4 rounded-xl border border-adm-line bg-adm-card p-5">
        <div className="flex items-center justify-between"><div><h2 className="font-semibold">Customer chatbot settings</h2><p className="mt-1 text-xs text-adm-muted">Version {settingsForm.rowVersion}. Enabling availability does not enable Gemini inference.</p></div><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={settingsForm.enabled} onChange={(e) => setSettingsDraft({ ...settingsForm, enabled: e.target.checked })} />Chat available</label></div>
        <section className="space-y-4 rounded-xl border border-adm-line bg-black/20 p-4" aria-labelledby="chatbot-branding-title"><div><h3 id="chatbot-branding-title" className="font-semibold">Chatbot Branding</h3><p className="mt-1 text-xs text-adm-muted">Branding updates appear to customers after Save Settings.</p></div><div className="grid gap-3 sm:grid-cols-2"><label className={label}>Chatbot Display Name<input className={field} value={settingsForm.displayName} onChange={(e) => setSettingsDraft({ ...settingsForm, displayName: e.target.value })} maxLength={40} required pattern="[^<>]*\S[^<>]*" title="Enter 1–40 plain-text characters." /></label><label className={label}>Launcher Button Text<input className={field} value={settingsForm.launcherText} onChange={(e) => setSettingsDraft({ ...settingsForm, launcherText: e.target.value })} maxLength={24} required pattern="[^<>]*\S[^<>]*" title="Enter 1–24 plain-text characters." /></label><label className={`${label} sm:col-span-2`}>Chatbot Subtitle<input className={field} value={settingsForm.subtitle} onChange={(e) => setSettingsDraft({ ...settingsForm, subtitle: e.target.value })} maxLength={80} required pattern="[^<>]*\S[^<>]*" title="Enter 1–80 plain-text characters." /></label></div><div className="rounded-xl border border-adm-line bg-[#171a18] p-4"><p className="text-[10px] uppercase tracking-wider text-adm-muted">Live preview · unsaved</p><div className="mt-3 flex items-center gap-3"><span className="grid size-10 place-items-center rounded-full bg-adm-lime text-black"><Bot size={19} /></span><div className="min-w-0"><p className="truncate font-semibold">{settingsForm.displayName}</p><p className="truncate text-xs text-adm-muted">{settingsForm.subtitle}</p></div></div><p className="mt-3 inline-flex rounded-full bg-adm-lime px-4 py-2 text-xs font-bold text-black">{settingsForm.launcherText}</p><p className="mt-3 rounded-lg border border-adm-line bg-adm-card p-3 text-xs text-adm-muted">{settingsForm.welcomeMessage}</p></div></section>
        <label className={label}>Welcome message<textarea className={`${field} min-h-20`} maxLength={500} value={settingsForm.welcomeMessage} onChange={(e) => setSettingsDraft({ ...settingsForm, welcomeMessage: e.target.value })} /></label>
        <label className={label}>Suggested questions (one per line, up to 8)<textarea className={`${field} min-h-24`} value={settingsForm.suggestedQuestionsText} onChange={(e) => setSettingsDraft({ ...settingsForm, suggestedQuestionsText: e.target.value })} /></label>
        <label className={label}>Safe fallback<textarea className={`${field} min-h-20`} maxLength={500} value={settingsForm.fallbackMessage} onChange={(e) => setSettingsDraft({ ...settingsForm, fallbackMessage: e.target.value })} /></label>
        <label className={label}>Guest sign-in guidance<textarea className={`${field} min-h-16`} maxLength={300} value={settingsForm.signInGuidance} onChange={(e) => setSettingsDraft({ ...settingsForm, signInGuidance: e.target.value })} /></label>
        <div className="grid gap-3 sm:grid-cols-2">{['label', 'email', 'phone', 'url'].map((key) => <label key={key} className={label}>Support {key}<input className={field} value={settingsForm.supportContact?.[key] || ''} onChange={(e) => setSettingsDraft({ ...settingsForm, supportContact: { ...settingsForm.supportContact, [key]: e.target.value } })} /></label>)}</div>
        <button className={primary} disabled={model.saving}><Settings2 size={15} />{model.saving ? 'Savingâ€¦' : 'Save settings'}</button>
      </form>)}
      {tab === 'Categories' && (model.categoriesLoading ? <div className="rounded-xl border border-adm-line bg-adm-card p-8 text-sm text-adm-muted" role="status">Loading categoriesâ€¦</div> : model.categoriesError ? <div className="rounded-xl border border-red-500/30 bg-red-950/30 p-4 text-sm text-red-200" role="alert">{model.categoriesError}<button type="button" className="ml-3 underline" onClick={model.reload}>Retry categories</button></div> : <section className="space-y-4"><form className="flex flex-wrap items-end gap-3 rounded-xl border border-adm-line bg-adm-card p-4" onSubmit={async (e) => { e.preventDefault(); const ok = await model.mutate(() => model.api.createCategory(categoryForm), 'Category created.'); if (ok) setCategoryForm({ categoryKey: '', displayName: '' }); }}><label className={`${label} min-w-40 flex-1`}>Stable category key<input className={field} maxLength={64} pattern="[a-z0-9][a-z0-9_-]{0,63}" value={categoryForm.categoryKey} onChange={(e) => setCategoryForm({ ...categoryForm, categoryKey: e.target.value })} required /></label><label className={`${label} min-w-48 flex-1`}>Display name<input className={field} maxLength={120} value={categoryForm.displayName} onChange={(e) => setCategoryForm({ ...categoryForm, displayName: e.target.value })} required /></label><button className={primary} disabled={model.saving}><Plus size={15} />Add category</button></form>
        <div className="overflow-hidden rounded-xl border border-adm-line bg-adm-card">{model.categories.length ? model.categories.map((category) => <div key={category.id} className="flex flex-wrap items-center gap-3 border-b border-adm-line p-4 last:border-0"><div className="min-w-0 flex-1"><p className="font-semibold">{category.display_name}</p><p className="text-xs text-adm-muted">{category.category_key} · version {category.row_version}</p></div><span className={`rounded-full px-2 py-1 text-[10px] ${category.is_active ? 'bg-adm-lime/10 text-adm-lime' : 'bg-white/5 text-adm-muted'}`}>{category.is_active ? 'Active' : 'Inactive'}</span><button className={button} onClick={() => { setEditingCategory(category); setCategoryName(category.display_name); }}>Edit</button><button className={button} disabled={model.saving} onClick={() => model.mutate(() => model.api.updateCategory(category.id, { expectedVersion: category.row_version, displayName: category.display_name, isActive: !category.is_active }), category.is_active ? 'Category deactivated.' : 'Category activated.')}>{category.is_active ? 'Deactivate' : 'Activate'}</button></div>) : <p className="p-6 text-sm text-adm-muted">No categories yet. Add one to create a knowledge draft.</p>}</div></section>)}
      {tab === 'Knowledge Base' && (model.knowledgeLoading ? <div className="rounded-xl border border-adm-line bg-adm-card p-8 text-sm text-adm-muted" role="status">Loading knowledgeâ€¦</div> : model.knowledgeError ? <div className="rounded-xl border border-red-500/30 bg-red-950/30 p-4 text-sm text-red-200" role="alert">{model.knowledgeError}<button type="button" className="ml-3 underline" onClick={model.reload}>Retry knowledge</button></div> : <section className="space-y-4"><select className="mt-1 min-h-10 max-w-xs rounded-lg border border-adm-line bg-adm-chip px-3 py-2 text-sm text-white" aria-label="Filter category" value={model.filters.categoryId} onChange={(e) => model.setFilters({ ...model.filters, categoryId: e.target.value })}><option value="">All categories</option>{model.categories.map((category) => <option key={category.id} value={category.id}>{category.display_name}</option>)}</select><div className="flex flex-wrap gap-2 rounded-xl border border-adm-line bg-adm-card p-4"><label className="relative min-w-52 flex-1"><Search size={15} className="absolute left-3 top-3 text-adm-muted" /><input className={`${field} mt-0 pl-9`} placeholder="Search drafts and published entries" value={model.filters.search} onChange={(e) => model.setFilters({ ...model.filters, search: e.target.value })} /></label><select className={`${field} mt-0 min-w-44`} aria-label="Filter access classification" value={model.filters.accessLevel} onChange={(e) => model.setFilters({ ...model.filters, accessLevel: e.target.value })}><option value="">All access levels</option><option>PUBLIC</option><option>AUTHENTICATED_CUSTOMER</option></select><select className={`${field} mt-0 min-w-36`} aria-label="Filter publication status" value={model.filters.status} onChange={(e) => model.setFilters({ ...model.filters, status: e.target.value })}><option value="">All states</option>{['draft', 'approved', 'published', 'active', 'inactive'].map((x) => <option key={x}>{x}</option>)}</select><button className={primary} disabled={!model.categories.some((item) => item.is_active)} onClick={() => setDialog({})}><Plus size={15} />New draft</button></div>
        <div className="grid gap-3">{model.knowledge.map((item) => <article key={item.id} className="rounded-xl border border-adm-line bg-adm-card p-4">
          <div className="flex flex-wrap items-start gap-3"><div className="min-w-0 flex-1">
            <div className="flex flex-wrap gap-2"><span className="rounded-full bg-adm-lime/10 px-2 py-1 text-[10px] text-adm-lime">{item.draft_access_level}</span><span className="rounded-full bg-white/5 px-2 py-1 text-[10px] text-adm-muted">{item.draft_category_name}</span><span className="rounded-full bg-white/5 px-2 py-1 text-[10px] text-adm-muted">{item.published_version ? `Published v${item.published_version}` : 'Not published'}</span>{item.approved_draft_version === item.draft_version && <span className="rounded-full bg-emerald-500/10 px-2 py-1 text-[10px] text-emerald-300">Approved draft v{item.approved_draft_version}</span>}</div>
            <h3 className="mt-3 font-semibold">{item.draft_question}</h3><p className="mt-1 line-clamp-2 text-sm text-adm-muted">{item.draft_answer}</p>
            <p className="mt-2 text-[10px] text-adm-muted">Source {item.draft_source_module}{item.draft_source_reference ? ` Â· ${item.draft_source_reference}` : ''} Â· row version {item.row_version}{item.draft_expires_at ? ` Â· expires ${new Date(item.draft_expires_at).toLocaleDateString()}` : ''}</p>
          </div><div className="flex flex-wrap gap-2"><button className={button} disabled={model.saving} onClick={() => setDialog(item)}>Edit draft</button>
            <button className={button} disabled={model.saving || item.approved_draft_version === item.draft_version} onClick={() => model.mutate(() => model.api.approveKnowledge(item.id, item.row_version), 'Current draft version approved.')}>Approve</button>
            <button className={primary} disabled={model.saving || item.approved_draft_version !== item.draft_version} onClick={() => model.mutate(() => model.api.publishKnowledge(item.id, item.row_version), 'Approved draft published.')}>Publish</button>
            {item.published_version && <button className={button} disabled={model.saving} onClick={() => model.mutate(() => model.api.setKnowledgeActive(item.id, !item.published_is_active, item.row_version), item.published_is_active ? 'Published entry deactivated.' : 'Published entry activated.')}>{item.published_is_active ? 'Deactivate' : 'Activate'}</button>}
          </div></div>
          <ExternalAiAuthorization item={item} busy={model.saving}
            onAuthorize={() => { setExternalAiConfirmed(false); setExternalAiConfirm(item); }}
            onRevoke={() => model.mutate(() => model.api.revokeExternalAi(item.id, item.row_version), 'External AI authorization revoked.')} />
        </article>)}{!model.knowledge.length && <p className="rounded-xl border border-dashed border-adm-line p-8 text-center text-sm text-adm-muted">No knowledge entries match these filters.</p>}</div></section>)}
      {tab === 'Test Chatbot' && <section className="max-w-3xl rounded-xl border border-adm-line bg-adm-card p-5">
        <div className="flex items-center gap-2"><Sparkles size={18} className="text-adm-lime" /><h2 className="font-semibold">{model.settings?.displayName || 'FitPod Assistant'} · chatbot test</h2></div>
        <p className="mt-1 text-xs text-adm-muted">{model.settings?.subtitle || 'Your Virtual Assistant'} · Tests use published knowledge and simulated access only. No customer identity or private customer records are used.</p>
        <form className="mt-4 space-y-3" onSubmit={testQuestion}>
          <label className={label}>Test mode<select className={field} value={testForm.testMode} onChange={(e) => setTestForm({ ...testForm, testMode: e.target.value })}>
            <option value="knowledge_access">Knowledge &amp; Access Test · no Gemini</option><option value="live_ai">Live AI Test · Gemini when eligible</option>
          </select></label>
          <label className={label}>Simulated access<select className={field} value={testForm.accessLevel} onChange={(e) => setTestForm({ ...testForm, accessLevel: e.target.value })}>
            <option value="GUEST">GUEST</option><option value="AUTHENTICATED_CUSTOMER">AUTHENTICATED_CUSTOMER</option>
          </select></label>
          <label className={label}>Question<textarea className={`${field} min-h-24`} maxLength={1000} value={testForm.question} onChange={(e) => setTestForm({ ...testForm, question: e.target.value })} required /></label>
          <button className={primary} disabled={testBusy || !testForm.question.trim()}><Bot size={15} />{testBusy ? 'Testing…' : 'Run chatbot test'}</button>
        </form>
        {testError && <p className="mt-4 rounded-lg border border-red-500/30 p-3 text-sm text-red-200" role="alert">{testError}</p>}
        {testResult && <div className="mt-4 space-y-2 rounded-xl border border-adm-line bg-black/20 p-4" aria-live="polite">
          <p className="text-[10px] uppercase tracking-wide text-adm-muted">{testResult.testMode === 'live_ai' ? 'Live AI Test' : 'Knowledge & Access Test'} · {testResult.simulatedAccessLevel}</p>
          <p className="whitespace-pre-wrap text-sm">{testResult.answer}</p>
          <dl className="grid gap-2 border-t border-adm-line pt-3 text-xs sm:grid-cols-2">
            <div><dt className="text-adm-muted">Response source</dt><dd>{testResult.responseSource}</dd></div>
            <div><dt className="text-adm-muted">Gemini invoked</dt><dd>{testResult.geminiInvoked ? 'Yes' : 'No'}</dd></div>
            <div><dt className="text-adm-muted">Provider succeeded</dt><dd>{testResult.providerSucceeded ? 'Yes' : 'No'}</dd></div>
            <div><dt className="text-adm-muted">Authorized knowledge entries used</dt><dd>{testResult.authorizedKnowledgeCount}</dd></div>
          </dl>
          {testResult.fallbackReason && <p className="text-xs text-adm-muted">Reason: {testResult.fallbackReason}</p>}
        </div>}
      </section>}
    </>
    {externalAiConfirm && <div className="fixed inset-0 z-[110] grid place-items-center bg-black/70 p-4">
      <section role="dialog" aria-modal="true" aria-labelledby="external-ai-confirm-title" className="w-full max-w-lg space-y-4 rounded-2xl border border-adm-line bg-adm-card p-5 shadow-2xl">
        <div><h2 id="external-ai-confirm-title" className="text-lg font-bold">Authorize published knowledge for Gemini</h2>
          <p className="mt-2 text-sm text-adm-muted">This authorizes only published version {externalAiConfirm.published_version}. A newly published version requires renewed authorization.</p></div>
        <label className="flex items-start gap-3 rounded-xl border border-adm-line bg-black/20 p-4 text-sm">
          <input type="checkbox" className="mt-1 accent-lime-400" checked={externalAiConfirmed}
            onChange={(event) => setExternalAiConfirmed(event.target.checked)} />
          <span>I confirm that this published knowledge contains only public, non-confidential information and is suitable for external AI processing.</span>
        </label>
        <p className="text-xs text-adm-muted">Customer questions and conversation history are not sent to Gemini. Only this approved knowledge and a fixed server-owned prompt are eligible for provider processing.</p>
        <div className="flex justify-end gap-2"><button type="button" className={button} disabled={model.saving} onClick={() => setExternalAiConfirm(null)}>Cancel</button>
          <button type="button" className={primary} disabled={model.saving || !externalAiConfirmed} onClick={authorizeExternalAi}>{model.saving ? 'Saving…' : 'Confirm authorization'}</button></div>
      </section>
    </div>}
    {editingCategory && <div className="fixed inset-0 z-[100] grid place-items-center bg-black/70 p-4"><section role="dialog" aria-modal="true" aria-labelledby="chatbot-category-title" className="w-full max-w-md rounded-2xl border border-adm-line bg-adm-card p-5"><h2 id="chatbot-category-title" className="font-semibold">Edit category</h2><label className={`${label} mt-4`}>Display name<input className={field} maxLength={120} value={categoryName} onChange={(e) => setCategoryName(e.target.value)} autoFocus /></label><div className="mt-5 flex justify-end gap-2"><button className={button} onClick={() => setEditingCategory(null)}>Cancel</button><button className={primary} disabled={model.saving || !categoryName.trim()} onClick={async () => { const done = await model.mutate(() => model.api.updateCategory(editingCategory.id, { expectedVersion: editingCategory.row_version, displayName: categoryName.trim(), isActive: editingCategory.is_active }), 'Category updated.'); if (done) setEditingCategory(null); }}>Save category</button></div></section></div>}
    {dialog && <KnowledgeDialog item={dialog.id ? dialog : null} categories={model.categories.filter((x) => x.is_active)} onClose={() => setDialog(null)} onSave={saveKnowledge} busy={model.saving} />}
  </div>;
}
