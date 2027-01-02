
import { Link } from 'react-router-dom';
import { useAdminSession } from '../../../../auth/adminSessionContext';
import { canReadWallets } from '../../../wallet-management/walletApi';
import AdminDialog from '../../../../../shared/components/Dialog';
import AdminScrollRegion from '../../../../components/AdminScrollRegion';
import useUserManagement from '../../viewmodels/useUserManagement';
import { roleAccess } from '../../models/userManagementModel';
import StatusPill from '../../../../components/StatusPill';

export default function UserManagementPage() {
  const { snapshot } = useAdminSession();
  const {
    paginatedCustomers,
    filteredCustomers,
    selectedCustomer,

    search,
    statusFilter,
    roleFilter,
    currentPage,
    totalPages,
    startIndex,

    roleOptions,
    showInviteModal,

    updateSearch,
    updateStatusFilter,
    updateRoleFilter,

    selectCustomer,
    toggleCustomerStatus,
    updateCustomerRole,

    setCurrentPage,
    setShowInviteModal,
  } = useUserManagement();

  const activeCount = filteredCustomers.length;

  return (
    <div className="min-h-full space-y-5 text-white">

      {/* Page Heading */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">
            People behind the progress.
          </h1>

          <p className="text-xs text-adm-muted">
            Manage customers, account access and operational roles.
            {' '}{activeCount} customers displayed.
          </p>
        </div>

        <button
          onClick={() => setShowInviteModal(true)}
          className="w-full rounded-lg border border-adm-line bg-adm-chip px-4 py-3 text-sm font-semibold hover:bg-adm-line sm:w-auto"
        >
          + Invite staff member
        </button>
      </div>

      {/* Search and Filters */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">

        <div className="min-w-0 sm:col-span-2 md:col-span-1">
          <label className="mb-2 block text-xs text-adm-muted">
            Search
          </label>

          <input
            type="text"
            value={search}
            onChange={(e) => updateSearch(e.target.value)}
            placeholder="Search name, email or phone"
            className="w-full rounded-lg border border-adm-line bg-adm-chip px-3 py-3 text-sm text-white outline-none focus:border-adm-lime"
          />
        </div>

        <div>
          <label className="mb-2 block text-xs text-adm-muted">
            Filter by status
          </label>

          <select
            value={statusFilter}
            onChange={(e) => updateStatusFilter(e.target.value)}
            className="w-full rounded-lg border border-adm-line bg-adm-chip px-3 py-3 text-sm text-white outline-none"
          >
            <option value="All">All account statuses</option>
            <option value="Active">Active</option>
            <option value="Deactivated">Deactivated</option>
          </select>
        </div>

        <div>
          <label className="mb-2 block text-xs text-adm-muted">
            Filter by role
          </label>

          <select
            value={roleFilter}
            onChange={(e) => updateRoleFilter(e.target.value)}
            className="w-full rounded-lg border border-adm-line bg-adm-chip px-3 py-3 text-sm text-white outline-none"
          >
            <option value="All">All roles</option>

            {roleOptions.map((role) => (
              <option key={role} value={role}>
                {role}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Main Content */}
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1.8fr)_minmax(280px,0.8fr)]">

        {/* Left Section */}
        <div className="min-w-0 space-y-4">

          {/* Customer Directory */}
          <div className="rounded-xl border border-adm-line bg-adm-card p-4">

            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-semibold">
                Customer directory
              </h2>

              <span className="text-xs text-adm-muted">
                {filteredCustomers.length} customers
              </span>
            </div>

            <AdminScrollRegion label="Customer directory table">

              <table className="w-full min-w-[650px] text-left text-xs">

                <thead className="bg-adm-chip text-adm-muted">
                  <tr>
                    <th className="rounded-l-lg px-3 py-3">Customer</th>
                    <th className="px-3 py-3">Contact</th>
                    <th className="px-3 py-3">Registered</th>
                    <th className="px-3 py-3">Status</th>
                    <th className="rounded-r-lg px-3 py-3">Action</th>
                  </tr>
                </thead>

                <tbody>
                  {paginatedCustomers.map((customer) => (
                    <tr
                      key={customer.id}
                      className={`border-b border-adm-line ${
                        selectedCustomer?.id === customer.id
                          ? 'bg-adm-chip/60'
                          : ''
                      }`}
                    >
                      <td className="px-3 py-4">
                        <p className="font-semibold text-white">
                          {customer.name}
                        </p>
                        <p className="mt-1 text-adm-muted">
                          {customer.role}
                        </p>
                      </td>

                      <td className="px-3 py-4 text-adm-muted">
                        <p>{customer.email}</p>
                        <p className="mt-1">{customer.phone}</p>
                      </td>

                      <td className="px-3 py-4 text-adm-muted">
                        {customer.registered}
                      </td>

                      <td className="px-3 py-4">
                        <StatusPill
                          tone={
                            customer.status === 'Active'
                              ? 'green'
                              : 'red'
                          }
                        >
                          {customer.status}
                        </StatusPill>
                      </td>

                      <td className="px-3 py-4">
                        <button
                          onClick={() => selectCustomer(customer.id)}
                          className="font-medium text-adm-lime hover:underline"
                        >
                          View profile ↗
                        </button>
                      </td>
                    </tr>
                  ))}

                  {paginatedCustomers.length === 0 && (
                    <tr>
                      <td
                        colSpan="5"
                        className="py-8 text-center text-adm-muted"
                      >
                        No customers found.
                      </td>
                    </tr>
                  )}
                </tbody>

              </table>
            </AdminScrollRegion>

            {/* Pagination */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">

              <p className="text-xs text-adm-muted">
                Showing {filteredCustomers.length === 0 ? 0 : startIndex + 1}
                {'–'}
                {Math.min(startIndex + paginatedCustomers.length, filteredCustomers.length)}
                {' '}of {filteredCustomers.length} customers
              </p>

              <div className="flex items-center gap-2">

                <button
                  disabled={currentPage === 1}
                  onClick={() => setCurrentPage(currentPage - 1)}
                  className="rounded-lg border border-adm-line bg-adm-chip px-3 py-2 text-xs disabled:opacity-40"
                >
                  Previous
                </button>

                <span className="rounded-lg bg-adm-lime px-3 py-2 text-xs font-bold text-black">
                  {currentPage}
                </span>

                <button
                  disabled={currentPage >= totalPages}
                  onClick={() => setCurrentPage(currentPage + 1)}
                  className="rounded-lg border border-adm-line bg-adm-chip px-3 py-2 text-xs disabled:opacity-40"
                >
                  Next
                </button>

              </div>
            </div>
          </div>

          {/* Role Access */}
          <div className="rounded-xl border border-adm-line bg-adm-card p-4">

            <h2 className="mb-4 text-base font-semibold">
              Role access
            </h2>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              {roleAccess.map((item) => (
                <div key={item.role}>
                  <h3 className="text-sm font-semibold">
                    {item.role}
                  </h3>

                  <p className="mt-1 text-xs text-adm-muted">
                    {item.description}
                  </p>
                </div>
              ))}
            </div>
          </div>

        </div>

        {/* Right Section - Customer Profile */}
        <div className="min-w-0 rounded-xl border border-adm-line bg-adm-card p-4">

          <div className="mb-5 flex items-center justify-between">
            <h2 className="text-base font-semibold">
              Customer profile
            </h2>

            <span className="text-xs text-adm-muted">
              Selected
            </span>
          </div>

          {selectedCustomer ? (
            <>
              {/* Customer Details */}
              <div className="mb-5 flex items-center gap-3">

                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#20301A] text-lg font-bold text-adm-lime">
                  {selectedCustomer.name
                    .split(' ')
                    .map((word) => word[0])
                    .join('')}
                </div>

                <div>
                  <h3 className="font-semibold">
                    {selectedCustomer.name}
                  </h3>

                  <div className="mt-1">
                    <StatusPill
                      tone={
                        selectedCustomer.status === 'Active'
                          ? 'green'
                          : 'red'
                      }
                    >
                      {selectedCustomer.status}
                    </StatusPill>
                  </div>
                </div>
              </div>

              {/* Profile Information */}
              <div className="space-y-4 text-xs">

                <div className="flex justify-between gap-3">
                  <span className="text-adm-muted">Customer ID</span>
                  <span>{selectedCustomer.id}</span>
                </div>

                <div className="flex justify-between gap-3">
                  <span className="text-adm-muted">Total bookings</span>
                  <span>{selectedCustomer.bookings}</span>
                </div>

                {canReadWallets(snapshot.user) && (
                  <Link className="text-adm-lime underline" to="/admin/wallets">
                    Search verified customer wallets
                  </Link>
                )}

                <div>
                  <label className="mb-2 block text-adm-muted">
                    Assigned role
                  </label>

                  <select
                    value={selectedCustomer.role}
                    onChange={(e) =>
                      updateCustomerRole(
                        selectedCustomer.id,
                        e.target.value
                      )
                    }
                    className="w-full rounded-lg border border-adm-line bg-adm-chip px-3 py-3 text-white outline-none"
                  >
                    {roleOptions.map((role) => (
                      <option key={role} value={role}>
                        {role}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="border-t border-adm-line pt-4">

                  <h3 className="mb-3 font-semibold">
                    Booking history
                  </h3>

                  <div className="space-y-3">
                    {selectedCustomer.history.map((booking) => (
                      <div
                        key={booking.id}
                        className="flex flex-wrap justify-between gap-2 text-adm-muted"
                      >
                        <span>
                          {booking.id} · {booking.date}
                        </span>

                        <span>{booking.status}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <button
                  onClick={() =>
                    alert('Full booking history will be connected later.')
                  }
                  className="w-full rounded-lg border border-adm-line bg-adm-chip px-4 py-3 font-semibold text-white hover:bg-adm-line"
                >
                  View full booking history
                </button>

                <button
                  onClick={() =>
                    toggleCustomerStatus(selectedCustomer.id)
                  }
                  className={`w-full rounded-lg px-4 py-3 font-semibold ${
                    selectedCustomer.status === 'Active'
                      ? 'bg-[#341C20] text-[#FF646B] hover:bg-[#482329]'
                      : 'bg-[#20301A] text-adm-green hover:bg-[#2b4022]'
                  }`}
                >
                  {selectedCustomer.status === 'Active'
                    ? 'Deactivate account'
                    : 'Activate account'}
                </button>

                <div className="rounded-lg bg-adm-chip p-3 text-xs text-adm-muted">
                  <p className="mb-1 font-semibold">
                    Account changes are audited
                  </p>

                  Deactivation blocks new bookings but does not erase
                  payment history.
                </div>

              </div>
            </>
          ) : (
            <p className="text-sm text-adm-muted">
              Select a customer to view their profile.
            </p>
          )}
        </div>
      </div>

      {/* Invite Staff Modal */}
      {showInviteModal && (
        <AdminDialog labelledBy="invite-staff-title" onDismiss={() => setShowInviteModal(false)}>

          <div className="w-full max-w-md rounded-xl border border-adm-line bg-adm-card p-6">

            <div className="mb-5 flex items-center justify-between">
              <h2 id="invite-staff-title" className="text-lg font-semibold">
                Invite staff member
              </h2>

              <button
                onClick={() => setShowInviteModal(false)}
                type="button"
                aria-label="Close staff invitation"
                className="size-11 shrink-0 rounded-lg text-xl text-adm-muted hover:text-white focus-visible:outline-2 focus-visible:outline-adm-lime"
              >
                ×
              </button>
            </div>

            <p className="mb-5 text-sm text-adm-muted">
              Staff invitation functionality will be connected to the
              backend later.
            </p>

            <button
              onClick={() => setShowInviteModal(false)}
              className="w-full rounded-lg bg-adm-lime px-4 py-3 font-semibold text-black"
            >
              Close
            </button>

          </div>
        </AdminDialog>
      )}

    </div>
  );
}
