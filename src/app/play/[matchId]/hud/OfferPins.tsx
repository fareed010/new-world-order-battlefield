'use client';

import type { PlayerId } from '@/shared/types';
import type { HudSnapshot } from '../game/controller';
import type { PendingOffer } from '../game/diplomacy';
import type { SuggestAction } from './PlayersDrawer';
import { Figure, HudButton, HudLabel, clock, edge } from './ui';

/** Alliance offers waiting for an answer, pinned under the Players button until they are answered or run out. */
export default function OfferPins({
  offers,
  diplomacy: d,
  onRespond,
  onVeto,
  onSuggest,
}: {
  offers: PendingOffer[];
  diplomacy: NonNullable<HudSnapshot['diplomacy']>;
  onRespond: (from: PlayerId, accept: boolean) => void;
  onVeto: (to: PlayerId) => void;
  onSuggest: (action: SuggestAction, nationId?: PlayerId) => void;
}) {
  return (
    <ul aria-label="Alliance offers" className="flex flex-col gap-2">
      {offers.map((o) => {
        const act = (run: () => void, action: SuggestAction) => (d.canAct ? run : () => onSuggest(action, o.nationId));
        return (
          <li key={`${o.kind}-${o.nationId}`} style={edge('var(--info)')} className="hud-note bg-[var(--panel-solid)]">
            <p className="flex items-start justify-between gap-3">
              <HudLabel role="status" className="text-[20px]">
                {o.kind === 'offer' ? `${o.countryName} offers an alliance` : `Your alliance is in talks with ${o.countryName}`}
              </HudLabel>
              <Figure tone="dim" aria-hidden>
                {clock(o.secondsLeft)}
              </Figure>
            </p>
            {(d.canAct || d.canSuggest) && (
              <div className="mt-2 flex gap-0.5">
                {o.kind === 'offer' ? (
                  <>
                    <HudButton label={d.canAct ? 'Accept' : 'Suggest accept'} tone="main" className="flex-1" onClick={act(() => onRespond(o.nationId, true), 'accept')} />
                    <HudButton label={d.canAct ? 'Decline' : 'Suggest decline'} className="flex-1" onClick={act(() => onRespond(o.nationId, false), 'decline')} />
                  </>
                ) : (
                  <HudButton label={d.canAct ? 'Veto: keep them out' : 'Suggest a veto'} tone="danger" className="flex-1" onClick={act(() => onVeto(o.nationId), 'veto')} />
                )}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
