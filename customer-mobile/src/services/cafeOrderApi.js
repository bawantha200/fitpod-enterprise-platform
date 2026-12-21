import apiClient from './api/apiClient';
import orderApiCore from './cafeOrderApi.cjs';

export const { createCafeOrderApi, mapCafeOrder } = orderApiCore;

const request = ({ path, method, data, params }) => apiClient({
  url: `/cafe${path}`,
  method,
  data,
  params,
});

export default createCafeOrderApi(request);
