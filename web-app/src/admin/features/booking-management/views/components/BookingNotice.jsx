export default function BookingNotice({ resource, label }) {
  if (resource.status === 'loading') return <p role="status" className="p-4 text-sm text-adm-muted">Loading {label}…</p>;
  if (resource.status !== 'error') return null;
  return (
    <div className="p-4 text-sm">
      <p role="alert">{resource.error?.status === 404 ? 'The requested ' + label + ' could not be found.' : 'Could not load ' + label + '.'}</p>
      <button type="button" onClick={resource.retry} className="mt-2 min-h-9 font-semibold text-adm-lime hover:underline focus-visible:outline-2 focus-visible:outline-adm-lime">
        Retry {label}
      </button>
    </div>
  );
}
