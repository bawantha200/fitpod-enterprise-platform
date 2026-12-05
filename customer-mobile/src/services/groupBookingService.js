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
export const getFriendWalletEligibility = async (params, signal) => (
  await apiClient.post(`${ROOT}/friends/eligibility`, params, { signal })
).data.data;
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

export const respondToGroupInvitation = async (bookingId, response) => {
  const result = (await apiClient.post(`${bookingPath(bookingId)}/invitations/respond`, { response })).data.data;
  for (const listener of responseListeners) listener({ bookingId, response, groupState: result.groupState });
  return result;
};
