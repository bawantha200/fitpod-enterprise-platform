import { matchesWalkInResponse } from './walkInConfirmation.js';
import { createCafeOrderApi } from '../../../../shared/services/cafe/cafeOrderApi.js';
import { staffRequest } from '../../../auth/staffApi.js';

/** Adapt the shared Café DTO API to the operational Staff cookie transport. */
export function createCafeStaffOrderApi(request = staffRequest, staffId) {
  const sharedApi = createCafeOrderApi(async ({ path, method = 'GET', data, params, signal }) => {
    if (!path.startsWith('/staff/')) throw new Error('Unsupported operational Staff Café endpoint.');
    const staffPath = `/cafe/${path.slice('/staff/'.length)}`;
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params || {})) {
      if (value !== undefined && value !== null && value !== '') query.set(key, String(value));
    }
    const suffix = query.size ? `?${query.toString()}` : '';
    const result = await request(`${staffPath}${suffix}`, { method, body: data, signal });
    if (staffPath === '/cafe/orders/walk-in' && method === 'POST' &&
        !matchesWalkInResponse(result, data, staffId)) {
      throw new Error('Invalid walk-in order confirmation.');
    }
    return { data: { success: true, data: result } };
  });

  return {
    listStaffOrders: sharedApi.listStaffOrders,
    getStaffOrder: sharedApi.getStaffOrder,
    createWalkInOrder: sharedApi.createWalkInOrder,
    updateStaffOrderStatus: sharedApi.updateStaffOrderStatus,
  };
}

const cafeStaffOrderApi = createCafeStaffOrderApi();
export default cafeStaffOrderApi;
