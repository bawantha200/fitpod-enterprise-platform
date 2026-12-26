import { useState } from 'react';
import { Brush, CalendarClock, CalendarDays, ChevronRight, Clock3, History, LockKeyhole, RefreshCw, SlidersHorizontal, Timer, X } from 'lucide-react';
import Dialog from '../../../../../shared/components/Dialog';
import StatusPill from '../../../../components/StatusPill';
import { labels, replacement, formattedSummary, stampText, nextDay, podSectionFields } from '../../models/bookingRules';
import useBookingRules from '../../viewmodels/useBookingRules';
import usePodBookingRules from '../../viewmodels/usePodBookingRules';
import RuleFields from '../components/RuleFields';
import PodBookingRulesPanel from '../components/PodBookingRulesPanel';
import './bookingRules.css';

const sections = {
  'general-rules': ['General Rules', SlidersHorizontal, 'Set reservation deadlines and how far ahead customers can book.'],
  'booking-durations': ['Booking Durations', Timer, 'Choose session lengths and the spacing between offered start times.'],
  'operating-hours': ['Operating Hours', Clock3, 'Set the weekly opening hours for the selected pod.'],
  'cleaning-management': ['Cleaning Management', Brush, 'Set the post-workout buffer and recurring cleaning windows for the selected pod.'],
  'schedule-exceptions': ['Schedule Exceptions', CalendarDays, 'Close the selected pod or adjust its hours on specific dates.'],
};
const publication = {
  'scheduled-changes': { tab: 'scheduled', title: 'Scheduled Changes', Icon: CalendarClock },
  'configuration-history': { tab: 'history', title: 'Configuration History', Icon: History },
};

function SettingsNavigation({ vm }) {
  return <nav aria-label="Settings sections" className="settings-nav">
    <div role="group" aria-label="Configuration">
      <h3>Configuration</h3>
      {Object.entries(sections).map(([id, [name, Icon]]) => <button key={id} aria-pressed={vm.tab === 'current' && vm.section === id}
        disabled={vm.loading} onClick={() => { vm.sectionTo(id); vm.navigate('current'); }}>
        <Icon aria-hidden="true" size={16} />{name}</button>)}
    </div>
    <div role="group" aria-label="Publication">
      <h3>Publication</h3>
      {Object.entries(publication).map(([id, { tab, title, Icon }]) => <button key={id} aria-pressed={vm.tab === tab} disabled={vm.loading}
        onClick={() => vm.navigate(tab)}><Icon aria-hidden="true" size={16} />{title}</button>)}
    </div>
  </nav>;
}

function DialogHeading({ id, title, close, disabled }) {
  return <header className="panel-heading">
    <h2 id={id}>{title}</h2>
    <button data-dialog-focus type="button" className="icon-action" aria-label="Close" onClick={close} disabled={disabled}><X aria-hidden="true" size={17} /></button>
  </header>;
}

function Impact({ report }) {
  return <section className="rule-panel impact" aria-live="polite">
    <h3>Booking impact</h3>
    {!report ? <small>Run an impact preview to check existing reservations and dependent changes.</small> : <>
      <p className={report.conflictCount ? 'issue' : ''}>{report.conflictCount
        ? report.conflictCount + (report.conflictCount === 1 ? ' booking conflict' : ' booking conflicts') : 'No booking conflicts found'}</p>
      {report.conflicts.map(conflict => <small key={conflict.date + conflict.code}>
        {conflict.date} · {conflict.count} · {conflict.code.replaceAll('_', ' ').toLowerCase()}
      </small>)}
      {report.truncated && <small>Only the first conflict groups are shown.</small>}
      {report.unresolvedCommitments && <small>Some existing commitments require manual review.</small>}
      {report.earliestSafeDate && <small>Earliest safe date · {report.earliestSafeDate}</small>}
      <small>Advisory preview only.</small>
    </>}
  </section>;
}

