import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useClock, useQuery } from '../../bookings/viewmodels/useBookings';
import { actionRequest, creationBody, groupPath, remaining } from '../models/group';
import { create, details, eligibility, invitations, outgoing, perform, setup, unresolved } from '../services/groupService';

const message = error => error.response?.data?.message || 'Could not verify the result. Refresh to check the current status.';

// Schedule from completion, coalesce resume events, and discard stale reads.
export function useLive(key, load) {
  const [result,set] = useState({});
  const [revision,bump] = useState(0);
  const refresh = useCallback(()=>bump(n=>n+1),[]);
  const clock = useClock();
  useEffect(()=>{
    let timer, controller, active = true;
    async function read() {
      if (!active || document.hidden || controller) return;
      controller = new AbortController();
      const started = performance.now();
      try {
        const data = await load(controller.signal);
        if (active) set({key,data,started});
      } catch (error) {
        if (active) set({key,error:true,denied:[403,404].includes(error.response?.status)});
      } finally {
        controller = null;
        if (active) timer = setTimeout(read,15000);
      }
    }
    function resume(event) {
      if (event?.type === 'pageshow' && !event.persisted) return;
      clearTimeout(timer);
      if (!document.hidden && !controller) timer=setTimeout(read,0);
    }
    const events = [[document,'visibilitychange'],[window,'pageshow'],[window,'focus']];
    events.forEach(([el,name])=>el.addEventListener(name,resume));
    resume();
    return ()=>{
      active=false;
      clearTimeout(timer);
      controller?.abort();
      events.forEach(([el,name])=>el.removeEventListener(name,resume));
    };
  },[key,load,revision]);
  const current = result.key === key ? result : {};
  return {...current,refresh,elapsed:Math.max(0,clock.tick-current.started)};
}

export function useInbox(sent) {
  return useLive(sent?'outgoing':'incoming',sent?outgoing:invitations);
}

function fingerprint(g) {
  return JSON.stringify([g.id,g.status,g.payment_status,g.workflow?.round_number,g.workflow?.phase,
    g.viewer,g.participants,g.hold_expires_at]);
}

export function useDashboard(id,invitation) {
  const load = useCallback(signal=>details(id,signal,invitation),[id,invitation]);
  const live=useLive((invitation?'invite':'group')+id,load);
  const g=live.data;
  const [dialog,setDialog]=useState(null);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState('');
  const lock=useRef(false);
  const [blocked,setBlocked]=useState(null);
  const open=action=>setDialog({action,snapshot:fingerprint(g)});
  const current=dialog && g && dialog.snapshot===fingerprint(g) && remaining(g,live.elapsed)>0;
  async function confirm() {
    if (!current || lock.current || blocked===g) return;
    lock.current=true;
    setBusy(true);
    setNotice('');
    setBlocked(g);
    try {
      await perform(actionRequest(g,dialog.action,performance.now()-live.started));
    } catch(error) {
      setNotice(message(error));
    } finally {
      live.refresh();
      setDialog(null);
      setBusy(false);
      lock.current=false;
    }
  }
  return {...live,dialog,open,current,confirm,busy,disabled:busy || (!!g && blocked===g),notice,close:()=>setDialog(null)};
}

export function useCreateGroup(onRejected) {
  const navigate=useNavigate();
  const [pending,setPending]=useState(unresolved);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const lock=useRef(false);
  useEffect(()=>{
    function sync() { if (!lock.current) setPending(unresolved()); }
    window.addEventListener('storage',sync);
    window.addEventListener('pageshow',sync);
    return ()=>{
      window.removeEventListener('storage',sync);
      window.removeEventListener('pageshow',sync);
    };
  },[]);
  async function submit(body) {
    if (!body || lock.current) return;
    lock.current=true;
    setBusy(true);
    setError('');
    try {
      const id=await create(body);
      navigate(groupPath(id),{replace:true});
    } catch(e) {
      const saved=unresolved();
      setPending(saved);
      const reason=e.response?.status===409 ? 'Availability or eligibility changed. Review the updated session and select friends again.' : message(e);
      setError(reason);
      if (!saved) onRejected(reason);
    } finally {
      lock.current=false;
      setBusy(false);
    }
  }
  return {submit,pending,busy,error};
}

export function useFriends(slot,capacity) {
  const [ids,setIds]=useState([]);
  const [search,setSearch]=useState('');
  const friends=useQuery(setup,'friends');
  const quoteLoad=useCallback(signal=>eligibility(slot,ids,signal),[slot,ids]);
  const key=friends.data?.enabled && friends.data.friends.length && capacity>=2 && slot.startTime+ids.join(',');
  const quote=useQuery(quoteLoad,key);
  const visible=(friends.data?.friends || []).map(f=>({...f,selected:ids.includes(f.id),
    available:quote.data?.friends.find(q=>q.id===f.id)?.available===true}));
  function toggle(f) {
    if (f.selected) setIds(ids.filter(id=>id!==f.id));
    else if (f.available && ids.length+1<capacity) setIds([...ids,f.id]);
  }
  return {friends,quote,search,setSearch,toggle,selected:visible.filter(f=>f.selected),
    visible:visible.filter(f=>f.name?.toLowerCase().includes(search.trim().toLowerCase())),
    body:creationBody(slot,ids,quote.data,capacity)};
}
