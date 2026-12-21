import { Outlet } from 'react-router-dom';
import CustomerFloatingActions from '../components/CustomerFloatingActions';

const WebsiteLayout = () => (
  <>
    <div className="pb-16">
      <Outlet />
    </div>
    <CustomerFloatingActions />
  </>
);

export default WebsiteLayout;
