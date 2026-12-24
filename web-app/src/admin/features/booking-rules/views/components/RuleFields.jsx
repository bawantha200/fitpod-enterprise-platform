import {useState} from 'react';
import {days,labels,policies,formatValue,nextDay} from '../../models/bookingRules';
import StatusPill from '../../../../components/StatusPill';

function Problem({text}){return text && <p role="alert" className="issue">{text}</p>;}
function Option({vm,name}){
  const options=vm.root.options[name];
  return <label>{labels[name]}
    <select value={String(vm.draft[name])} onChange={e=>vm.edit(d=>{d[name]=e.target.value==='null'?null:Number(e.target.value);})}>
      {options.supported.map(v=><option key={String(v)} disabled={!options.qualified.includes(v)} value={String(v)}>
        {formatValue(name,v)}{!options.qualified.includes(v)?' · Unavailable':''}
      </option>)}
    </select>
  </label>;
}

function Period({pair,onChange}){
  return <div className="period">
    <label>Start<input type="time" required value={pair[0]} onChange={e=>onChange([e.target.value,pair[1]])}/></label>
    <label>End{pair[1]==='24:00'?<input value="24:00" readOnly/>:
      <input type="time" required value={pair[1]} onChange={e=>onChange([pair[0],e.target.value])}/>}</label>
    <label className="check"><input type="checkbox" checked={pair[1]==='24:00'}
      onChange={e=>onChange([pair[0],e.target.checked?'24:00':''])}/>End at midnight</label>
  </div>;
}

function General({vm}){
  return <>
    <p>Workout dates</p><small>The interval sets the spacing between available start times.</small>
    <div className="form-grid"><Option vm={vm} name="availabilityIntervalMinutes"/></div>
    <div className="line"><p>New reservation requests</p>
      <small>Holds, payment deadlines, cancellation rights and prices already issued stay unchanged.</small></div>
    <div className="form-grid">{policies.map(name=><Option key={name} vm={vm} name={name}/>)}</div>
  </>;
}

function Durations({vm}){
  const [minutes,choose]=useState('');
  const rows=Object.entries(vm.draft.durations).sort(([,a],[,b])=>a.order-b.order || a.minutes-b.minutes);
  const available=vm.root.options.durationMinutes.qualified.filter(n=>!rows.some(([,d])=>d.minutes===n));
  return <>
    <small>Labels are generated from the duration. Turn a duration off to stop offering it on future dates.</small>
    <div className="row"><label>New duration<select value={minutes} onChange={e=>choose(e.target.value)}>
      <option value="">Select minutes</option>{available.map(n=><option key={n} value={n}>{n} minutes</option>)}
    </select></label><button disabled={!available.includes(Number(minutes))} onClick={()=>{
      const id=crypto.randomUUID();
      vm.edit(d=>{d.durations[id]={minutes:Number(minutes),active:true,order:Math.max(0,...rows.map(([,r])=>r.order))+1};});choose('');
    }}>Add duration</button></div>
    {rows.map(([id,d])=><fieldset className="line" key={id}><legend>{d.minutes} minutes</legend>
      <div className="row"><label>Display order<input type="number" min="0" value={d.order}
        onChange={e=>vm.edit(x=>{x.durations[id].order=e.target.value===''?'':Number(e.target.value);})}/></label>
      <label className="check"><input type="checkbox" checked={d.active}
        disabled={d.active && rows.filter(([,r])=>r.active).length===1}
        onChange={()=>vm.edit(x=>{x.durations[id].active=!d.active;})}/>Active</label></div>
      <Problem text={vm.errors[id]}/></fieldset>)}
    <Problem text={vm.errors.durations}/>
  </>;
}

