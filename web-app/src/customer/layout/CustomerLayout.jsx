import { Outlet } from 'react-router-dom';
import CustomerFloatingActions from '../components/CustomerFloatingActions';

const CustomerLayout = () => (
  <>
    <div className="pb-16">
      <Outlet />
    </div>
    <CustomerFloatingActions />
  </>
);

export default CustomerLayout;
