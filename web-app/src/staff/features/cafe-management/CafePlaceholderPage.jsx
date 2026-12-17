export default function CafePlaceholderPage({ feature }) {
  return (
    <section className="max-w-2xl space-y-3">
      <h1 className="text-2xl font-bold">{feature.label}</h1>
      <div className="space-y-2 rounded-xl border border-adm-line bg-adm-card p-4">
        <p className="text-adm-muted">This feature is currently unavailable.</p>
      </div>
    </section>
  );
}