function PublicationActions({ vm, cancel = false, onPublished }) {
  return <div className="dialog-actions">
    <button disabled={cancel ? vm.loading || vm.stale : !vm.canReview}
      onClick={() => vm.previewDraft(cancel)}>{cancel ? 'Preview cancellation' : vm.root.scopedPublication ? 'Validate Changes' : 'Preview impact'}</button>
    <button className="primary" type="button" disabled={!vm.canPublish(cancel)} onClick={() => {
      const publish = async () => { if (await vm.publish(cancel)) onPublished?.(); };
      if (cancel) vm.guard(publish);
      else void publish();
    }}>
      {!vm.root.publicationEnabled && <LockKeyhole aria-hidden="true" size={14} />}
      {cancel ? 'Cancel change' : vm.target ? 'Replace change' : vm.root.scopedPublication ? (vm.date ? 'Schedule change' : 'Apply now') : 'Publish'}
    </button>
  </div>;
}

function comparison(amendment, base, draft) {
  return Object.entries(amendment).flatMap(([key, value]) => {
    if (value === null || typeof value !== 'object') return [{
      key, label: labels[key], before: formattedSummary({ [key]: base[key] })[0], after: formattedSummary({ [key]: value })[0],
    }];
    return Object.entries(value).map(([id, item]) => {
      const previous = base[key][id];
      return {
        key: key + id, label: labels[key],
        before: previous === undefined ? 'Not configured' : formattedSummary({ [key]: { [id]: previous } }, base)[0],
        after: item === null ? 'Remove' : formattedSummary({ [key]: { [id]: draft[key][id] ?? item } }, draft)[0],
      };
    });
  });
}

function ReviewDialog({ vm, close }) {
  const before = vm.comparisonBase ?? vm.base;
  const rows = comparison(vm.amendment, before, replacement(before, vm.amendment));
  return <Dialog labelledBy="review-title" onDismiss={close} dismissible={!vm.loading} className="rules-dialog rules-dialog-wide portal-scrollbar">
    <div className="gym-rules dialog-content">
      <DialogHeading id="review-title" title={vm.target ? 'Review replacement' : 'Review changes'} close={close} disabled={vm.loading} />
      {vm.target && <small>Review the full scheduled amendment against the effective configuration loaded for this replacement.</small>}
      <div className="rule-panel settings-rows">
        <label className="setting-row"><span><strong>Effective date</strong>
          <small>{vm.date ? 'Applies at midnight in Asia/Colombo. Fixed exceptions keep their dates.'
            : vm.root.scopedPublication ? 'Leave blank to apply these changes now.'
              : 'Leave blank for immediate request policies. Workout schedule changes require a future date.'}</small></span>
          <input type="date" value={vm.date} min={nextDay(vm.root.localDate)} disabled={vm.stale || vm.loading}
            onChange={e => vm.setDate(e.target.value)} /></label>
      </div>
      {vm.date && !vm.comparisonBase && <small>Previous values use the draft’s starting configuration until preview loads the effective date.</small>}
      {rows.length > 0 && <table className="review-comparison">
        <thead><tr><th scope="col">Setting</th><th scope="col">Previous</th><th scope="col">Proposed</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row.key}><th scope="row">{row.label}</th><td>{row.before}</td><td>{row.after}</td></tr>)}</tbody>
      </table>}
      {vm.future?.total > 0 && <small>{vm.future.total} scheduled changes may affect later dates. Preview checks dependencies.</small>}
      {[...new Set(Object.values(vm.errors))].map(message => <p className="issue" key={message} role="alert">{message}</p>)}
      {vm.error && <p className="issue" role="alert">{vm.error}</p>}
      <Impact report={vm.preview} />
      {!vm.root.publicationEnabled && <small className="issue">Publication is disabled by the server. Impact previews are available.</small>}
      <PublicationActions vm={vm} onPublished={close} />
    </div>
  </Dialog>;
}

function EventStatus({ item }) {
  const label = item.status.charAt(0) + item.status.slice(1).toLowerCase();
  return <StatusPill tone={item.status === 'SCHEDULED' ? 'lime' : item.status === 'APPLIED' ? 'green' : 'grey'}>{label}</StatusPill>;
}

