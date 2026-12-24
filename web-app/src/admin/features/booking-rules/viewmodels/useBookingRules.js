import {useEffect,useMemo,useRef,useState} from 'react';
import {useNavigate} from 'react-router-dom';
import {useAdminSession} from '../../../auth/adminSessionContext';
import {rulesApi,sameRevision,errorText} from '../services/bookingRulesApi';
import {delta,localDay,replacement,validate,differs} from '../models/bookingRules';

const initial={tab:'current',page:1,section:0,date:'',loading:true};

export default function useBookingRules(){
  const {session}=useAdminSession();
  const navigate=useNavigate();
  const api=useMemo(()=>rulesApi(session.request),[session]);
  const [s,set]=useState(initial);
  const pending=useRef();
  const patch=changes=>set(old=>({...old,...changes}));
  const [confirm,ask]=useState(null);
  const changes=s.base ? delta(s.base,s.draft) : {};
  const dirty=Boolean(Object.keys(changes).length || s.target || s.date);
  const amendment=s.target ? replacement(s.target.changes,changes) : changes;
  const errors=s.base ? validate(s.draft,amendment,s.date,s.root.localDate) : {};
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
    patch({loading:true,error:null,preview:null});
    try{
      const result=await task(controller.signal);
      if(!controller.signal.aborted) patch({...result,loading:false});
    } catch(error){
      if(controller.signal.aborted) return;
      if([401,403].includes(error.status)) set({...initial,loading:false,error:errorText(error)});
      else patch({loading:false,error:errorText(error),stale:[404,409].includes(error.status)});
    }
  }
  function load(tab='current',page=1){
    return run(async signal=>{
      const root=await api.current(signal);
      sameRevision(root);
      if (!root.configuration || !root.options || !root.localDate || typeof root.publicationEnabled!=='boolean') {
        throw Object.assign(new Error(),{status:503});
      }
      const state={...initial,tab,page,api,root,stale:false,error:null,detail:null,target:null,
        base:null,draft:null,preview:null,list:null,command:null};
      if(tab!=='current'){
        const list=await api[tab](page,signal);
        sameRevision(root,list);
        return {...state,list};
      }
      const durations=await api.durations(root.date,signal);
      const exceptions=await api.exceptions(root.date,1,signal);
      const future=await api.scheduled(1,signal);
      sameRevision(root,durations,exceptions,future);
      return {...state,base:root.configuration,draft:root.configuration,future};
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
    patch({draft,preview:null,command:null,error:null});
  }
  function detail(item){
    run(async signal=>{
      const event=await api[s.tab+'Detail'](s.tab==='history'?item.id:item.change,signal);
      sameRevision(s.root,event);
      return {detail:event,command:null};
    });
  }
  function replace(event){
    const date=localDay(event.activatesAt);
    run(async signal=>{
      const effective=await api.effective(date,signal);
      sameRevision(s.root,effective);
      const base={...effective.configuration};
      // /effective returns request policies for today. Use the scheduled patch for those fields.
      for(const [k,v] of Object.entries(event.changes)) if(v===null || typeof v!=='object') base[k]=v;
      return {tab:'current',section:0,base,draft:base,target:event,date,detail:null,future:s.list,command:null};
    });
  }
  function preview(cancel){
    const event=cancel?s.detail:s.target;
    const type=cancel?'CANCEL':event?'REPLACE':'PUBLISH';
    const command=s.command ?? {type,id:crypto.randomUUID(),expectedVersion:s.root.revision,
      change:event?.change ?? crypto.randomUUID(),...(event && {previous:event.id}),
      ...(!cancel && {changes:structuredClone(amendment),...(s.date && {effectiveDate:s.date})})};
    for(const periods of Object.values(command.changes?.hours ?? {})) periods.sort();
    patch({command});
    run(async signal=>{
      const report=await api.preview(command,signal);
      sameRevision(s.root,report);
      if(report.advisory!==true) throw new Error();
      return {preview:report};
    });
  }
  return {...s,dirty,errors,amendment,edit,confirm,ask,guard,previewDraft:preview,detailOf:detail,replace,
    ready:s.api===api && !!s.root,
    canReview:!s.stale && !s.loading && !Object.keys(errors).length && (Object.keys(changes).length>0 ||
      (s.target && differs(s.date,localDay(s.target.activatesAt)))),
    sectionTo:section=>patch({section}),
    setDate:date=>patch({date,preview:null,command:null}),
    close:()=>patch({detail:null,preview:null,command:null}),
    navigate:(tab,page)=>guard(()=>load(tab,page)),
    discard:()=>guard(()=>load(s.target?'scheduled':'current')),
    refresh:()=>guard(()=>load(s.tab,s.page)),
  };
}
