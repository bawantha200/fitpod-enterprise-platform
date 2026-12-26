'use strict';

const { permitted, inspectOption } = require('../config/bookingRulesPolicy');
const { commonKeys, podKeys } = require('../services/bookingConfigurationResolver');

function valid(condition, code = 'VALIDATION_FAILED') {
  if (!condition) throw Object.assign(new Error(code), { code });
}

function fields(value, allowed, limit = allowed.length) {
  valid(value && Object.getPrototypeOf(value) === Object.prototype);
  const keys = Object.keys(value);
  valid(keys.length <= limit && keys.every(k => allowed.includes(k)));
}

function uuid(value) {
  valid(typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value));
  return value;
}

function date(value) {
  valid(typeof value === 'string' && /^[1-9]\d{3}-\d\d-\d\d$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(value));
  return value;
}

function option(key, value) {
  const result = inspectOption(key, value);
  valid(result.supported);
  valid(result.qualified, 'OPTION_NOT_QUALIFIED');
}

function changeset(changes, scheduled, podId) {
  const controls = ['durations','cleaning','hours','exceptions'];
  const scalar = Object.keys(permitted).filter(k => k !== 'durationMinutes');
  fields(changes, podId ? podKeys : scheduled ? [...scalar,...controls] : commonKeys);
  valid(Object.keys(changes).length);
  let count = 0;
  for (const [key,value] of Object.entries(changes)) {
    if (!controls.includes(key)) {
      option(key,value);
      continue;
    }
    valid(value && Object.getPrototypeOf(value) === Object.prototype && Object.keys(value).length);
    for (const [id,item] of Object.entries(value)) {
      valid(++count <= 64);
      if (key === 'hours') {
        valid(/^[0-6]$/.test(id) && Array.isArray(item) && item.length <= 24);
      } else if (key === 'exceptions') {
        date(id);
        if (item !== null) {
          fields(item,['period','reason']);
          valid(Object.hasOwn(item, 'period') && typeof item.reason === 'string' && item.reason.length <= 250 && !item.reason.includes('\0'));
        }
      } else {
        uuid(id);
        fields(item,key === 'durations' ? ['active','minutes','order'] : ['active','weekday','period']);
        valid(Object.keys(item).length);
        if (Object.hasOwn(item,'minutes')) option('durationMinutes',item.minutes);
      }
    }
  }
  // The timeline resolver checks merged records, range overlap and all later dependencies.
}

function command(action, req) {
  const body = req.body;
  const preview = action === 'preview';
  const type = preview ? body?.type : {publish:'PUBLISH',replace:'REPLACE',cancel:'CANCEL'}[action];
  valid(['PUBLISH','REPLACE','CANCEL'].includes(type));
  const keys = ['id','expectedVersion','podId'];
  if (preview) keys.push('type','change');
  if (action === 'publish') keys.push('change');
  if (type !== 'PUBLISH') keys.push('previous');
  if (type !== 'CANCEL') keys.push('effectiveDate','changes');
  fields(body,keys);
  const { id, expectedVersion, previous, effectiveDate, changes = {} } = body;
  valid(typeof expectedVersion === 'string' && /^[1-9]\d{0,18}$/.test(expectedVersion) &&
    BigInt(expectedVersion) <= 9223372036854775807n);
  const change = uuid(req.params.id ?? body.change);
  if (type !== 'PUBLISH') valid(uuid(previous) !== id);
  if (type === 'REPLACE' || effectiveDate !== undefined) date(effectiveDate);
  const podId = Object.hasOwn(body, 'podId') ? uuid(body.podId) : undefined;
  if (type !== 'CANCEL') changeset(changes,effectiveDate !== undefined,podId);
  return { type, id:uuid(id), change, previous, effectiveDate, expectedVersion, changes, ...(podId && { podId }) };
}

function validate(action,req) {
  const q = req.query;
  const paged = ['history','scheduled','exceptions'].includes(action);
  const dated = ['durations','effective','exceptions'].includes(action);
  const allowed = paged ? ['page','limit'] : [];
  if (dated) allowed.push('date');
  if (['current','effective'].includes(action)) allowed.push('podId');
  if (['history','scheduled'].includes(action)) allowed.push('scope');
  valid(Object.keys(q).every(k => allowed.includes(k)));
  if (req.method !== 'GET' && req.method !== 'HEAD') return command(action,req);
  valid(!req.body || Object.keys(req.body).length === 0);
  const {page='1',limit='20'} = q;
  valid([page,limit].every(v => typeof v === 'string' && /^[1-9]\d{0,4}$/.test(v)));
  valid(Number(limit) <= 50 && Number(page) <= 10000);
  if (action === 'effective' || q.date !== undefined) date(q.date);
  const scope = q.scope === undefined || ['all','global'].includes(q.scope) ? q.scope : uuid(q.scope);
  return { date:q.date, page:Number(page), limit:Number(limit), id:req.params.id && uuid(req.params.id),
    ...(scope && { scope }), ...(q.podId !== undefined && { podId:uuid(q.podId) }) };
}

module.exports = { validate };
