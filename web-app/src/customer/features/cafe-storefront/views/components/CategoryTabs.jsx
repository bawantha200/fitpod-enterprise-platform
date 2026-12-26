/**
 * CategoryTabs.jsx  (View component)
 * The pill-shaped tab strip under the title (All, Smoothies, Bowls,
 * Coffee). The tabs share the width; if there are too many for the
 * screen the strip scrolls sideways.
 */
export default function CategoryTabs({ tabs, selectedId, onSelect, premium = false }) {
  return (
    <div role="group" aria-label="Menu categories" className={`flex overflow-x-auto p-1 ${premium ? 'gap-2' : 'rounded-2xl border border-[#303030] bg-[#171717]'}`}>
      {tabs.map((tab) => {
        const selected = tab.id === selectedId;
        return (
          <button
            key={tab.id}
            type="button"
            aria-pressed={selected}
            aria-label={`${tab.name} category`}
            onClick={() => onSelect(tab.id)}
            className={`flex-1 whitespace-nowrap px-4 py-3 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b6ff00] ${premium ? 'rounded-lg border' : 'rounded-xl'} ${
              selected ? (premium ? 'border-[#b6ff00] bg-[#b6ff00] text-black' : 'bg-[#b6ff00] text-black') : (premium ? 'border-white/10 bg-[#181b19] text-white/65 hover:border-white/25 hover:text-white' : 'text-[#a0a0a0] hover:text-white')
            }`}
          >
            {tab.name}
          </button>
        );
      })}
    </div>
  );
}