function Records({ vm, pods }) {
  const scheduled = vm.tab === 'scheduled';
  const { page, limit, total, items } = vm.list;
  return <section className="rule-panel">
    <div className="panel-heading"><div><h3>{scheduled ? 'Upcoming revisions' : 'Revision log'}</h3>
      <small>{scheduled ? 'Review the impact before replacing or cancelling a scheduled change.' : 'Publication and activation times are shown in Asia/Colombo.'}</small></div>
      <label>Scope<select value={vm.scope} onChange={event => vm.navigate(vm.tab, 1, event.target.value)} disabled={vm.loading}>
        <option value="all">All</option><option value="global">Global</option>
        {pods.map(pod => <option key={pod.id} value={pod.id}>{pod.name}</option>)}
      </select></label>
      <StatusPill tone="grey">{total} {total === 1 ? 'record' : 'records'}</StatusPill></div>
    {!items.length && <p className="empty">{scheduled ? 'No scheduled changes.' : 'No configuration history.'}</p>}
    {items.map(item => <article key={item.id} className="record rule-line">
        <div><div className="row"><strong>Revision {item.eventRevision}</strong><EventStatus item={item} /><StatusPill tone="grey">{item.podId ? pods.find(pod => pod.id === item.podId)?.name ?? 'Pod' : 'Global'}</StatusPill></div>
        <p>Effective {stampText(item.activatesAt)}</p>
        <small>Recorded {stampText(item.recordedAt)} · {item.admin || 'Administrator not recorded'}</small>
        {item.reason && <small>{item.reason}</small>}
      </div>
      <div className="change-list">{formattedSummary(item.changes).map((line, index) => <small key={index}>{line}</small>)}</div>
      <button onClick={() => vm.detailOf(item)} disabled={vm.loading || vm.stale}>View details <ChevronRight aria-hidden="true" size={15} /></button>
    </article>)}
    {total > limit && <nav aria-label="Revision pages" className="pagination rule-line">
      <button disabled={page === 1 || vm.loading} onClick={() => vm.navigate(vm.tab, page - 1)}>Previous</button>
      <small>Page {page} of {Math.ceil(total / limit)}</small>
      <button disabled={page * limit >= total || vm.loading} onClick={() => vm.navigate(vm.tab, page + 1)}>Next</button>
    </nav>}
  </section>;
}

function Details({ vm }) {
  const item = vm.detail;
  return <Dialog labelledBy="change-title" dismissible={!vm.loading} onDismiss={vm.close} className="rules-dialog rules-dialog-wide portal-scrollbar">
    <div className="gym-rules dialog-content">
      <DialogHeading id="change-title" title="Change details" close={vm.close} disabled={vm.loading} />
      <div className="row"><strong>Revision {item.eventRevision}</strong><EventStatus item={item} /></div>
      <dl className="event-metadata">
        <div><dt>Effective</dt><dd>{stampText(item.activatesAt)}</dd></div>
        <div><dt>Recorded</dt><dd>{stampText(item.recordedAt)}</dd></div>
        <div><dt>Actor</dt><dd>{item.admin || 'Not recorded'}</dd></div>
        <div><dt>Revision ID</dt><dd>{item.id}</dd></div>
        {item.reason && <div><dt>Reason</dt><dd>{item.reason}</dd></div>}
      </dl>
      <section className="rule-panel change-list"><h3>Changed settings</h3>
        {formattedSummary(item.changes).map((line, index) => <small key={index}>{line}</small>)}
        {!Object.keys(item.changes).length && <small>{item.type === 'CANCEL' ? 'This revision cancelled a scheduled change.' : 'No setting changes recorded.'}</small>}
      </section>
      {vm.error && <p role="alert" className="issue">{vm.error}</p>}
      {vm.tab === 'scheduled' && item.status === 'SCHEDULED' && <>
        {!item.podId && <button disabled={vm.loading || vm.stale} onClick={() => vm.replace(item)}>Replace scheduled change</button>}
        <Impact report={vm.preview} />
        <PublicationActions vm={vm} cancel />
      </>}
    </div>
  </Dialog>;
}

function PublicationFooter({ vm, scopeLabel, review }) {
  const invalid = Object.keys(vm.errors).length > 0;
  return <footer className="settings-action-bar">
    <div role="status"><strong>{vm.dirty ? 'Unsaved changes' : 'All changes saved'}</strong>
      {vm.dirty && <small>{scopeLabel}</small>}
      {vm.stale ? <small className="issue">Refresh required to review the latest revision.</small>
        : vm.loading ? <small>Checking configuration…</small>
          : vm.dirty && invalid ? <small>Resolve validation issues before publication.</small> : null}</div>
    <div className="row"><button disabled={!vm.dirty || vm.loading} onClick={vm.discard}>Discard Changes</button>
      <button className="primary" disabled={!vm.dirty || vm.loading || vm.stale} onClick={review}>Review Changes</button></div>
  </footer>;
}

