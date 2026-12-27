import apiClient from './api/apiClient';
import { getStoredAuthToken } from './authSessionService';

const request = async (method, path, data, params) => {
  const token = await getStoredAuthToken();
  if (!token) throw new Error('Please sign in again to manage friends.');
  const response = await apiClient.request({
    method,
    url: `/friends${path}`,
    data,
    params,
    headers: { Authorization: `Bearer ${token}` },
  });
  return response.data.data;
};

export default {
  search: query => request('get', '/search', undefined, { query }),
  received: () => request('get', '/received'),
  sent: () => request('get', '/sent'),
  friends: () => request('get', ''),
  send: customerId => request('post', `/request/${customerId}`),
  accept: requestId => request('put', `/${requestId}/accept`),
  reject: requestId => request('put', `/${requestId}/reject`),
  cancel: requestId => request('delete', `/${requestId}/cancel`),
  remove: requestId => request('delete', `/${requestId}/remove`),
};
