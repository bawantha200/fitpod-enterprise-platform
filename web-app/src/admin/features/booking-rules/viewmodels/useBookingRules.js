import {useEffect,useMemo,useRef,useState} from 'react';
import {useNavigate} from 'react-router-dom';
import {useAdminSession} from '../../../auth/adminSessionContext';
import {rulesApi,sameRevision,errorText,publicationReviewed} from '../services/bookingRulesApi';
import {delta,localDay,replacement,validate,differs} from '../models/bookingRules';

const initial={tab:'current',page:1,section:'general-rules',date:'',loading:true,scope:'all'};

export default function useBookingRules(){
  const {session}=useAdminSession();
  const navigate=useNavigate();
  const api=useMemo(()=>rulesApi(session.request),[session]);
  const [s,set]=useState(initial);
  const pending=useRef();
  const submitting=useRef(false);
  const patch=changes=>set(old=>({...old,...changes}));
  const [confirm,ask]=useState(null);
  const changes=s.base ? delta(s.base,s.draft) : {};
  const dirty=Boolean(Object.keys(changes).length || s.target || s.date);
  const amendment=s.target ? replacement(s.target.changes,changes) : changes;
  const errors=s.base ? validate(s.draft,amendment,s.date,s.root.localDate) : {};
  if (s.root?.scopedPublication && !s.date) delete errors.date;
  const guard=action=>dirty ? ask(()=>action) : action();

  useEffect(()=>{
    if(!dirty) return;
    function unload(event){event.preventDefault();event.returnValue=true;}
    function link(event){
      const a=event.target.closest?.('a[href]');
      if(!a || a.target || event.ctrlKey || event.metaKey || event.shiftKey || event.button!==0) return;
      event.preventDefault();event.stopPropagation();
      ask(()=>()=>{
        if(a.origin===window.location.origin) navigate(a.pathname+a.search+a.hash);
        else {
          window.removeEventListener('beforeunload',unload);
          window.location.assign(a.href);
        }
      });
    }
    function leave(event){
      if(event.navigationType==='traverse' && event.cancelable && !window.confirm('Discard unsaved booking settings?')) event.preventDefault();
    }
    window.addEventListener('beforeunload',unload);
    document.addEventListener('click',link,true);
    window.navigation?.addEventListener('navigate',leave);
    return ()=>{
      window.removeEventListener('beforeunload',unload);
      document.removeEventListener('click',link,true);
      window.navigation?.removeEventListener('navigate',leave);
    };
  },[dirty,navigate]);

  async function run(task){
    pending.current?.abort();
    const controller=new AbortController();
    pending.current=controller;
    patch({loading:true,error:null,preview:null,comparisonBase:null});
    try{
      const result=await task(controller.signal);
      if(!controller.signal.aborted) patch({...result,loading:false});
    } catch(error){
      if(controller.signal.aborted) return;
      if([401,403].includes(error.status)) set({...initial,loading:false,error:errorText(error)});
      else patch({loading:false,error:errorText(error),stale:[404,409].includes(error.status)});
    }
  }
  function load(tab='current',page=1,scope=s.scope){
    return run(async signal=>{
      const root=await api.current(signal);
      sameRevision(root);
      if (!root.configuration || !root.options || !root.localDate || typeof root.publicationEnabled!=='boolean') {
        throw Object.assign(new Error(),{status:503});
      }
      const state={...initial,tab,page,scope,api,root,stale:false,error:null,detail:null,target:null,
        base:null,draft:null,preview:null,list:null,command:null};
      const durations=await api.durations(root.date,signal);
      const exceptions=await api.exceptions(root.date,1,signal);
      const future=await api.scheduled(1,signal);
      sameRevision(root,durations,exceptions,future);
      const list=tab==='scheduled' && page===1 && scope==='all' ? future : tab==='current' ? null : await api[tab](page,signal,scope);
      if(list) sameRevision(root,list);
      return {...state,base:root.configuration,draft:root.configuration,future,list};
    });
  }
  useEffect(()=>{
    const timer=setTimeout(()=>load(),0);
    return ()=>{clearTimeout(timer);pending.current?.abort();};
    // Fetch once per authenticated session. Draft edits are deliberately local.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[api]);
  function edit(fn){
    const draft=structuredClone(s.draft);
    fn(draft);
    patch({draft,preview:null,comparisonBase:null,command:null,error:null});
  }
  function detail(item){
    run(async signal=>{
      const event=await api[s.tab+'Detail'](s.tab==='history'?item.id:item.change,signal);
      sameRevision(s.root,event);
      return {detail:event,command:null};
    });
  }
  function navigateSection(tab,page=1,scope=s.scope){
    if(tab==='current'){
      patch({tab,detail:null,preview:null,command:null});
      return;
    }
    const saved=s.tab===tab && s.list?.page===page && s.scope===scope ? s.list : null;
    if(saved && !s.stale){
      patch({tab,page,scope,list:saved,detail:null,preview:null,command:null});
      return;
    }
    return run(async signal=>{
      const list=await api[tab](page,signal,scope);
      sameRevision(s.root,list);
      return {tab,page,scope,list,detail:null,command:null};
    });
  }
  function replace(event){
    const date=localDay(event.activatesAt);
    guard(()=>run(async signal=>{
      const effective=await api.effective(date,signal);
      sameRevision(s.root,effective);
      const base={...effective.configuration};
      // /effective returns request policies for today. Use the scheduled patch for those fields.
      for(const [k,v] of Object.entries(event.changes)) if(v===null || typeof v!=='object') base[k]=v;
      return {tab:'current',section:'general-rules',base,draft:base,target:event,date,detail:null,command:null};
    }));
  }
  function preview(cancel){
    const event=cancel?s.detail:s.target;
    const type=cancel?'CANCEL':event?'REPLACE':'PUBLISH';
    const command=s.command ?? {type,id:crypto.randomUUID(),expectedVersion:s.root.revision,
      change:event?.change ?? crypto.randomUUID(),...(event && {previous:event.id}),
      ...(event?.podId && {podId:event.podId}),
      ...(!cancel && {changes:structuredClone(amendment),...(s.date && {effectiveDate:s.date})})};
    for(const periods of Object.values(command.changes?.hours ?? {})) periods.sort();
    patch({command});
    run(async signal=>{
      const [report,effective]=await Promise.all([
        api.preview(command,signal),
        command.effectiveDate ? api.effective(command.effectiveDate,signal) : null,
      ]);
      sameRevision(s.root,report,...(effective ? [effective] : []));
      if(report.advisory!==true) throw new Error();
      return {preview:report,comparisonBase:effective?.configuration ?? null};
    });
  }
  function canPublish(cancel=false){
    const type=cancel?'CANCEL':s.target?'REPLACE':'PUBLISH';
    return !s.stale && !s.loading && s.root?.publicationEnabled===true &&
      s.command?.type===type && s.command.expectedVersion===s.root.revision &&
      publicationReviewed(s.command,s.preview);
  }
  async function publish(cancel=false){
    if(submitting.current || !canPublish(cancel)) return;
    submitting.current=true;
    try{
      let committed=false;
      await run(async signal=>{
        await api.commit(s.command,s.preview,signal);
        committed=true;
        return {};
      });
      if(committed) await load(cancel?'scheduled':'current');
      return committed;
    }finally{
      submitting.current=false;
    }
  }
  return {...s,dirty,errors,amendment,edit,confirm,ask,guard,previewDraft:preview,canPublish,publish,detailOf:detail,replace,
    ready:s.api===api && !!s.root,
    canReview:!s.stale && !s.loading && !Object.keys(errors).length && (Object.keys(changes).length>0 ||
      (s.target && differs(s.date,localDay(s.target.activatesAt)))),
    sectionTo:section=>patch({section}),
    setDate:date=>patch({date,preview:null,comparisonBase:null,command:null}),
    close:()=>patch({detail:null,preview:null,command:null}),
    navigate:navigateSection,
    podPublished:(expected, version)=>set(old=>old.root?.revision === expected && /^[1-9]\d*$/.test(version)
      ? {...old, root:{...old.root,revision:version}, future:null, command:null, preview:null, comparisonBase:null}
      : {...old, stale:true}),
    discard:()=>guard(()=>load(s.target?'scheduled':'current')),
    refresh:()=>guard(()=>load(s.tab,s.page)),
  };
}
