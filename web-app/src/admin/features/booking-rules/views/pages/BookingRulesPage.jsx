import {CalendarClock,Clock3,History,Timer,Brush,CalendarDays,SlidersHorizontal,LockKeyhole} from 'lucide-react';
import Dialog from '../../../../../shared/components/Dialog';
import StatusPill from '../../../../components/StatusPill';
import {summary,stampText,nextDay,localDay} from '../../models/bookingRules';
import useBookingRules from '../../viewmodels/useBookingRules';
import RuleFields from '../components/RuleFields';
import './bookingRules.css';

const sections=['General Booking Rules','Booking Durations','Operating Hours','Cleaning Management','Schedule Exceptions'];
const icons=[SlidersHorizontal,Timer,Clock3,Brush,CalendarDays];
const tabs={current:'Current Settings',scheduled:'Scheduled Changes',history:'Configuration History'};

function Review({vm,cancel=false}){
  const report=vm.preview;
  return <div className="review">
    <div className="row"><button className="primary" disabled={cancel?vm.loading||vm.stale:!vm.canReview}
      onClick={()=>vm.previewDraft(cancel)}>{cancel?'Preview cancellation':'Preview impact'}</button>
      <button disabled><LockKeyhole size={14}/>{cancel?'Cancel change':vm.target?'Replace change':'Publish'}</button></div>
    {report && <div aria-live="polite" className="line">
      <p>{report.conflictCount?report.conflictCount+' booking conflicts':'No booking conflicts found'}</p>
      {report.conflicts.map(c=><small key={c.date+c.code}>{c.date} · {c.count} · {c.code.replaceAll('_',' ').toLowerCase()}</small>)}
      {report.truncated && <small>Only the first conflict groups are shown.</small>}
      {report.unresolvedCommitments && <small>Some existing commitments require manual review.</small>}
      {report.earliestSafeDate && <small>Earliest safe date · {report.earliestSafeDate}</small>}
      <small>Advisory preview only. No changes applied.</small>
    </div>}
  </div>;
}

function Editor({vm}){
  return <div className="editor">
    <nav aria-label="Settings sections" className="sections">
      {sections.map((name,i)=>{const Icon=icons[i];return <button key={name} aria-pressed={vm.section===i}
        onClick={()=>vm.sectionTo(i)}><Icon size={17}/>{name}</button>;})}
    </nav>
    <div className="panel">
      <div className="row"><h2>{sections[vm.section]}</h2>{vm.dirty && <StatusPill tone="amber">Unsaved draft</StatusPill>}</div>
      <fieldset disabled={vm.loading||vm.stale}><RuleFields vm={vm}/></fieldset>
    </div>
    <aside className="panel">
      <h2>{vm.target?'Review replacement':'Review changes'}</h2>
      <small>{vm.target?'The full scheduled amendment will be reviewed.':'Draft changes stay here until discarded. Existing commitments are protected.'}</small>
      <label>Effective date<input type="date" value={vm.date} min={nextDay(vm.root.localDate)}
        disabled={vm.stale||vm.loading} onChange={e=>vm.setDate(e.target.value)}/></label>
      <small>{vm.date?'Applies at midnight in Colombo. Fixed exceptions keep their dates.':
        'Leave blank for immediate request policies. Schedule changes require a future date.'}</small>
      {vm.future?.total>0 && <small>{vm.future.total} scheduled changes may affect later dates. Preview checks dependencies.</small>}
      {vm.dirty ? <ul>{summary(vm.amendment,vm.draft).map((line,i)=><li key={i}>{line}</li>)}</ul>:<small>No changes yet.</small>}
      {Object.entries(vm.errors).map(([key,message])=><small className="issue" key={key} role="alert">{message}</small>)}
      <Review vm={vm}/>
      <button disabled={!vm.dirty||vm.loading} onClick={vm.discard}>Discard changes</button>
    </aside>
  </div>;
}

