import { useState } from 'react';
import { Brush, CalendarClock, CalendarDays, ChevronRight, Clock3, History, LockKeyhole, RefreshCw, SlidersHorizontal, Timer, X } from 'lucide-react';
import Dialog from '../../../../../shared/components/Dialog';
import StatusPill from '../../../../components/StatusPill';
import { labels, replacement, summary, stampText, nextDay } from '../../models/bookingRules';
import useBookingRules from '../../viewmodels/useBookingRules';
import RuleFields from '../components/RuleFields';
import './bookingRules.css';

const sections = [
  ['General Rules', SlidersHorizontal, 'Set reservation deadlines and how far ahead customers can book.'],
  ['Booking Durations', Timer, 'Choose session lengths and the spacing between offered start times.'],
  ['Operating Hours', Clock3, 'Set the weekly operating periods for the gym.'],
  ['Cleaning Management', Brush, 'Set the post-workout buffer and recurring cleaning windows.'],
  ['Schedule Exceptions', CalendarDays, 'Adjust opening hours or close the gym on specific dates.'],
];
const publication = [['scheduled', 'Scheduled Changes', CalendarClock], ['history', 'Configuration History', History]];

function SettingsNavigation({ vm }) {
  return <nav aria-label="Settings sections" className="settings-nav">
    <div role="group" aria-label="Configuration">
      <h3>Configuration</h3>
      {sections.map(([name, Icon], index) => <button key={name} aria-pressed={vm.tab === 'current' && vm.section === index}
        disabled={vm.loading} onClick={() => { vm.sectionTo(index); vm.navigate('current'); }}>
        <Icon aria-hidden="true" size={16} />{name}</button>)}
    </div>
    <div role="group" aria-label="Publication">
      <h3>Publication</h3>
      {publication.map(([tab, name, Icon]) => <button key={tab} aria-pressed={vm.tab === tab} disabled={vm.loading}
        onClick={() => vm.navigate(tab)}><Icon aria-hidden="true" size={16} />{name}</button>)}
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
      onClick={() => vm.previewDraft(cancel)}>{cancel ? 'Preview cancellation' : 'Preview impact'}</button>
    <button className="primary" type="button" disabled={!vm.canPublish(cancel)} onClick={() => {
      const publish = async () => { if (await vm.publish(cancel)) onPublished?.(); };
      if (cancel) vm.guard(publish);
      else void publish();
    }}>
      {!vm.root.publicationEnabled && <LockKeyhole aria-hidden="true" size={14} />}
      {cancel ? 'Cancel change' : vm.target ? 'Replace change' : 'Publish'}
    </button>
  </div>;
}

function comparison(amendment, base, draft) {
  return Object.entries(amendment).flatMap(([key, value]) => {
    if (value === null || typeof value !== 'object') return [{
      key, label: labels[key], before: summary({ [key]: base[key] })[0], after: summary({ [key]: value })[0],
    }];
    return Object.entries(value).map(([id, item]) => {
      const previous = base[key][id];
      return {
        key: key + id, label: labels[key],
        before: previous === undefined ? 'Not configured' : summary({ [key]: { [id]: previous } }, base)[0],
        after: item === null ? 'Remove' : summary({ [key]: { [id]: draft[key][id] ?? item } }, draft)[0],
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

function Records({ vm }) {
  const scheduled = vm.tab === 'scheduled';
  const { page, limit, total, items } = vm.list;
  return <section className="rule-panel">
    <div className="panel-heading"><div><h3>{scheduled ? 'Upcoming revisions' : 'Revision log'}</h3>
      <small>{scheduled ? 'Review the impact before replacing or cancelling a scheduled change.' : 'Publication and activation times are shown in Asia/Colombo.'}</small></div>
      <StatusPill tone="grey">{total} {total === 1 ? 'record' : 'records'}</StatusPill></div>
    {!items.length && <p className="empty">{scheduled ? 'No scheduled changes.' : 'No configuration history.'}</p>}
    {items.map(item => <article key={item.id} className="record rule-line">
      <div><div className="row"><strong>Revision {item.eventRevision}</strong><EventStatus item={item} /></div>
        <p>Effective {stampText(item.activatesAt)}</p>
        <small>Recorded {stampText(item.recordedAt)} · {item.admin || 'Administrator not recorded'}</small>
        {item.reason && <small>{item.reason}</small>}
      </div>
      <div className="change-list">{summary(item.changes).map((line, index) => <small key={index}>{line}</small>)}</div>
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
        {summary(item.changes).map((line, index) => <small key={index}>{line}</small>)}
        {!Object.keys(item.changes).length && <small>{item.type === 'CANCEL' ? 'This revision cancelled a scheduled change.' : 'No setting changes recorded.'}</small>}
      </section>
      {vm.error && <p role="alert" className="issue">{vm.error}</p>}
      {vm.tab === 'scheduled' && item.status === 'SCHEDULED' && <>
        <button disabled={vm.loading || vm.stale} onClick={() => vm.replace(item)}>Replace scheduled change</button>
        <Impact report={vm.preview} />
        <PublicationActions vm={vm} cancel />
      </>}
    </div>
  </Dialog>;
}

function ActionBar({ vm, review }) {
  const invalid = Object.keys(vm.errors).length > 0;
  return <footer className="settings-action-bar">
    <div role="status"><strong>{vm.dirty ? 'Unsaved changes' : 'All changes saved'}</strong>
      {vm.stale ? <small className="issue">Refresh required to review the latest revision.</small>
        : vm.loading ? <small>Checking configuration…</small>
          : vm.dirty && invalid ? <small>Resolve validation issues before publication.</small> : null}</div>
    <div className="row"><button disabled={!vm.dirty || vm.loading} onClick={vm.discard}>Discard Changes</button>
      <button className="primary" disabled={!vm.dirty || vm.loading || vm.stale} onClick={review}>Review Changes</button></div>
  </footer>;
}

export default function BookingRulesPage() {
  const vm = useBookingRules();
  const [reviewOpen, setReviewOpen] = useState(false);
  const current = vm.tab === 'current';
  const [title, , description] = current ? sections[vm.section] : publication.find(([tab]) => tab === vm.tab).slice(1);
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
        <button disabled={vm.loading} onClick={vm.refresh}><RefreshCw aria-hidden="true" size={15} />Refresh</button>
      </div>
    </header>
    {vm.loading && !vm.ready && <p role="status" className="rule-panel">Loading booking settings…</p>}
    {vm.error && !reviewOpen && <p className="rule-panel issue" role="alert">{vm.error}</p>}
    {vm.ready && <>
      <div className="settings-layout">
        <SettingsNavigation vm={vm} />
        <section aria-labelledby="settings-section-title" className="settings-content">
          <header className="section-heading"><h2 id="settings-section-title">{title}</h2>{description && <p>{description}</p>}</header>
          {current ? <fieldset className="settings-fields" disabled={vm.loading || vm.stale}><RuleFields vm={vm} /></fieldset>
            : <Records vm={vm} />}
        </section>
      </div>
      <ActionBar vm={vm} review={() => setReviewOpen(true)} />
      {reviewOpen && <ReviewDialog vm={vm} close={() => setReviewOpen(false)} />}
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
