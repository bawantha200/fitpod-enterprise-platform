import { useMemo } from 'react';
import { useAdminSession } from '../../../auth/adminSessionContext.js';
import { createCafeOrderApi } from '../../../../shared/services/cafe/cafeOrderApi.js';

export const createAdminCafeOrderApi = (session) => createCafeOrderApi((options) =>
  session.request({ ...options, namespace: 'cafe' }));

/** Use the shared in-memory Admin session for Café-namespaced requests. */
export default function useCafeOrderApi() {
  const { session } = useAdminSession();
  return useMemo(() => createAdminCafeOrderApi(session), [session]);
}
