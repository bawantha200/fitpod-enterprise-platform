export const days = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
export const labels = {
  availabilityIntervalMinutes: 'Availability interval', soloHoldMinutes: 'Solo reservation hold',
  groupSharedDeadlineMinutes: 'Group shared deadline', paidCancellationWindowMinutes: 'Paid cancellation window',
  maxAdvanceBookingDays: 'Maximum advance booking period', changeoverDurationMinutes: 'Cleaning buffer',
  durations: 'Booking durations', hours: 'Operating hours', cleaning: 'Recurring cleaning', exceptions: 'Schedule exceptions',
};
export const policies = ['soloHoldMinutes','groupSharedDeadlineMinutes','paidCancellationWindowMinutes','maxAdvanceBookingDays'];
export const podSectionFields = {
  'operating-hours': ['hours'],
  'cleaning-management': ['cleaning', 'changeoverDurationMinutes'],
  'schedule-exceptions': ['exceptions'],
};

export function normalizeClockValue(value) {
  if (typeof value !== 'string') return value;
  const match = value.match(/^((?:[01]\d|2[0-3]):[0-5]\d|24:00):([0-5]\d)(?:\.\d+)?$/);
  return match && Number(match[2]) === 0 ? match[1] : value;
}

export function normalizePeriod(period) {
  return Array.isArray(period) ? period.map(normalizeClockValue) : period;
}

export function formatClock(value) {
  if (value === '24:00') return '12:00 AM (End of day)';
  if (typeof value !== 'string' || !/^\d{2}:\d{2}$/.test(value)) return value;
  const [rawHour, minute] = value.split(':').map(Number);
  const suffix = rawHour >= 12 ? 'PM' : 'AM';
  const hour = rawHour % 12 || 12;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')} ${suffix}`;
}

export const formatPeriod = period => Array.isArray(period) ? period.map(formatClock).join(' – ') : '';

// The pod API takes a full document. Keep all other edits in the local draft.
export function podSectionUpdate(section, base, draft) {
  const fields = podSectionFields[section] ?? [];
  const changed = Object.keys(delta(base, draft));
  return {
    configuration: { ...base, ...Object.fromEntries(fields.map(field => [field, draft[field]])) },
    pending: Object.fromEntries(changed.filter(field => !fields.includes(field)).map(field => [field, draft[field]])),
    dirty: fields.some(field => changed.includes(field)),
  };
}
export const formatValue = (name, value) => name !== 'maxAdvanceBookingDays' ? value + ' min'
  : value === null ? 'Unlimited' : value === 0 ? 'Today only' : value + (value === 1 ? ' day' : ' days');
export const nextDay = date => new Date(Date.parse(date) + 86400000).toISOString().slice(0,10);
export const localDay = stamp => new Date(Date.parse(stamp)+330*60000).toISOString().slice(0,10);
export const stampText = stamp => new Intl.DateTimeFormat('en-GB', {
  dateStyle:'medium', timeStyle:'short', timeZone:'Asia/Colombo',
}).format(new Date(stamp));
export const differs = (a,b) => JSON.stringify(a) !== JSON.stringify(b);

export function delta(base, draft) {
  const result = {};
  for (const key of Object.keys(labels)) {
    if (!differs(base[key],draft[key])) continue;
    if (!['durations','cleaning','hours','exceptions'].includes(key)) {
      result[key]=draft[key];
      continue;
    }
    const entries={};
    for (const id of new Set([...Object.keys(base[key]),...Object.keys(draft[key])])) {
      const old=base[key][id], item=draft[key][id];
      if (!differs(old,item)) continue;
      if (old && item && (key==='durations'||key==='cleaning')) {
        entries[id]=Object.fromEntries(Object.entries(item).filter(([k,v])=>differs(old[k],v)));
      } else entries[id]=item ?? null;
    }
    if (Object.keys(entries).length) result[key]=entries;
  }
  return result;
}

// Replacement commands contain the entire original amendment plus the edited fields.
export function replacement(original, edits) {
  const out=structuredClone(original);
  for (const [key,value] of Object.entries(edits)) {
    if (!value || typeof value!=='object') { out[key]=value; continue; }
    out[key] ??= {};
    for (const [id,item] of Object.entries(value)) {
      out[key][id]=['cleaning','durations'].includes(key) ? {...out[key][id],...item} : item;
    }
  }
  return out;
}

