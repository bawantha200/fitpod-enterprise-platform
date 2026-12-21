import { Navigate } from 'react-router-dom';

/** Keep the existing public /cafe route pointed at the live Café storefront. */
export default function CafePage() {
  return <Navigate to="/cafe-order" replace />;
}
