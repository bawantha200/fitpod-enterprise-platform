import { Navigate, useLocation } from 'react-router-dom';

export default function LegacyAvailabilityRedirect() {
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  params.set('view', 'schedule');
  return <Navigate replace to={{ pathname: '/admin/bookings', search: params.toString() }} />;
}
