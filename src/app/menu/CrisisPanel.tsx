'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import ChairSeal from '@/app/components/icons/ChairSeal';
import NationEmblem from '@/app/components/NationEmblem';
import { useRovingRadio } from '@/app/lobby/ui/useRovingRadio';
import { getCountry } from '@/config/countries';
import { CHAIR_ORDER, CHAIR_TITLES } from '@/config/theatre/chairs';
import { CHAIR_LINES, CHAIR_SHORT, CRISIS_LINE, crisisChoice, crisisCountry, crisisOf, sideName, startCrisis } from '@/lib/crisis';
import { REAL_CRISIS, REAL_CRISIS_AS_OF, REAL_CRISIS_NOTE, REAL_CRISIS_TITLE } from '@/lib/realCrisis';
import { requestInviteSheet } from '@/lib/invite';
import { cancelQuickPlay, createPrivateBriefing, isBusy, quickPlay, quickPlayStore } from '@/lib/quickPlay';
import type { Launch } from './launch';
import Panel, { BigButton } from './Panel';

const SIDES = [0, 1] as const;

/** What has really happened, one press away: each line with its source, and the day it was last checked. */
function RealCrisis() {
  const [open, setOpen] = useState(false);
  const top = useRef<HTMLDivElement>(null);
  // On a phone it opens below the edge of the panel: bring it up, so that there is something to read.
  useEffect(() => {
    if (open) top.current?.scrollIntoView({ block: 'start' });
  }, [open]);
  const asOf = new Date(REAL_CRISIS_AS_OF).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  return (
    <div ref={top} className="menu-real-crisis">
      <button type="button" data-sfx="confirm" aria-expanded={open} aria-controls="real-crisis" onClick={() => setOpen(!open)} className="menu-link gap-2">
        {REAL_CRISIS_TITLE}
        <span aria-hidden className={`menu-arrow ${open ? 'rotate-90' : ''}`} />
      </button>
      <div id="real-crisis" hidden={!open}>
        <ul className="flex flex-col gap-2 text-[14px] leading-snug text-[var(--text)]">
          {REAL_CRISIS.map(({ text, source, url }) => (
            <li key={url}>
              {text}{' '}
              <a href={url} target="_blank" rel="noopener noreferrer" className="whitespace-nowrap text-[var(--cta)] underline underline-offset-2">
                {source}
              </a>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-[13px] leading-snug text-[var(--text-muted)]">
          As of {asOf}. {REAL_CRISIS_NOTE}
        </p>
      </div>
    </div>
  );
}

/** World Crisis on one screen: your side, your chair, and Play. Bots sit in every chair nobody takes. */
export default function CrisisPanel({ launch, to }: Launch) {
  const router = useRouter();
  const choice = useSyncExternalStore(crisisChoice.subscribe, crisisChoice.get, () => crisisChoice.initial);
  const search = useSyncExternalStore(quickPlayStore.subscribe, quickPlayStore.getSnapshot, quickPlayStore.getServerSnapshot);
  const [opening, setOpening] = useState(false);
  const def = crisisOf(choice);
  const setSide = (side: 0 | 1) => crisisChoice.update((c) => ({ ...c, side }));
  const setChair = (chair: number) => crisisChoice.update((c) => ({ ...c, chair }));
  const sideRadio = useRovingRadio<0 | 1>(SIDES, choice.side);
  const chairRadio = useRovingRadio<number>(CHAIR_ORDER, choice.chair);
  const busy = isBusy(search.state);
  const go = (url: string) => router.push(url);
  const wish = { countryId: crisisCountry(choice), chair: choice.chair };

  const withPeople = () => {
    if (busy) return cancelQuickPlay();
    void quickPlay(go, { onlineOnly: true, crisis: { theatre: def.id, ...wish } });
  };
  const withFriends = async () => {
    if (opening) return;
    setOpening(true);
    const code = await createPrivateBriefing({ listed: false, theatre: def.id }, go, { wish });
    setOpening(false);
    if (!code) return;
    requestInviteSheet(code);
    go('/lobby');
  };

  return (
    <Panel
      title="World Crisis"
      className="menu-crisis-panel"
      foot={
        <>
          <BigButton label="Play" note={`${sideName(choice)}, ${CHAIR_TITLES[choice.chair]}. Bots do the rest.`} disabled={to !== null} onClick={() => launch(() => startCrisis(choice))} />
          <div className="menu-ways">
            <button type="button" data-sfx="confirm" className="menu-way" onClick={withPeople}>
              {busy ? 'Finding people…' : 'Play with people'}
            </button>
            <button type="button" data-sfx="confirm" className="menu-way" disabled={opening} onClick={() => void withFriends()}>
              {opening ? 'Opening…' : 'Friends'}
            </button>
          </div>
        </>
      }
    >
      <div className="menu-crisis-says">
        <h3 className="menu-name">{def.name}</h3>
        <p className="text-[15px] leading-snug text-[var(--text)]">{CRISIS_LINE}</p>
      </div>
      <div role="radiogroup" aria-label="Your side" className="menu-sides">
        {SIDES.flatMap((side) => {
          const id = def.sides[side].countryId;
          const button = (
            <button key={id} type="button" role="radio" aria-checked={choice.side === side} {...sideRadio(side)} onClick={() => setSide(side)} className="menu-side">
              <NationEmblem nation={id} size={28} />
              <span>{getCountry(id).name}</span>
            </button>
          );
          return side === 0 ? [button, <b key="vs" className="menu-label">vs</b>] : [button];
        })}
      </div>
      <div>
        <h3 className="menu-label menu-crisis-label mb-2">Your chair</h3>
        <div role="radiogroup" aria-label="Your chair" className="menu-chairs">
          {CHAIR_ORDER.map((chair, i) => {
            const mine = choice.chair === chair;
            return (
              <button key={chair} type="button" role="radio" aria-checked={mine} aria-label={`${CHAIR_TITLES[chair]}: ${CHAIR_LINES[chair].does}`} {...chairRadio(i)} onClick={() => setChair(chair)} className="menu-chair">
                <ChairSeal chair={chair} size={30} />
                <span className="menu-chair-name">{CHAIR_SHORT[chair]}</span>
                <small>{mine ? 'You' : 'Bot'}</small>
              </button>
            );
          })}
        </div>
        <p aria-live="polite" className="mt-3 text-[15px] leading-snug text-[var(--text)]">
          <b className="text-white">{CHAIR_TITLES[choice.chair]}.</b> {CHAIR_LINES[choice.chair].does}
        </p>
      </div>
      <RealCrisis />
    </Panel>
  );
}
