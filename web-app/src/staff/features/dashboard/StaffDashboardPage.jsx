import { Link } from 'react-router-dom';
import { getStaffNavigation } from '../../staffMenu';
import { useStaffSession } from '../../auth/staffSessionContext';

export default function StaffDashboardPage() {
  const { session } = useStaffSession();
  const groups = getStaffNavigation(session.permissions);
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Staff Dashboard</h1>
      {groups.length === 0 && <p className="text-adm-muted">No operational access. Your profile is still available.</p>}
      {groups.map(group => (
        <section key={group.id} className="space-y-3">
          <h2 className="text-sm font-semibold">{group.label}</h2>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {group.features.map(({ id, path, label, icon: Icon }) => (
              <Link key={id} to={path} className="flex min-h-14 items-center gap-3 rounded-xl border border-adm-line bg-adm-card p-3 text-sm hover:border-adm-lime focus-visible:outline-2 focus-visible:outline-adm-lime">
                <Icon size={18} aria-hidden="true" className="shrink-0 text-adm-lime" />{label}
              </Link>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
