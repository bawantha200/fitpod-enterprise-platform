import api from '../../../../shared/services/api/apiClient';
import auth from '../../../../shared/services/auth/authService';
import { loadInvitations, loadBookings, readGroup } from '../../bookings/services/bookingService';
import { validId } from '../../bookings/models/booking';
import { ownerGroups, self } from '../models/group';

const root = '/group-bookings';
const get = async (suffix,signal) => (await api.get(root+suffix,{signal})).data.data;

export async function setup(signal) {
  const [capabilities, friends] = await Promise.all([get('/capabilities',signal),get('/friends',signal)]);
  if (!Array.isArray(friends) || friends.some(f => !validId(f?.id))) throw Error('Invalid friends');
  return { enabled:capabilities.twoRounds === true, friends:friends.map(({id,name})=>({id,name})) };
}

export async function eligibility({podId,durationId,startTime},ids,signal) {
  const { data:{ data:q } } = await api.post(root+'/friends/eligibility',{
    podId,durationId,startTime,participantCount:Math.max(2,ids.length+1),selectedFriendIds:ids,
  },{signal});
  if (!Array.isArray(q?.friends) || !Number.isSafeInteger(q.totalCents) || !Number.isSafeInteger(q.organizerShareCents)
    || q.participantCount !== ids.length+1 || !validId(q.requestKey) || typeof q.organizerAvailable !== 'boolean') throw Error('Invalid quote');
  return q;
}

export async function invitations(signal) {
  const rows = await loadInvitations(signal);
  if (!Array.isArray(rows) || rows.some(r=>!validId(r?.invitation_id) || !validId(r.booking_id))) throw Error('Invalid invitations');
  return rows;
}
export const outgoing = async signal => ownerGroups(await loadBookings(signal));
export async function details(id,signal,invitation=false) {
  const g = await readGroup(id,signal,invitation);
  if (g.booking_type !== 'SHARED' || !Array.isArray(g.participants) || !self(g)
    || !Number.isFinite(Date.parse(g.server_now))) throw Error('Invalid group');
  return g;
}
export const perform = ([path,body]) => api.post(path, body);

// The server fingerprints the original request. A lost response must never
// cause an automatic retry, a changed roster or a replacement key.
function storageKey() {
  const id = auth.getCurrentUser()?.id;
  if (!id) throw Error('Sign in again to verify your account.');
  return 'fitpod.group.request.' + id;
}
export function unresolved() {
  try { return JSON.parse(localStorage.getItem(storageKey())); } catch { return null; }
}
let creating = false;
export async function create(body) {
  const key = storageKey();
  const token = auth.getToken();
  const payload = JSON.stringify(body);
  const saved = localStorage.getItem(key);
  if (creating || (saved && saved !== payload)) throw Error('Resolve your previous request first.');
  localStorage.setItem(key,payload);
  creating = true;
  try {
    const booking = (await api.post(root,body)).data?.data?.booking;
    if (!validId(booking?.id) || booking.booking_type !== 'SHARED' || booking.pod_id !== body.podId
      || Date.parse(booking.start_time) !== Date.parse(body.startTime) || token !== auth.getToken()) throw Error('Unverified booking');
    localStorage.removeItem(key);
    return booking.id;
  } catch (error) {
    if ([400,403,404,409,410,422,429].includes(error.response?.status) && token === auth.getToken()) localStorage.removeItem(key);
    throw error;
  } finally { creating = false; }
}
