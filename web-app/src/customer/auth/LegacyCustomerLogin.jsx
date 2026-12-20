import { Navigate, useLocation } from 'react-router-dom';

export default function LegacyCustomerLogin() {
  const { search, hash } = useLocation();
  return <Navigate to={{ pathname: '/login', search, hash }} replace />;
}
