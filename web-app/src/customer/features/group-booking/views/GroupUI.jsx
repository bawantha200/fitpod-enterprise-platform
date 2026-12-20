import { Link, useOutletContext } from 'react-router-dom';
import { ArrowLeft, RefreshCw } from 'lucide-react';
import { formatHistoryDate, formatSessionRange, formatCompactDuration } from '../../bookings/models/bookingHistory';
import './group.css';

export function GroupPage({title,back,refresh,children}) {
  const {mobile}=useOutletContext();
  return <main className="gb">
    {mobile ? <header className="bk-head"><Link aria-label="Back" to={back}><ArrowLeft/></Link>
      <h1>{title}</h1><Link to="/customer/home"><b>.</b>FitPod</Link></header>
      : <header className="gb-head"><h1>{title}<b>.</b></h1><Link to={back}>Back</Link></header>}
    {refresh && <button className="gb-refresh" onClick={refresh}><RefreshCw size={15}/> Refresh</button>}
    {children}
  </main>;
}
export function Session({row}) {
  return <div className="gb-session">
    <strong>{row.pod_name}</strong>
    {row.pod_location && <p>{row.pod_location}</p>}
    <div>{formatHistoryDate(row.start_time,true)} · {formatSessionRange(row.start_time,row.end_time)}</div>
    <p>{formatCompactDuration(row.start_time,row.end_time)} · Group</p>
  </div>;
}
export function Avatar({name}) {
  return <span className="gb-avatar" aria-hidden="true">{name?.trim().slice(0,1).toUpperCase() || '?'}</span>;
}
export function Loading({query}) {
  return <section className="gb-card gb-empty" role="status">{query.error ?
    <>{query.denied?'This group is unavailable for your account.':'Could not load group information.'}
      <button onClick={query.refresh}>Retry</button></> : 'Loading…'}</section>;
}
