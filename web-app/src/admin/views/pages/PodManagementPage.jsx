
import usePodManagement from '../../viewmodels/usePodManagement';

const statusStyles = {
  operational: 'bg-[#20301A] text-[#52D98B]',
  maintenance: 'bg-[#352A1C] text-[#FFAF55]',
  inactive: 'bg-neutral-800 text-neutral-400',
};

function PodManagementPage() {
  const {
    pods,
    formData,
    handleChange,
    savePodDetails,
    updatePricing,
  } = usePodManagement();

  const pod = pods[0];

  return (
    <div className="w-full text-white">

      {/* Page Heading */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-7">

        <div>
          <h2 className="text-3xl font-bold">
            One pod. Perfectly managed.
          </h2>

          <p className="text-sm text-neutral-400 mt-2">
            Configure your only physical fitness pod, equipment,
            pricing and operational status.
          </p>
        </div>

        <div className="bg-[#20301A] text-[#52D98B] px-3 py-2 rounded-md text-xs font-semibold">
          ● 1 physical pod · Operational
        </div>

      </div>

      {/* Main Content */}
      <div className="grid grid-cols-1 lg:grid-cols-[375px_1fr] gap-5">

        {/* LEFT COLUMN */}
        <div className="space-y-5">

          {/* Pod Information Card */}
          <div className="bg-[#171717] border border-[#303030] rounded-xl p-5 space-y-4">

            <div className="flex justify-between items-center">
              <h3 className="text-base font-semibold">
                {pod.name}
              </h3>

              <span className="text-xs text-neutral-400">
                {pod.id}
              </span>
            </div>

            {/* Pod Image */}
            <div className="h-48 w-full rounded-lg bg-[#202020] overflow-hidden">
              <img
                src="https://placehold.co/600x350"
                alt="FitPod Colombo"
                className="w-full h-full object-cover"
              />
            </div>

            {/* Pod Details */}
            <div className="space-y-4 text-sm">

              <div className="flex justify-between">
                <span className="text-neutral-400">Location</span>
                <span>{pod.location}</span>
              </div>

              <div className="flex justify-between">
                <span className="text-neutral-400">Capacity</span>
                <span>{pod.capacity} people maximum</span>
              </div>

              <div className="flex justify-between">
                <span className="text-neutral-400">Rate</span>
                <span>
                  LKR {pod.hourlyRate.toLocaleString()} / hour
                </span>
              </div>

              <div className="flex justify-between">
                <span className="text-neutral-400">
                  Operating hours
                </span>
                <span>{pod.operatingHours}</span>
              </div>

            </div>

            {/* Status */}
            <div>
              <span
                className={`inline-block px-3 py-1 rounded-md text-xs font-semibold capitalize ${
                  statusStyles[pod.status]
                }`}
              >
                ● {pod.status}
              </span>
            </div>

            <p className="text-xs text-neutral-400">
              Door controller: {pod.doorController}
              <br />
              Simulated connection. Last inspected {pod.lastInspected}.
            </p>

          </div>

          {/* Maintenance Schedule */}
          <div className="bg-[#171717] border border-[#303030] rounded-xl p-5 space-y-4">

            <h3 className="text-base font-semibold">
              Maintenance schedule
            </h3>

            <p className="text-sm">
              Next service · {pod.maintenance.date},
              {' '}{pod.maintenance.time}
            </p>

            <p className="text-xs text-neutral-400">
              {pod.maintenance.description}
              {' '}This period is blocked from new bookings.
            </p>

            <button
              type="button"
              onClick={() =>
                alert('Maintenance management will be implemented next.')
              }
              className="w-full bg-[#202020] border border-[#303030] hover:bg-neutral-800 rounded-lg py-3 text-sm font-semibold"
            >
              Manage maintenance
            </button>

          </div>

        </div>

        {/* RIGHT COLUMN */}
        <div className="space-y-5">

          {/* Edit Pod Information */}
          <div className="bg-[#171717] border border-[#303030] rounded-xl p-5 space-y-5">

            <h3 className="text-base font-semibold">
              Edit pod information
            </h3>

            {/* Pod Name and Capacity */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">

              <div>
                <label className="block text-xs text-neutral-400 mb-2">
                  Pod name
                </label>

                <input
                  type="text"
                  name="name"
                  value={formData.name}
                  onChange={handleChange}
                  className="w-full bg-[#202020] border border-[#303030] rounded-lg px-3 py-3 text-sm outline-none focus:border-[#B6FF00]"
                />
              </div>

              <div>
                <label className="block text-xs text-neutral-400 mb-2">
                  Maximum capacity
                </label>

                <input
                  type="number"
                  name="capacity"
                  min="1"
                  value={formData.capacity}
                  onChange={handleChange}
                  className="w-full bg-[#202020] border border-[#303030] rounded-lg px-3 py-3 text-sm outline-none focus:border-[#B6FF00]"
                />
              </div>

            </div>

            {/* Description */}
            <div>
              <label className="block text-xs text-neutral-400 mb-2">
                Description
              </label>

              <textarea
                name="description"
                value={formData.description}
                onChange={handleChange}
                rows="2"
                className="w-full bg-[#202020] border border-[#303030] rounded-lg px-3 py-3 text-sm outline-none focus:border-[#B6FF00] resize-none"
              />
            </div>

            {/* Equipment */}
            <div>
              <label className="block text-xs text-neutral-400 mb-2">
                Equipment
              </label>

              <textarea
                name="equipment"
                value={formData.equipment}
                onChange={handleChange}
                rows="2"
                className="w-full bg-[#202020] border border-[#303030] rounded-lg px-3 py-3 text-sm outline-none focus:border-[#B6FF00] resize-none"
              />
            </div>

            {/* Pricing and Status */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">

              <div>
                <label className="block text-xs text-neutral-400 mb-2">
                  Hourly rental (LKR)
                </label>

                <input
                  type="number"
                  name="hourlyRate"
                  min="0"
                  value={formData.hourlyRate}
                  onChange={handleChange}
                  className="w-full bg-[#202020] border border-[#303030] rounded-lg px-3 py-3 text-sm outline-none focus:border-[#B6FF00]"
                />

                <p className="text-xs text-neutral-500 mt-2">
                  90 minutes = LKR{' '}
                  {(Number(formData.hourlyRate) * 1.5).toLocaleString()}
                </p>
              </div>

              <div>
                <label className="block text-xs text-neutral-400 mb-2">
                  Status
                </label>

                <select
                  name="status"
                  value={formData.status}
                  onChange={handleChange}
                  className="w-full bg-[#202020] border border-[#303030] rounded-lg px-3 py-3 text-sm outline-none focus:border-[#B6FF00]"
                >
                  <option value="operational">Operational</option>
                  <option value="maintenance">Maintenance</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>

            </div>

            {/* Action Buttons */}
            <div className="flex flex-wrap gap-3">

              <button
                type="button"
                onClick={savePodDetails}
                className="bg-[#B6FF00] hover:bg-[#a4e600] text-black px-5 py-3 rounded-lg text-sm font-semibold"
              >
                ✓ Save pod details
              </button>

              <button
                type="button"
                onClick={updatePricing}
                className="bg-[#202020] border border-[#303030] hover:bg-neutral-800 text-white px-5 py-3 rounded-lg text-sm font-semibold"
              >
                Update pricing
              </button>

            </div>

          </div>

          {/* Maintenance State */}
          <div className="bg-[#171717] border border-[#303030] rounded-xl p-5 space-y-5">

            <div className="flex justify-between items-center">
              <h3 className="text-base font-semibold">
                Maintenance state
              </h3>

              <span className="text-xs text-neutral-400">
                Preview
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4">

              <div className="flex-1">
                <h4 className="text-sm font-semibold">
                  Pause new bookings
                </h4>

                <p className="text-xs text-neutral-400 mt-2">
                  Existing reservations must be reviewed before
                  maintenance begins.
                </p>
              </div>

              <button
                type="button"
                onClick={() =>
                  alert('Downtime scheduling will be implemented next.')
                }
                className="bg-[#202020] border border-[#303030] hover:bg-neutral-800 rounded-lg px-4 py-3 text-sm font-semibold"
              >
                Schedule downtime
              </button>

            </div>

            {/* Maintenance Notice */}
            <div className="bg-[#352A1C] border border-[#59401F] rounded-lg p-4">

              <p className="text-sm text-[#FFAF55] font-semibold">
                Scheduled maintenance · {pod.maintenance.date},
                {' '}{pod.maintenance.time}
              </p>

              <p className="text-xs text-neutral-400 mt-2">
                The pod will show as unavailable only during this
                interval. Customers cannot book overlapping sessions.
              </p>

            </div>

          </div>

        </div>

      </div>

    </div>
  );
}

export default PodManagementPage;
