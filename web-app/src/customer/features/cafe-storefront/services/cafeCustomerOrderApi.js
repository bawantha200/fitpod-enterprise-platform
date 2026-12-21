import apiClient from '../../../../shared/services/api/apiClient.js';
import { createCafeOrderApi } from '../../../../shared/services/cafe/cafeOrderApi.js';

/** Reuses the central Customer API client and its existing authenticated session. */
export const createCafeCustomerOrderApi = (request) => createCafeOrderApi(request);

const cafeCustomerOrderApi = createCafeCustomerOrderApi(({ path, method, params, data, signal }) =>
  apiClient.request({ url: `/cafe${path}`, method, params, data, signal }));

export default cafeCustomerOrderApi;