export default function BookingRulesPage() {
  const vm = useBookingRules();
  const pod = usePodBookingRules(vm.section, vm.ready ? Boolean(vm.root.scopedPublication) : null, vm.podPublished);
  const [reviewOpen, setReviewOpen] = useState(false);
  const current = vm.tab === 'current';
  const podOperational = current && Object.hasOwn(podSectionFields, vm.section);
  const [title, , description] = current ? sections[vm.section] : [Object.values(publication).find(item => item.tab === vm.tab).title];
  function selectPod(podId) {
    const select = () => pod.setPodId(podId);
    if (pod.hasDraft) vm.ask(() => select);
    else select();
  }
  const selectedPod = pod.pods.find(item => item.id === pod.podId);
  const footerVm = podOperational ? pod : vm;
  const footerScope = podOperational ? `Pod · ${selectedPod?.name ?? 'Selected pod'}` : 'Global booking rules';
  return <div className="gym-rules booking-settings-workspace">
    <header className="settings-header">
      <div>
        <div className="breadcrumb"><span>Gym Management</span><ChevronRight aria-hidden="true" size={13} /><span>Booking Settings</span></div>
        <h1>Booking Settings</h1>
        <p>Manage booking policies, operating hours, cleaning schedules and exceptions.</p>
      </div>
      <div className="row">
        <StatusPill tone={vm.stale ? 'amber' : vm.ready && vm.root.publicationEnabled ? 'lime' : 'grey'}>
          {vm.stale ? 'Revision changed' : vm.ready ? (vm.root.publicationEnabled ? 'Publication enabled' : 'Publication locked') : vm.loading ? 'Loading' : 'Unavailable'}
        </StatusPill>
        <button disabled={podOperational ? pod.loading || pod.saving : vm.loading}
          onClick={podOperational && vm.ready ? () => pod.hasDraft ? vm.ask(() => pod.retry) : pod.retry() : vm.refresh}>
          <RefreshCw aria-hidden="true" size={15} />Refresh
        </button>
      </div>
    </header>
    {vm.loading && !vm.ready && <p role="status" className="rule-panel">Loading booking settings…</p>}
    {vm.error && !reviewOpen && <p className="rule-panel issue" role="alert">{vm.error}</p>}
    {vm.ready && <>
      <div className="settings-layout">
        <SettingsNavigation vm={vm} />
        <section aria-labelledby="settings-section-title" className="settings-content">
          <header className="section-heading"><h2 id="settings-section-title">{title}</h2>{description && <p>{description}</p>}</header>
          {current ? (podOperational
            ? <PodBookingRulesPanel vm={pod} section={vm.section} selectPod={selectPod} confirmDiscard={action => vm.ask(() => action)} />
            : <fieldset className="settings-fields" disabled={vm.loading || vm.stale}><RuleFields vm={vm} section={vm.section} /></fieldset>)
            : <Records vm={vm} pods={pod.pods} />}
        </section>
      </div>
      {current && (!podOperational || pod.ready) && <PublicationFooter vm={footerVm} scopeLabel={footerScope} review={() => setReviewOpen(true)} />}
      {!podOperational && reviewOpen && <ReviewDialog vm={vm} close={() => setReviewOpen(false)} />}
      {podOperational && pod.ready && reviewOpen && <ReviewDialog vm={pod.review} close={() => setReviewOpen(false)} />}
      {vm.detail && !vm.confirm && !reviewOpen && <Details vm={vm} />}
    </>}
    {vm.confirm && <Dialog labelledBy="discard-title" onDismiss={() => vm.ask(null)} className="rules-dialog portal-scrollbar">
      <div className="gym-rules dialog-content">
        <h2 id="discard-title">Discard unsaved changes?</h2>
        <small>This removes your local draft.</small>
        <div className="dialog-actions"><button data-dialog-focus onClick={() => vm.ask(null)}>Keep editing</button>
          <button className="primary" onClick={() => { vm.ask(null); vm.confirm(); }}>Discard draft</button></div>
      </div>
    </Dialog>}
  </div>;
}
