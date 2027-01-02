import { LockKeyhole, UserRound } from 'lucide-react';
import { AccountBadges } from './PortalAccountIdentity';
import { accountInitials } from './accountIdentityFormat';

const card = 'min-w-0 rounded-2xl border border-adm-line bg-adm-card p-4 sm:p-(--portal-card-padding)';

export default function PortalAccountPage({ user, fields, changePassword }) {
  return (
    <div className="portal-account portal-profile mx-auto max-w-5xl space-y-5">
      <h1 className="text-[28px] leading-tight font-bold tracking-tight">My Profile</h1>
      <header className={card + ' flex flex-wrap items-center gap-4 bg-linear-to-br from-adm-lime/10 to-transparent'}>
        <div aria-hidden="true" className="grid size-(--portal-avatar-size) shrink-0 place-items-center rounded-2xl border border-adm-lime/25 bg-adm-lime/10 text-2xl font-bold text-adm-lime">
          {accountInitials(user.name) || <UserRound size={28} />}
        </div>
        <div className="min-w-0 flex-1 basis-48 wrap-anywhere">
          <h2 className="text-xl font-semibold">{user.name}</h2>
          <p className="mt-1 text-sm text-adm-muted">{user.email}</p>
          <AccountBadges user={user} />
        </div>
      </header>
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <section className={card}>
          <h2 className="flex items-center gap-3 text-lg font-semibold">
            <UserRound aria-hidden="true" size={20} className="shrink-0 text-adm-lime" />
            Account Information
          </h2>
          <dl className="mt-4 grid gap-4 sm:grid-cols-2">
            {[['Full name', user.name], ['Email address', user.email], ...fields].map(([label, value]) => (
              <div key={label} className="min-w-0">
                <dt className="text-sm text-adm-muted">{label}</dt>
                <dd className="mt-1 wrap-anywhere font-medium">{value || <span className="text-adm-muted">Unavailable</span>}</dd>
              </div>
            ))}
          </dl>
        </section>
        <section className={card}>
          <h2 className="flex items-center gap-3 text-lg font-semibold">
            <LockKeyhole aria-hidden="true" size={20} className="shrink-0 text-adm-lime" />
            Account Security
          </h2>
          <div className="mt-4 space-y-3 border-t border-adm-line pt-4">
            <p className="text-sm text-adm-muted">{changePassword ? 'Update your password.' : 'Password changes are unavailable for this account.'}</p>
            <button type="button" disabled={!changePassword} aria-haspopup="dialog" onClick={changePassword ?? undefined}
              className="min-h-(--portal-button-height) w-full rounded-lg border border-adm-lime/30 bg-adm-lime/10 px-4 text-sm font-semibold text-adm-lime hover:bg-adm-lime/20 focus-visible:outline-2 focus-visible:outline-adm-lime disabled:opacity-60 sm:w-auto">
              Change Password
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
