import { useMemo } from 'react';
import { useAdminSession } from '../../../auth/adminSessionContext';
import { createAdminBookingApi } from '../../booking-management/services/adminBookingApi';
import useBookingResource from '../../booking-management/viewmodels/useBookingResource';

function useDashboard() {
  const { session } = useAdminSession();
  const api = useMemo(() => createAdminBookingApi(session.request), [session]);
  return useBookingResource(api.summary, {});
}

export default useDashboard;
