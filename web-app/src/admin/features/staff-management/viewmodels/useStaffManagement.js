import { useEffect, useMemo, useState } from 'react';
import { useAdminSession } from '../../../auth/adminSessionContext';
import { createStaffManagementApi } from '../services/staffManagementApi';

export function useManagementApi() {
  const { session } = useAdminSession();
  return useMemo(() => createStaffManagementApi(session.request), [session]);
}

export function useManagementResource(api, path, params, revision) {
  const [result, setResult] = useState(null);
  const [failure, setFailure] = useState(null);
  const key = JSON.stringify({ path, params, revision });
  useEffect(() => {
    const { path: resource, params: query } = JSON.parse(key);
    if (!resource) return;
    const controller = new AbortController();
    api(resource, { params: query, signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) setResult({ key, data });
    }).catch(error => {
      if (!controller.signal.aborted) setFailure({ key, message: error.message });
    });
    return () => controller.abort();
  }, [api, key]);
  return { data: result?.key === key ? result.data : null,
    error: failure?.key === key && result?.key !== key ? failure.message : '' };
}
