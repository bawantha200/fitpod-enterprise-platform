import { Navigate, useLocation } from 'react-router-dom';

export default function StaffRedirect({ to }) {
  const { search, hash } = useLocation();
  return <Navigate replace to={{ pathname: to, search, hash }} />;
}
