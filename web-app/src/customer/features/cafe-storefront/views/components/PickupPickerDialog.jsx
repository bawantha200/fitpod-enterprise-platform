/**
 * PickupPickerDialog.jsx  (View component)
 * The pickup times (every 15 minutes), grouped under "Today" and
 * "Tomorrow". Clicking a time chooses it.
 */
import CustomerDialog from './CustomerDialog';

export default function PickupPickerDialog({ slots, selectedIso, onSelect, onClose }) {
  // Group the slots by day word, keeping their order.
  const groups = [];
  slots.forEach((slot) => {
    const last = groups[groups.length - 1];
    if (last && last.dayWord === slot.dayWord) last.slots.push(slot);
    else groups.push({ dayWord: slot.dayWord, slots: [slot] });
  });

  return (
    <CustomerDialog title="Choose pickup time" onClose={onClose}>
      <p className="-mt-2 mb-4 text-xs text-[#a0a0a0]">FitPod Cafe counter · every 15 minutes</p>
      {slots.length === 0 ? (
        <p className="text-sm text-[#a0a0a0]">No pickup times are available right now. Try again when the cafe opens.</p>
      ) : (
        groups.map((group) => (
          <div key={group.dayWord} className="mb-4">
            <h3 className="mb-2 text-sm font-semibold">{group.dayWord}</h3>
            <div className="grid grid-cols-3 gap-2">
              {group.slots.map((slot) => {
                const selected = slot.iso === selectedIso;
                return (
                  <button
                    key={slot.iso}
                    type="button"
                    aria-pressed={selected}
                    aria-label={`${slot.dayWord} ${slot.clock}`}
                    onClick={() => onSelect(slot.iso)}
                    className={`rounded-lg border py-3 text-xs font-semibold transition focus-visible:outline-2 focus-visible:outline-[#b6ff00] ${
                      selected ? 'border-[#b6ff00] bg-[#b6ff00] text-black' : 'border-[#303030] bg-[#222222] text-white hover:border-[#b6ff00]'
                    }`}
                  >
                    {slot.clock}
                  </button>
                );
              })}
            </div>
          </div>
        ))
      )}
    </CustomerDialog>
  );
}