function Records({vm}){
  const scheduled=vm.tab==='scheduled';
  const {page,limit,total,items}=vm.list;
  return <section className="panel">
    <div className="row"><h2 className="row">{scheduled?<CalendarClock/>:<History/>}{tabs[vm.tab]}</h2><StatusPill tone="grey">{total} records</StatusPill></div>
    {scheduled && <small>Later changes may depend on earlier settings. Review the impact before replacing or cancelling a change.</small>}
    {!items.length && <p>No changes to show.</p>}
    {items.map(event=><article key={event.id} className="record line">
      <div><StatusPill tone={event.status==='SCHEDULED'?'lime':'grey'}>{event.status}</StatusPill>
        <p>Effective {localDay(event.activatesAt)}</p>
        <small>{event.type} · {stampText(event.recordedAt)} · {event.admin||'Administrator not recorded'}</small>
      </div>
      <div>{summary(event.changes).slice(0,3).map((line,i)=><small key={i}>{line}</small>)}</div>
      <button onClick={()=>vm.detailOf(event)} disabled={vm.loading||vm.stale}>View details</button>
    </article>)}
    <div className="row"><button disabled={page===1||vm.loading} onClick={()=>vm.navigate(vm.tab,page-1)}>Previous</button>
      Page {page} of {Math.max(1,Math.ceil(total/limit))}
      <button disabled={page*limit>=total||vm.loading} onClick={()=>vm.navigate(vm.tab,page+1)}>Next</button></div>
  </section>;
}

function Details({vm}){
  const item=vm.detail;
  return <Dialog labelledBy="change-title" dismissible={!vm.loading} onDismiss={vm.close}>
    <div className="gym-rules panel">
      <h2 id="change-title">Change details</h2>
      <small>{item.type} · {item.status} · {item.admin||'Administrator not recorded'}</small>
      <p>Effective {stampText(item.activatesAt)}</p><small>Recorded {stampText(item.recordedAt)} · Asia/Colombo</small>
      <ul>{summary(item.changes).map((line,i)=><li key={i}>{line}</li>)}</ul>
      {vm.error && <p role="alert" className="issue">{vm.error}</p>}
      {vm.tab==='scheduled' && item.status==='SCHEDULED' && <>
        <button disabled={vm.loading||vm.stale} onClick={()=>vm.replace(item)}>Edit local replacement</button>
        <Review vm={vm} cancel/>
      </>}
      <button data-dialog-focus disabled={vm.loading} onClick={vm.close}>Close</button>
    </div>
  </Dialog>;
}

export default function BookingRulesPage(){
  const vm=useBookingRules();
  return <div className="gym-rules">
    <header className="row"><div><h1>Gym Booking Settings</h1>
      <small>Asia/Colombo{vm.ready?' · '+vm.root.localDate:''}</small></div>
      <button disabled={vm.loading} onClick={vm.refresh}>Refresh</button></header>
    {vm.loading && <p role="status">Loading booking settings…</p>}
    {vm.error && <p className="panel issue" role="alert">{vm.error}</p>}
    {vm.ready && <>
      <div className="notice"><LockKeyhole size={18}/><span>{vm.root.publicationEnabled===false?
        'Publication is disabled by the server. You can draft and preview changes. Nothing will be applied.':
        'This portal is restricted to draft editing and impact previews.'}</span></div>
      <nav className="tabs" aria-label="Gym booking settings views">
        {Object.entries(tabs).map(([id,title])=><button key={id} aria-pressed={vm.tab===id} disabled={vm.loading}
          onClick={()=>vm.navigate(id)}>{title}</button>)}
      </nav>
      {vm.tab==='current'?<Editor vm={vm}/>:<Records vm={vm}/>}
      {vm.detail && <Details vm={vm}/>}
    </>}
    {vm.confirm && <Dialog labelledBy="discard-title" onDismiss={()=>vm.ask(null)}>
      <div className="gym-rules panel"><h2 id="discard-title">Discard unsaved changes?</h2>
        <small>The local draft will be lost. Existing settings will stay unchanged.</small>
        <div className="row"><button data-dialog-focus onClick={()=>vm.ask(null)}>Keep editing</button>
          <button className="primary" onClick={()=>{vm.ask(null);vm.confirm();}}>Discard draft</button></div>
      </div>
    </Dialog>}
  </div>;
}
