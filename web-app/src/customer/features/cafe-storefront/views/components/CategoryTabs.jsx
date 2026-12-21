/**
 * CategoryTabs.jsx  (View component)
 * The pill-shaped tab strip under the title (All, Smoothies, Bowls,
 * Coffee). The tabs share the width; if there are too many for the
 * screen the strip scrolls sideways.
 */
export default function CategoryTabs({ tabs, selectedId, onSelect }) {
  return (
    <div role="group" aria-label="Menu categories" className="flex overflow-x-auto rounded-2xl border border-[#303030] bg-[#171717] p-1">
      {tabs.map((tab) => {
        const selected = tab.id === selectedId;
        return (
          <button
            key={tab.id}
            type="button"
            aria-pressed={selected}
            aria-label={`${tab.name} category`}
            onClick={() => onSelect(tab.id)}
            className={`flex-1 whitespace-nowrap rounded-xl px-4 py-3 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-[#b6ff00] ${
              selected ? 'bg-[#b6ff00] text-black' : 'text-[#a0a0a0] hover:text-white'
            }`}
          >
            {tab.name}
          </button>
        );
      })}
    </div>
  );
}