function Hours({vm}){
  const [source,pick]=useState(1);
  const [targets,copy]=useState([]);
  return <>
    <small>Use same-day periods. Remove all periods to close a weekday. Times are in Asia/Colombo.</small>
    <details><summary>Copy a daily schedule</summary>
      <label>Copy from<select value={source} onChange={e=>{pick(Number(e.target.value));copy([]);}}>
        {days.map((day,i)=><option key={day} value={i}>{day}</option>)}</select></label>
      <div className="row">{days.map((day,i)=>i!==source && <label key={day} className="check">
        <input type="checkbox" checked={targets.includes(i)} onChange={e=>copy(e.target.checked?[...targets,i]:targets.filter(x=>x!==i))}/>{day}</label>)}</div>
      <button disabled={!targets.length || !!vm.errors['day'+source]} onClick={()=>{
        vm.edit(d=>targets.forEach(i=>{d.hours[i]=structuredClone(d.hours[source]);}));copy([]);
      }}>Copy to selected days</button>
    </details>
    {days.map((day,i)=><fieldset key={day} className="line"><legend>{day}</legend>
      {!vm.draft.hours[i].length && <StatusPill tone="grey">Closed</StatusPill>}
      {vm.draft.hours[i].map((pair,j)=><div className="row" key={j}>
        <Period pair={pair} onChange={v=>vm.edit(d=>{d.hours[i][j]=v;})}/>
        <button aria-label={'Remove '+day+' period '+(j+1)} onClick={()=>vm.edit(d=>d.hours[i].splice(j,1))}>Remove</button>
      </div>)}
      <Problem text={vm.errors['day'+i]}/>
      <div className="row"><button onClick={()=>vm.edit(d=>d.hours[i].push(['','']))}>Add period</button>
        {!!vm.draft.hours[i].length && <button onClick={()=>vm.edit(d=>{d.hours[i]=[];})}>Close day</button>}</div>
    </fieldset>)}
  </>;
}

function Cleaning({vm}){
  return <>
    <small>The buffer reserves time after each workout. Fixed cleaning windows block the same period each week.</small>
    <div className="form-grid"><Option vm={vm} name="changeoverDurationMinutes"/></div>
    <div className="row line"><p>Recurring windows</p>
      <button onClick={()=>{const id=crypto.randomUUID();vm.edit(d=>{d.cleaning[id]={weekday:1,period:['',''],active:true};});}}>Add window</button></div>
    {!Object.keys(vm.draft.cleaning).length && <small>No recurring windows in this schedule.</small>}
    {Object.entries(vm.draft.cleaning).map(([id,w],index)=><fieldset key={id} className="line">
      <legend>Window {index+1}</legend>
      <div className="row"><label>Weekday<select value={w.weekday}
        onChange={e=>vm.edit(d=>{d.cleaning[id].weekday=Number(e.target.value);})}>
        {days.map((day,i)=><option key={day} value={i}>{day}</option>)}</select></label>
      <label className="check"><input type="checkbox" checked={w.active}
        onChange={()=>vm.edit(d=>{d.cleaning[id].active=!w.active;})}/>Active</label>
      {!vm.base.cleaning[id] && <button onClick={()=>vm.edit(d=>{delete d.cleaning[id];})}>Remove draft</button>}</div>
      <Period pair={w.period} onChange={v=>vm.edit(d=>{d.cleaning[id].period=v;})}/>
      <Problem text={vm.errors[id] || (w.active && vm.errors['clean'+w.weekday])}/>
    </fieldset>)}
  </>;
}

function Exceptions({vm}){
  const [day,pick]=useState('');
  const today=vm.root.localDate;
  const valid=day>today && !vm.draft.exceptions[day];
  return <>
    <small>Fixed dates stay on their original day. Closing a day does not cancel existing reservations.</small>
    <div className="row"><label>Exception date<input type="date" min={nextDay(today)} value={day} onChange={e=>pick(e.target.value)}/></label>
      <button disabled={!valid} onClick={()=>{vm.edit(d=>{d.exceptions[day]={period:null,reason:''};});pick('');}}>Add exception</button></div>
    {day && !valid && <Problem text="Choose an unused future date."/>}
    {!Object.keys(vm.draft.exceptions).length && <small>No exceptions in this schedule.</small>}
    {Object.entries(vm.draft.exceptions).sort(([a],[b])=>a.localeCompare(b)).map(([date,item])=>
      <fieldset className="line" key={date}><legend>{date}</legend>
        {date<=today ? <p>{item.period?.join('–')||'Closed'} · {item.reason} <StatusPill tone="grey">Read only</StatusPill></p> :
          <><label>Day type<select value={item.period?'special':'closed'} onChange={e=>vm.edit(d=>{
            d.exceptions[date].period=e.target.value==='closed'?null:['',''];})}>
            <option value="closed">Closed all day</option><option value="special">Special hours</option></select></label>
          {item.period && <Period pair={item.period} onChange={v=>vm.edit(d=>{d.exceptions[date].period=v;})}/>}
          <label>Reason<input maxLength={250} value={item.reason} onChange={e=>vm.edit(d=>{d.exceptions[date].reason=e.target.value;})}/></label>
          <button onClick={()=>vm.edit(d=>{delete d.exceptions[date];})}>Remove exception</button></>}
        <Problem text={vm.errors[date]}/>
      </fieldset>)}
  </>;
}

export default function RuleFields({vm}){
  const Section=[General,Durations,Hours,Cleaning,Exceptions][vm.section];
  return <Section vm={vm}/>;
}
