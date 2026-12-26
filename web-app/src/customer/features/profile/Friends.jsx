import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Search, Users, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import api from '../../../shared/services/api/apiClient';
import './profile.css';

const tabs = { Friends: 'My Friends', Received: 'Received Requests', Sent: 'Sent Requests' };
const results = { request: 'Request sent.', accept: 'Friend added.', reject: 'Request declined.',
  cancel: 'Request cancelled.', remove: 'Friend removed.' };
const read = async (path, signal) => (await api.get('/friends' + path, { signal })).data.data;


function useFriends(summary = false) {
  const [lists, setLists] = useState(null);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const paths = summary ? ['', '/received'] : ['', '/received', '/sent'];
    Promise.all(paths.map(path => read(path, controller.signal)))
      .then(([Friends, Received, Sent]) => {
        if (!controller.signal.aborted) setLists({ Friends, Received, Sent });
      }).catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [revision, summary]);

  function reload() {
    setLists(null);
    setFailed(false);
    setRevision(value => value + 1);
  }
  return { lists, reload, failed };
}

function ListStatus({ failed, reload }) {
  return failed ? <p role="alert">Friends are unavailable. <button onClick={reload}>Retry</button></p>
    : <div className="fp-loading" role="status">Loading friends…</div>;
}

export function FriendsSummary() {
  const state = useFriends(true);
  return <section className="fp-profile-card fp-friends-summary" aria-labelledby="friends-summary">
    <div><h2 id="friends-summary"><Users size={20} /> Friends</h2>
      <p className="fp-profile-caption">Find customers and manage your requests.</p></div>
    {state.lists ? <dl>
      <div><dt>Friends</dt><dd>{state.lists.Friends.length}</dd></div>
      <div><dt>Pending requests</dt><dd>{state.lists.Received.length}</dd></div>
    </dl> : <ListStatus {...state} />}
    <Link to="/friends">Manage Friends <ArrowRight size={18} /></Link>
  </section>;
}

function ConfirmRemoval({ row, close, confirm }) {
  const ref = useRef(null);
  useEffect(() => { ref.current.showModal(); }, []);
  return <dialog ref={ref} className="fp-profile-dialog" aria-labelledby="remove-friend" onCancel={close}>
    <h2 id="remove-friend">Remove friend?</h2>
    <p>Remove {row.name} from your friends list?</p>
    <div className="fp-profile-actions">
      <button onClick={close}>Keep friend</button>
      <button className="fp-logout" onClick={confirm}>Remove friend</button>
    </div>
  </dialog>;
}

