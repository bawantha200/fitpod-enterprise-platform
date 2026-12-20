const noteColors = {
  good: 'text-adm-green',
  warn: 'text-adm-orange',
};

function StatCard({ label, value, note, tone = 'good' }) {
  return (
    <div className="min-w-0 rounded-xl border border-adm-line bg-adm-card p-3">

      <p className="text-[11px] text-adm-muted">
        {label}
      </p>

      <p className="mt-1 text-xl font-bold text-white">
        {value}
      </p>

      <p className={`mt-1 text-[10px] ${noteColors[tone]}`}>
        {note}
      </p>

    </div>
  );
}

export default StatCard;