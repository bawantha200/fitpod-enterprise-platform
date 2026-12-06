import apiClient from './api/apiClient';

const ROOT = '/group-bookings';
const responseListeners = new Set();
const bookingPath = (id) => `${ROOT}/${encodeURIComponent(id)}`;

const read = async (path, signal, params) => (await apiClient.get(path, { signal, params })).data.data;

export const getBookingFriends = async (signal) => {
  const friends = await read(`${ROOT}/friends`, signal);
  if (!Array.isArray(friends) || friends.some((friend) => !friend || typeof friend.id !== 'string' || !friend.id)) {
    throw new Error('The booking service returned an invalid friends list.');
  }
  return friends;
};
export const getReceivedInvitations = (signal) => read(`${ROOT}/invitations`, signal);
export const getGroupCapabilities = async (signal) => {
  const result = await read(`${ROOT}/capabilities`, signal);
  if (typeof result?.twoRounds !== 'boolean') throw new Error('Invalid Group Booking capabilities.');
  return result;
};
export const getFriendWalletEligibility = async (params, signal) => {
  const quote = (await apiClient.post(`${ROOT}/friends/eligibility`, params, { signal })).data.data;
  if (!Array.isArray(quote?.friends) || quote.friends.some((friend) => typeof friend?.id !== 'string' || typeof friend.available !== 'boolean')
    || !Number.isSafeInteger(quote.totalCents) || !Number.isSafeInteger(quote.organizerShareCents)
    || typeof quote.organizerAvailable !== 'boolean' || typeof quote.requestKey !== 'string') {
    throw new Error('Invalid wallet eligibility quote.');
  }
  return quote;
};
export const getGroupInvitationDetails = ({ invitationId, bookingId }, signal) => (
  read(invitationId ? `${ROOT}/invitations/${encodeURIComponent(invitationId)}` : bookingPath(bookingId), signal)
);
export const getGroupSlotAvailability = (params, signal) => read('/bookings/availability', signal, params);
export const getGroupBookingPod = async (podId, signal) => (
  (await read('/pods', signal)).find((pod) => pod.id === podId && pod.isAvailable)
);
export const createGroupInvitations = async (params) => (await apiClient.post(ROOT, params)).data.data;
export const cancelGroupBooking = async (bookingId) => (
  await apiClient.post(`${bookingPath(bookingId)}/cancel`)
).data.data;
export const subscribeToInvitationResponses = (listener) => {
  responseListeners.add(listener);
  return () => { responseListeners.delete(listener); };
};

export const cancelGroupInvitation = async (bookingId, invitationId) => (
  await apiClient.post(`${bookingPath(bookingId)}/invitations/${encodeURIComponent(invitationId)}/cancel`)
).data.data;

export const respondToGroupInvitation = async (bookingId, response, authorization) => {
  const result = (await apiClient.post(`${bookingPath(bookingId)}/invitations/respond`, { response, ...authorization })).data.data;
  for (const listener of responseListeners) listener({ bookingId, response, round: authorization?.round, groupState: result.groupState || result.phase });
  return result;
};
