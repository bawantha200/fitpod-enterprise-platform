const tones = {
  green: 'bg-adm-green-bg text-adm-green',
  amber: 'bg-adm-amber-bg text-adm-orange',
  red: 'bg-adm-red-bg text-adm-red',
  grey: 'bg-adm-chip text-adm-muted',
  lime: 'bg-adm-lime/10 text-adm-lime',
  yellow: 'bg-yellow-400/10 text-yellow-300',
};

function StatusPill({ tone = 'green', children }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold ${tones[tone]}`}>
      ● {children}
    </span>
  );
}

export default StatusPill;
