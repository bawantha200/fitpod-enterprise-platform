import { Link, useSearchParams } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { money, label } from '../../bookings/models/booking';
import { inbox, groupPath, remaining, timer } from '../models/group';
import { useInbox } from '../viewmodels/useGroups';
import { GroupPage, Session, Avatar, Loading } from './GroupUI';

export default function Invitations() {
  const [params]=useSearchParams();
  const sent=params.get('tab')==='sent';
  const query=useInbox(sent);
  return <GroupPage title="Group Invitations" back="/customer/home" refresh={query.refresh}>
    <div className="gb-tabs">
      <Link aria-current={!sent?'page':undefined} to={inbox}>Incoming</Link>
      <Link aria-current={sent?'page':undefined} to={inbox+'?tab=sent'}>Outgoing</Link>
    </div>
    {!query.data ? <Loading query={query}/> : !query.data.length ?
      <section className="gb-empty gb-card">No {sent?'outgoing':'incoming'} invitations.
        <Link to="/customer/booking/new?type=group">Plan a group session</Link></section> :
      <div className="gb-cards">{query.data.map(row=>{
        const id=sent?row.id:row.invitation_id;
        const status=sent?row.status:row.booking_status;
        const open=status==='PENDING' && remaining(row,query.elapsed)>0;
        const title=sent?'You · Organizer':row.organizer_name;
        const state=sent || ['CANCELLED','EXPIRED'].includes(status)?status:row.invitation_status;
        return <Link key={id} className="gb-card" to={sent?groupPath(id):inbox+'/'+id}>
          <div className="gb-person"><Avatar name={title}/><strong>{title}</strong>
            <b>{status==='PENDING' && !open?'Deadline passed':label(state)}</b><ChevronRight size={16}/></div>
          <Session row={row}/>
          <p>{row.group_round===2?'Booking review':'Group invitation'} · {sent && row.group_progress
            ? row.group_progress.pending+' pending' : row.participant_count ? row.participant_count+' participants' : label(status)}</p>
          <strong>Your share {money(sent?row.viewer_share:row.split_amount)}</strong>
          {open && <div className="gb-timer">{row.actionable?'Respond in':'Time left'} {timer(row,query.elapsed)}</div>}
        </Link>;
      })}</div>}
  </GroupPage>;
}
