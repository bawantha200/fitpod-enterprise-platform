import { useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { Check, Plus, Search } from 'lucide-react';
import BookingDialog from '../../bookings/views/BookingDialog';
import { formatHistoryDate, formatHistoryTime } from '../../bookings/models/bookingHistory';
import { money } from '../../bookings/models/booking';
import { useFriends } from '../viewmodels/useGroups';
import { Avatar, Loading, Session } from './GroupUI';

export function Reconcile({request}) {
  const body=request.pending;
  return <div className="gb gb-card gb-reconcile">
    <h1>Check your previous group request</h1>
    <p role="alert">{request.error || 'The result is uncertain. Check outgoing bookings first.'}</p>
    <strong>{formatHistoryDate(body.startTime)} · {formatHistoryTime(body.startTime)}</strong>
    <p>{body.inviteeCustomerProfileIds.length} invitations · Authorized share {money(body.amountCents/100)}</p>
    <Link to="/customer/invitations?tab=sent">Check outgoing bookings</Link>
    <p>Submitting the same request retrieves a committed booking or creates it if the first attempt did not reach the server. This authorizes the same share.</p>
    <button className="gb-primary" disabled={request.busy} onClick={()=>request.submit(body)}>Resubmit identical request</button>
  </div>;
}

export default function GroupSetup({vm,request,close}) {
  const {name}=useOutletContext();
  const slot=vm.review;
  const capacity=Number(vm.pod.capacity);
  const f=useFriends(slot,capacity);
  const [review,setReview]=useState(false);
  const q=f.quote.data;
  const full=f.selected.length+1>=capacity;
  const valid=vm.ready && slot===vm.slot && f.body;
  const session={pod_name:vm.pod.name,pod_location:vm.pod.location,start_time:slot.startTime,end_time:slot.endTime};
  const roster=[name+' (Organizer)',...f.selected.map(friend=>friend.name)].join(', ');
  return <BookingDialog title="Group Booking" close={close} busy={request.busy}>
    <div className="gb gb-setup">
      <h2>{review?'Review group booking':'Invite Friends'}</h2>
      <div className="gb-grid">
        <div>
          <Session row={session}/>
          <div className="gb-person"><Avatar name={name}/><div><strong>{name}</strong><p>Organizer · You</p></div></div>
          <h3>Participants · {f.selected.length+1} / {capacity || '—'}</h3>
          {review ? <p>{roster}</p> : <>
            <div className="gb-tags">{f.selected.map(friend=><button key={friend.id} onClick={()=>f.toggle(friend)}>{friend.name} ×</button>)}</div>
            <label className="gb-search"><Search size={16}/><input type="search" placeholder="Search accepted friends"
              aria-label="Search accepted friends" value={f.search} onChange={e=>f.setSearch(e.target.value)}/></label>
            {f.friends.data ? !f.friends.data.enabled ? <p>Group reservations are disabled on this server.</p> :
              !(capacity>=2) ? <p>This pod cannot accommodate a group.</p> :
              !f.friends.data.friends.length ? <p>No accepted friends. Manage friends in the FitPod app.</p> :
              <div className="gb-friends">{!f.visible.length && <p>No matching friends.</p>}
                {f.visible.map(friend=><button key={friend.id} className="gb-person" aria-pressed={friend.selected}
                  disabled={!friend.selected && (!friend.available || full)} onClick={()=>f.toggle(friend)}>
                  <Avatar name={friend.name}/><span>{friend.name}<small>{f.quote.loading?'Checking…':
                    full && !friend.selected?'Group full':friend.available?'Eligible':'Unavailable'}</small></span>
                  {friend.selected?<Check/>:<Plus/>}
                </button>)}</div> : <Loading query={f.friends}/>}
          </>}
        </div>
        <div className="gb-card">
          <h3>Automatic Wallet Payment</h3>
          <p>Session total</p><strong>{money(q ? q.totalCents/100 : slot.price)}</strong>
          <p>Your share</p><b>{q && f.selected.length ? money(q.organizerShareCents/100) : 'Select friends'}</b>
          <p>Sending invitations authorizes your exact share. The server charges wallets only after everyone accepts. A revised share needs fresh consent.</p>
          <p>The five-minute reservation and invitations share one deadline. A revised request does not extend it. Individual shares appear after creation.</p>
          {q?.organizerAvailable===false && <p role="alert">Your wallet does not cover this share.</p>}
          {f.quote.error && <button onClick={f.quote.refresh}>Eligibility unavailable · Retry</button>}
          {request.error && <p role="alert">{request.error}</p>}
          {slot!==vm.slot && <p role="alert">This time is no longer available.</p>}
          <button className="gb-primary" disabled={!valid || request.busy} onClick={()=>review ? request.submit(f.body) : setReview(true)}>
            {request.busy?'Sending…':review?'Confirm & Send Invitations':'Review group booking'}</button>
          <button disabled={request.busy} onClick={()=>review ? setReview(false) : close()}>{review?'Edit participants':'Back to session'}</button>
        </div>
      </div>
    </div>
  </BookingDialog>;
}