export default function Friends() {
  const { lists, failed, reload } = useFriends();
  const [tab, setTab] = useState('Friends');
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState(null);
  const [removing, setRemoving] = useState(null);
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState('');
  const [notice, setNotice] = useState('');

  const input = useRef(null);
  const invalid = query.length > 0 && query.trim().length < 3;
  function updateQuery(value) {
    setQuery(value);
    setIssue('');
    setNotice('');
    setMatches(null);
  }

  async function search(event) {
    event.preventDefault();
    if (busy || !lists || matches || query.trim().length < 3) return;
    setIssue('');
    setNotice('');
    setMatches(null);
    setBusy('search');
    try { setMatches(await read('/search?query=' + encodeURIComponent(query.trim()))); }
    catch (error) { setIssue(error.response?.status === 429 ? 'Too many searches. Try again in a minute.' : 'Search failed. Try again.'); }
    finally { setBusy(false); }
  }
  async function act(action, row) {
    if (busy) return;
    setBusy(true);
    setNotice('');
    setIssue('');
    try {
      if (action === 'request') await api.post('/friends/request/' + row.customer_id);
      else {
        const method = ['cancel', 'remove'].includes(action) ? 'delete' : 'put';
        await api[method]('/friends/' + row.request_id + '/' + action);
      }
      setNotice(results[action]);
      if (action === 'request') setTab('Sent');
      if (action === 'accept') setTab('Friends');
    } catch (error) {
      setIssue([404,409].includes(error.response?.status) ? 'This relationship changed. Check the refreshed list.' : 'Could not complete this action.');
    } finally {
      setBusy(false);
      setRemoving(null);
      setQuery('');
      setMatches(null);
      reload();
    }
  }

  function people(tab, rows) {
    if (!rows) return null;
    if (!rows.length) return <p role="status" className="fp-empty">
      {{ Friends: 'No friends yet. Find a customer above to send a request.',
        Received: 'You have no pending requests.', Sent: 'No outgoing requests.',
        Find: 'No matches. Check the spelling of the full display name.' }[tab]}
    </p>;
    return <ul aria-label={tabs[tab] || "Search results"}>{rows?.map(row => {
      const action = (key, label) => <button type="button" disabled={busy} className={['accept','request'].includes(key) ? 'fp-profile-primary' : ''}
        onClick={() => act(key, row)}>{label}</button>;
      return <li className="fp-person" key={row.customer_id}>
        <strong><span aria-hidden="true">{Array.from(row.name.trim())[0]?.toUpperCase() || '?'}</span>{row.name}</strong>
        {tab === 'Received' && <>{action('accept','Accept')}{action('reject','Decline')}</>}
        {tab === 'Sent' && action('cancel','Cancel request')}
        {tab === 'Find' && (row.relationship_status === 'NONE' ? action('request','Send request')
          : <span>{{ SENT: 'Request sent', RECEIVED: 'See Received Requests', ACCEPTED: 'Friends' }[row.relationship_status]}</span>)}
        {tab === 'Friends' && <button type="button" disabled={busy} onClick={() => setRemoving(row)}>Remove</button>}
      </li>;
    })}</ul>;
  }

  return <main className="fp-profile fp-friends">
    <Link to="/profile"><ArrowLeft size={18} /> Back to Profile</Link>
    <h1>Friends</h1>
    <section className="fp-profile-card fp-discovery">
      <h2><Search size={20} /><label htmlFor="friend-search">Find a Customer</label></h2>
      <p id="fp-search-help">Enter the exact display name to find a FitPod customer.</p>
      <form role="search" onSubmit={search}>
        <div>
          <input id="friend-search" ref={input} type="search" maxLength={80} required value={query}
            aria-describedby="fp-search-help" aria-invalid={invalid} placeholder="Display name"
            readOnly={!!busy} disabled={!lists} onChange={event => updateQuery(event.target.value)} />
          {query && <button type="button" aria-label="Clear search" disabled={!!busy}
            onClick={() => { updateQuery(''); input.current.focus(); }}><X size={18} /></button>}
        </div>
        <button className="fp-profile-primary" disabled={!lists || !!busy || !!matches || !query || invalid}>
          {busy === 'search' ? 'Searching…' : 'Search'}
        </button>
      </form>
      {invalid && <p role="status">Enter at least 3 characters.</p>}
      {matches && matches.length > 0 && <h3 role="status">Search results ({matches.length})</h3>}
      {people('Find', matches)}
    </section>
    {issue && <p role="alert" className="fp-profile-error">{issue}</p>}
    {busy === true ? <p role="status">Updating friends…</p> : notice && <p className="fp-profile-success" role="status">{notice}</p>}
    <div className="fp-friends-tabs" role="group" aria-label="Friend lists">
      {Object.entries(tabs).map(([key, label]) => <button key={key} type="button" disabled={!lists || !!busy} aria-pressed={key === tab}
        onClick={() => { setTab(key); setNotice(''); setIssue(''); }}>{label}
        {lists && <span>{lists[key].length}</span>}</button>)}
    </div>
    {!lists && <ListStatus failed={failed} reload={reload} />}
    {people(tab, lists?.[tab])}
    {removing && <ConfirmRemoval row={removing} close={() => setRemoving(null)}
      confirm={() => { setRemoving(null); act('remove', removing); }} />}
  </main>;
}
