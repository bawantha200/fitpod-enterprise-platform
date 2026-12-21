import { useStaffSession } from '../../auth/staffSessionContext';

export default function StaffProfilePage() {
  const { session } = useStaffSession();
  return (
    <section className="max-w-lg space-y-4">
      <h1 className="text-2xl font-bold">My Profile</h1>
      <dl className="space-y-2 rounded-xl border border-adm-line bg-adm-card p-4">
        <dt className="text-sm text-adm-muted">Name</dt><dd>{session.name}</dd>
        <dt className="text-sm text-adm-muted">Employee code</dt><dd>{session.employeeCode || 'Unavailable'}</dd>
      </dl>
    </section>
  );
}
