import { Link, useParams } from 'react-router-dom';
import BookingDialog from '../../bookings/views/BookingDialog';
import { money, label, paymentLabel } from '../../bookings/models/booking';
import { inbox, members, self, terms, timer, permissions, phase, settled } from '../models/group';
import { useDashboard } from '../viewmodels/useGroups';
import { Avatar, GroupPage, Loading, Session } from './GroupUI';

function Participants({vm,access}) {
  const g=vm.data;
  const active=members(g);
  const accepted=active.filter(p=>p.status!=='PENDING').length;
  return <section className="gb-card">
    <h2>Participants · {active.length}</h2>
    <p>{accepted} accepted · {active.length-accepted} awaiting response</p>
    <p>Payment progress: {active.filter(p=>p.status==='PAID').length} of {active.length} paid</p>
    {g.group_paid != null && <p>Total paid: {money(g.group_paid)}</p>}
    {g.group_remaining != null && <p>Remaining: {money(g.group_remaining)}</p>}
    <progress max={active.length || 1} value={accepted} aria-label="Invitation progress"/>
    {g.participants.map(p=>{
      const organizer=p.customer_id===g.customer_id;
      const removed=terms(g,p)?.removed_reason==='ORGANIZER_CANCELLED';
      const pending=p.status==='PENDING';
      return <div key={p.invitation_id} className="gb-person">
        <Avatar name={p.name}/>
        <div><strong>{p.name}{organizer?' · Organizer':''}</strong>
          <small data-state={p.status}>{removed?'Removed by organizer':pending && access.round===2?'Awaiting revised consent':label(p.status)}</small>
          {pending && !organizer && access.remove &&
            <button className="gb-danger" disabled={vm.disabled} onClick={()=>vm.open(p.invitation_id)}>Cancel invite</button>}
        </div>
        <span>{money(p.split_amount)}</span>
      </div>;
    })}
  </section>;
}

function Controls({vm,access}) {
  const g=vm.data;
  const revised=access.round===2;
  return <section className="gb-card">
    <h2>{revised?'Booking Review':'Your share'}</h2>
    {revised && <>
      <p>{g.workflow.participants?.some(t=>t.removed_reason==='REJECTED')?'An invitation was declined.':'The participant list changed.'} The remaining participants must each approve the updated share.</p>
      <p>Previous share · {money(terms(g,self(g))?.original_share)}</p>
    </>}
    {revised && <p>Updated participants · {members(g).length}</p>}
    <b>{revised?'Updated share · ':''}{money(g.viewer.splitAmount)}</b>
    <p>Booking total · {money(g.total_amount)}</p>
    {g.viewer.invitationStatus && <p>Your response · {label(g.viewer.invitationStatus)}</p>}
    {access.respond && <>
      <p>{g.workflow?.protocol_version===2?'Accepting authorizes this exact share for automatic wallet payment once everyone agrees.':'Responding does not authorize an automatic charge.'}</p>
      {!access.accept && <p role="alert">{g.viewer.walletEligible===false?'Your wallet does not cover this share.':'Eligibility could not be verified.'}</p>}
      <button className="gb-primary" disabled={!access.accept || vm.disabled} onClick={()=>vm.open('ACCEPTED')}>
        {revised?'Accept updated share':'Accept invitation'}</button>
      <button className="gb-danger" disabled={vm.disabled} onClick={()=>vm.open('DECLINED')}>{revised?'Decline booking':'Decline invitation'}</button>
    </>}
    {access.cancel && <button className="gb-danger" disabled={vm.disabled} onClick={()=>vm.open('cancel')}>Cancel group booking</button>}
    {settled(g) && <Link className="gb-primary" to={'/customer/bookings/'+g.id+'/success'}>View confirmation</Link>}
    {(g.viewer.isOrganizer || self(g).status==='PAID') && <Link to={'/customer/bookings/'+g.id}>View Booking</Link>}
    <Link to={inbox}>Group invitations</Link>
    {vm.notice && <p role="alert">{vm.notice}</p>}
  </section>;
}

function Consent({vm,access}) {
  const g=vm.data;
  const action=vm.dialog.action;
  const accept=action==='ACCEPTED';
  const person=g.participants.find(p=>p.invitation_id===action);
  const cancel=action==='cancel' || (action==='DECLINED' && (access.round===2 || !g.workflow));
  return <BookingDialog title="Confirm action" close={vm.close} busy={vm.busy}>
    <div className="gb gb-consent">
      <h2>{accept?'Accept this share?':person?'Remove '+person.name+'?':action==='cancel'?'Cancel group booking?':'Decline request?'}</h2>
      {!vm.current ? <p role="alert">The request changed or expired. Check the latest details.</p> :
        <><Session row={g}/><p>{accept ? (g.workflow?.protocol_version===2?'Authorize automatic wallet payment of '+money(g.viewer.splitAmount)+' when everyone accepts.':'Accept this invitation without authorizing payment.')
          :cancel?'This cancels the unpaid reservation for everyone.':'This may change the remaining shares or cancel the reservation.'}</p>
        <button className={accept?'gb-primary':'gb-danger'} disabled={vm.disabled} onClick={vm.confirm}>
          {vm.busy?'Saving…':accept?'Confirm acceptance':'Confirm action'}</button></>}
      <button disabled={vm.busy} onClick={vm.close}>Back</button>
    </div>
  </BookingDialog>;
}

export default function Dashboard() {
  const {invitationId,bookingId}=useParams();
  const vm=useDashboard((invitationId || bookingId).toLowerCase(),!!invitationId);
  const g=vm.data;
  const access=g && permissions(g,vm.elapsed);
  return <GroupPage title={access?.round===2?'Booking Review':invitationId?'Group Invitation':'Group Booking'}
    back={invitationId?inbox:inbox+'?tab=sent'} refresh={vm.refresh}>
    {!g ? <Loading query={vm}/> : <div className="gb-grid">
      <div>
        <section className="gb-card">
          <div className="gb-person"><Avatar name={g.organizer_name}/><div><small>Organizer</small><strong>{g.organizer_name}</strong></div></div>
          <Session row={g}/>
          <b role="status">{phase(g,vm.elapsed)}</b>
          {g.workflow && ['PENDING','CONFIRMED'].includes(g.status) && <ol className="gb-steps" aria-label="Group progress">
            <li>Invitations</li>
            {access.round===2 && <li>Revised consent</li>}
            <li className={settled(g) || g.groupState==='PROCESSING' ? '' : 'gb-next'}>Settlement</li>
            <li className={settled(g) ? '' : 'gb-next'}>Confirmation</li>
          </ol>}
          <p>Booking · {label(g.status)} / Payment · {paymentLabel(g.payment_status)}</p>
          <p>Reference · {g.id}</p>
          {g.status==='PENDING' && <strong className="gb-timer">Shared hold · {timer(g,vm.elapsed)}</strong>}
          {g.workflow?.cancellation_reason && <p role="alert">{g.workflow.cancellation_reason}</p>}
        </section>
        <Participants vm={vm} access={access}/>
      </div>
      <Controls vm={vm} access={access}/>
      {vm.dialog && <Consent vm={vm} access={access}/>}
    </div>}
  </GroupPage>;
}
