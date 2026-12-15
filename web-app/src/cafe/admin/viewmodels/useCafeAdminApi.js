import { useMemo } from 'react';
import { useAdminSession } from '../../../admin/viewmodels/adminSessionContext.js';
import { createCafeAdminApi } from '../services/cafeAdminApi.js';

/** Build a Café API facade over the active shared Admin session. */
export default function useCafeAdminApi() {
  const { session } = useAdminSession();
  return useMemo(() => createCafeAdminApi((options) =>
    session.request({ ...options, namespace: 'cafe' })), [session]);
}