export function periodError(periods) {
  let end='00:00';
  for (const [a,b] of [...periods].sort()) {
    if (!a || !b || a>='24:00' || a>=b || b>'24:00') return 'End after opening on the same day.';
    if (a<end) return 'Periods cannot overlap.';
    end=b;
  }
  return '';
}

export function validate(draft,changes,date,today,{ allowTodayException = false } = {}) {
  const errors={};
  if (!date && Object.keys(changes).some(key=>!policies.includes(key))) errors.date='Choose a future workout date.';
  if (date && date<=today) errors.date='Choose a day after today in Colombo.';
  const durations=Object.values(draft.durations);
  if (!durations.some(d=>d.active)) errors.durations='Keep at least one duration active.';
  for (const [id,d] of Object.entries(draft.durations)) {
    if (!Number.isSafeInteger(d.order)||d.order<0) errors[id]='Enter a whole display order of zero or more.';
  }
  days.forEach((_,i)=>{
    const problem=periodError(draft.hours[i]);
    if (problem) errors['day'+i]=problem;
    const windows=Object.values(draft.cleaning).filter(w=>w.active && w.weekday===i);
    const overlap=periodError(windows.map(w=>w.period));
    if (overlap) errors['clean'+i]=overlap;
  });
  for (const [id,w] of Object.entries(draft.cleaning)) {
    const problem=periodError([w.period]);
    if (problem) errors[id]=problem;
  }
  for (const [day,item] of Object.entries(changes.exceptions ?? {})) {
    if (day<today || (!allowTodayException && day===today) || (date && day<date)) {
      errors[day]=allowTodayException
        ? 'The exception must be today or later and on or after activation.'
        : 'The exception must be future-dated and on or after activation.';
    }
    else if (item?.period && periodError([item.period])) errors[day]=periodError([item.period]);
    else if (item && !item.reason.trim()) errors[day]='Enter an exception reason.';
  }
  return errors;
}

export function summary(changes, context={}) {
  const lines=[];
  for(const [key,value] of Object.entries(changes)) {
    if (value===null || typeof value!=='object') {
      lines.push(labels[key]+' · '+formatValue(key,value));
      continue;
    }
    for (const [id,item] of Object.entries(value)) {
      const row={...context[key]?.[id],...item};
      const state=row.active===undefined?'':row.active?'Active':'Inactive';
      if (key==='hours') lines.push(days[id]+' · '+(item.map(pair=>pair.join('–')).join(', ')||'Closed'));
      if (key==='exceptions') lines.push(id+' · '+(item ? (item.period?.join('–')||'Closed')+' · '+item.reason : 'Remove exception'));
      if (key==='durations') lines.push([row.minutes ? row.minutes+' min':'Duration',state,
        row.order!==undefined?'Order '+row.order:''].filter(Boolean).join(' · '));
      if (key==='cleaning') lines.push(['Cleaning',days[row.weekday],row.period?.join('–'),state].filter(Boolean).join(' · '));
    }
  }
  return lines;
}

export function formattedSummary(changes, context={}) {
  const lines=[];
  for (const [key,value] of Object.entries(changes)) {
    if (value===null || typeof value!=='object') { lines.push(`${labels[key]} · ${formatValue(key,value)}`); continue; }
    for (const [id,item] of Object.entries(value)) {
      const row={...context[key]?.[id],...item};
      const state=row.active===undefined?'':row.active?'Active':'Inactive';
      if (key==='hours') lines.push(`${days[id]} · ${item.map(formatPeriod).join(', ') || 'Closed'}`);
      if (key==='exceptions') lines.push(`${id} · ${item ? (formatPeriod(item.period) || 'Closed') + ' · ' + item.reason : 'Remove exception'}`);
      if (key==='durations') lines.push([row.minutes ? row.minutes+' min':'Duration',state,row.order!==undefined?'Order '+row.order:''].filter(Boolean).join(' · '));
      if (key==='cleaning') lines.push(['Cleaning',days[row.weekday],formatPeriod(row.period),state].filter(Boolean).join(' · '));
    }
  }
  return lines;
}
