import type { HighlightCard } from './game/highlights';

/** The moments of the match worth telling, above the scoreboard. */
export default function MatchHighlights({ cards }: { cards: readonly HighlightCard[] }) {
  if (!cards.length) return null;
  return (
    <dl aria-label="Highlights" className="mt-4 grid grid-cols-1 gap-px border border-[#1f2a36] bg-[#1f2a36] sm:grid-cols-3">
      {cards.map((c) => (
        <div key={c.label} className="flex items-baseline justify-between gap-x-3 bg-[#0f171f] px-3.5 py-2 sm:block sm:py-3">
          <dt className="shrink-0 text-xs text-[#8c9baa]">{c.label}</dt>
          <dd className="min-w-0 text-right sm:text-left">
            <span className="block text-lg font-bold leading-tight text-[#f4f7fb] sm:mt-1 sm:text-2xl">{c.value}</span>
            <span className="block text-xs text-[#9fb0c0] sm:mt-1">{c.detail}</span>
          </dd>
        </div>
      ))}
    </dl>
  );
}
