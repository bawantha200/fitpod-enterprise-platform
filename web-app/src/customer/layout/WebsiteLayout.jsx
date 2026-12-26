import { Outlet, useMatch } from 'react-router-dom';
import CustomerFloatingActions from '../components/CustomerFloatingActions';
import CustomerLayout from './CustomerLayout';

const WebsiteLayout = () => {
  const cafe = useMatch('/cafe-order/*');
  const support = useMatch('/contact');
  const website = <>
    <div className="pb-16"><Outlet /></div>
    <CustomerFloatingActions />
  </>;
  return cafe || support ? <CustomerLayout guest={website} /> : website;
};

export default WebsiteLayout;
