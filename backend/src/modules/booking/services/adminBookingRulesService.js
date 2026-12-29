'use strict';

const policy = require('../config/bookingRulesPolicy');
const { coordinated } = require('../repositories/bookingConfigurationRepository');
const { actorFor, namesFor } = require('../repositories/adminBookingRulesRepository');
const { localDate, check } = require('./bookingConfigurationResolver');
const publication = require('./bookingConfigurationPublication');
const { getPodConfiguration } = require('../repositories/podBookingConfigurationRepository');

const options = Object.fromEntries(Object.entries(policy.permitted).map(([key,values]) => [
  key, { supported:values, qualified:values.filter(value=>policy.inspectOption(key,value).qualified) }
]));

function pageOf(items, {page,limit}) {
  return { page,limit,total:items.length,items:items.slice((page-1)*limit,page*limit) };
}

async function eventView(client, rows, decision, action, input) {
  const scheduled = action.startsWith('scheduled');
  const heads = new Map(rows.map(r=>[r.change,r]));
  const events = scheduled
    ? [...heads.values()].filter(e=>e.type !== 'CANCEL' && e.activation > decision.at)
      .sort((a,b)=>a.activation.localeCompare(b.activation))
    : [...rows].reverse();
  const scopedEvents = input.scope === 'global' ? events.filter(e => !e.podId)
    : input.scope && input.scope !== 'all' ? events.filter(e => e.podId === input.scope) : events;
  const result = input.id
    ? {items:events.filter(e=>(scheduled ? e.change : e.id) === input.id)}
    : pageOf(scopedEvents,input);
  check(!input.id || result.items.length === 1,'CHANGE_NOT_FOUND');
  const names = await namesFor(client,result.items);
  result.items = result.items.map(e => ({
    id:e.id,change:e.change,previous:e.previous,type:e.type,eventRevision:e.version,
    recordedAt:e.recorded,activatesAt:e.activation,admin:names.get(e.id),changes:e.changes,podId:e.podId ?? null,
    status:e.type === 'CANCEL' ? 'CANCELLED' : heads.get(e.change).id !== e.id ? 'SUPERSEDED'
      : e.activation > decision.at ? 'SCHEDULED' : 'APPLIED'
  }));
  return input.id ? result.items[0] : result;
}

function retrieve(client, action, input) {
  return coordinated(client,false,async ({decision,rows,plan}) => {
    const today = localDate(decision.at);
    const meta = { revision:decision.version,serverNow:decision.at,localDate:today,
      timezone:policy.timezone,publicationEnabled:policy.publicationEnabled,scopedPublication:decision.scoped === true };
    if (action.startsWith('history') || action.startsWith('scheduled')) {
      return {...meta, ...await eventView(client,rows,decision,action,input)};
    }
    const date = input.date ?? today;
    let configuration;
    if (input.podId) {
      check(decision.scoped,'CONFIGURATION_NOT_READY');
      const baseline = await getPodConfiguration(client,input.podId);
      configuration = plan.forPod(input.podId,baseline?.configuration).resolve(date);
    } else {
      configuration = plan.resolve(date);
    }
    if (action === 'durations') {
      const items = Object.entries(configuration.durations).map(([id,d])=>({id,...d}))
        .sort((a,b)=>a.order-b.order || a.minutes-b.minutes);
      const active = items.filter(d=>d.active).map(d=>d.minutes);
      return {...meta,date,items,minimumMinutes:Math.min(...active),maximumMinutes:Math.max(...active)};
    }
    if (action === 'exceptions') {
      const items = Object.entries(configuration.exceptions).sort(([a],[b])=>a.localeCompare(b))
        .map(([exceptionDate,value])=>({date:exceptionDate,...value,historical:exceptionDate<today}));
      return {...meta,date,...pageOf(items,input)};
    }
    return {...meta,date,configuration,options};
  });
}

function summarize({issues,earliestSafeDate}) {
  const totals = new Map();
  for (const {date,code} of issues) {
    const key = date + '/' + code;
    const group = totals.get(key) ?? {date,code,count:0};
    group.count++;
    totals.set(key,group);
  }
  return { conflictCount:issues.length, conflicts:[...totals.values()].slice(0,50),
    truncated:totals.size > 50, earliestSafeDate,
    unresolvedCommitments:issues.some(i=>i.code==='UNRESOLVED_COMMITMENT') };
}

async function execute(pool,action,input,principal) {
  check(['ADMIN', 'SUPER_ADMIN'].includes(principal?.role) && principal.userType === 'STAFF' &&
    principal.userId && principal.id === principal.userId,'ADMIN_REQUIRED');
  const mutation = ['publish','replace','cancel'].includes(action);
  if (mutation) check(policy.publicationEnabled,'PUBLICATION_DISABLED');
  const client = await pool.connect();
  try {
    if (mutation) {
      const actor = await actorFor(client,principal);
      return await publication.publish(client,input,actor);
    }
    if (action === 'preview') {
      const report = await publication.preview(client,input);
      return { ...summarize(report), advisory:true,revision:input.expectedVersion,
        activation:input.effectiveDate ?? 'IMMEDIATE',podId:input.podId ?? null,publicationEnabled:policy.publicationEnabled };
    }
    return await retrieve(client,action,input);
  } finally {
    client.release();
  }
}

module.exports = { execute, summarize };
