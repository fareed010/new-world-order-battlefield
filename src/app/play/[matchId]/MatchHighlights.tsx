import type { HighlightCard } from './game/highlights';
import { Figure, HudFact, HudLabel } from './hud/ui';

/** The moments of the match worth telling, above the scoreboard. */
export default function MatchHighlights({ cards }: { cards: readonly HighlightCard[] }) {
  if (!cards.length) return null;
  return (
    <dl aria-label="Highlights" className="hud-facts">
      {cards.map((c) => (
        <div key={c.label}>
          <dt>
            <HudLabel tone="main">{c.label}</HudLabel>
          </dt>
          <dd>
            <Figure size="l" className="mt-1 block whitespace-normal uppercase">
              {c.value}
            </Figure>
            <HudFact className="mt-1 block">{c.detail}</HudFact>
          </dd>
        </div>
      ))}
    </dl>
  );
}
