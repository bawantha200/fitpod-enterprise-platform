import usePodManagement from '../../viewmodels/usePodManagement';

const statusStyles = {
  operational: 'bg-green-950 text-green-400',
  maintenance: 'bg-amber-950 text-amber-400',
  inactive: 'bg-neutral-800 text-neutral-400',
};

function PodManagementPage() {
  const { pods } = usePodManagement();

  return (
    <div>
      <h2 className="text-2xl font-bold">One pod. Perfectly managed.</h2>
      <p className="mt-1 text-sm text-neutral-400">
        Configure your pods, equipment, pricing and operational status.
      </p>

      <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {pods.map((pod) => (
          <div
            key={pod.id}
            className="rounded-xl border border-neutral-800 bg-neutral-900 p-5"
          >
            <div className="flex items-start justify-between gap-2">
              <h3 className="font-semibold">{pod.name}</h3>
              <span
                className={`rounded-md px-2.5 py-1 text-xs font-medium ${statusStyles[pod.status]}`}
              >
                {pod.status}
              </span>
            </div>
            <p className="mt-1 text-xs text-neutral-500">{pod.id}</p>

            <p className="mt-3 text-sm text-neutral-300">{pod.description}</p>

            <dl className="mt-4 space-y-1 text-sm">
              <div className="flex justify-between">
                <dt className="text-neutral-400">Location</dt>
                <dd>{pod.location}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-neutral-400">Capacity</dt>
                <dd>{pod.capacity} people</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-neutral-400">Rate</dt>
                <dd>LKR {pod.hourlyRate.toLocaleString()} / hour</dd>
              </div>
            </dl>
          </div>
        ))}
      </div>
    </div>
  );
}

export default PodManagementPage;