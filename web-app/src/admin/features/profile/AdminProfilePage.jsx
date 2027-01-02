import { useOutletContext } from 'react-router-dom';
import PortalAccountPage from '../../../shared/components/PortalAccountPage';
import { useAdminSession } from '../../auth/adminSessionContext';

export default function AdminProfilePage() {
  const { snapshot: { user } } = useAdminSession();
  const changePassword = useOutletContext();
  return <PortalAccountPage user={user} fields={[]} changePassword={changePassword} />;
}
