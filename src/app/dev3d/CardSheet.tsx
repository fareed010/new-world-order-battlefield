'use client';

import { useEffect, useState } from 'react';
import SelectionTiles from '../play/[matchId]/hud/SelectionTiles';
import BuildDeck from '../play/[matchId]/hud/BuildDeck';
import BuildSheet from '../play/[matchId]/hud/BuildSheet';
import PowerRail from '../play/[matchId]/hud/PowerRail';
import SuperweaponTimers from '../play/[matchId]/hud/SuperweaponTimers';
import { figureFont } from '../play/[matchId]/hud/font';
import '../play/[matchId]/hud/hud.css';
import { NARROW_QUERY } from '../play/[matchId]/hud/hudLayout';
import { STRIP } from '../play/[matchId]/hud/ui';
import { GameController } from '../play/[matchId]/game/controller';
import type { DeckTab } from '../play/[matchId]/game/buildDeck';
import { superweaponDoes } from '../play/[matchId]/game/hudText';
import { useMedia } from '../play/[matchId]/useMedia';
import { hasOwnArms } from '@/config/arsenal';
import { getCountry, type PlayableCountryId } from '@/config/countries';
import { createSkirmish } from '@/lib/skirmish';
import { madeUpArms } from './madeUpArms';

declare global {
  interface Window {
    /** Words on the cards that are cut off, or run under a corner button; throws when there are any. */
    __cardFaults?: () => string;
  }
}

function cardFaults(): string {
  const wrong: string[] = [];
  const words = document.querySelectorAll<HTMLElement>('[data-build-card] :is(.hud-label, .hud-fact), [data-own-unit] :is(.hud-label, .hud-fact), [data-powers] .hud-label:not(.sr-only)');
  for (const el of words) {
    // A line-clamp cuts at the bottom, `truncate` and a word without a break at the side.
    if (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 3) wrong.push(`"${el.textContent}" is cut off (${el.scrollWidth}x${el.scrollHeight} in ${el.clientWidth}x${el.clientHeight})`);
    const r = document.createRange();
    r.selectNodeContents(el);
    const corners = [...(el.closest('[data-build-card]')?.parentElement?.querySelectorAll<HTMLElement>('.hud-corner') ?? [])].map((c) => c.getBoundingClientRect());
    for (const a of r.getClientRects()) if (corners.some((b) => b.width > 0 && a.right > b.left + 1 && a.left < b.right && a.bottom > b.top + 1 && a.top < b.bottom - 1)) wrong.push(`"${el.textContent}" runs under a corner button`);
  }
  for (const card of document.querySelectorAll<HTMLElement>('[data-build-card]')) if (card.scrollHeight > card.clientHeight) wrong.push(`${card.dataset.buildCard}: ${card.scrollHeight} px of words in a card of ${card.clientHeight}`);
  if (wrong.length) throw new Error(wrong.join('; '));
  return `${document.querySelectorAll('[data-build-card]').length} cards at ${innerWidth}x${innerHeight}, ${words.length} texts, none cut off`;
}

/** The build cards, the selected unit, the special weapon ready to use, and the warning of one that is near, at the real sizes, as they are today, with the nation's own weapons, or with the longest words they may carry. */
export default function CardSheet({ nation, arms, drones }: { nation: PlayableCountryId; arms: 'own' | 'longest' | null; drones: boolean }) {
  const narrow = useMedia(NARROW_QUERY);
  const [ctrl] = useState(() => {
    const { config, bots } = createSkirmish({ playerName: 'Me', countryId: nation, mapId: 'random', opponents: [{ countryId: 'random', difficulty: 'easy' }] });
    const c = new GameController({ ...config, nativeArms: arms !== null, drones }, config.players[0].id, bots);
    if (arms === 'longest' || (arms && !hasOwnArms(nation))) {
      const me = c.sim.getPlayer(config.players[0].id);
      const words = Object.entries(madeUpArms(nation).units).map(([id, { name, trait }]) => [id, { ...me.techTree.units[id], name: name!, native: { nation, trait } }]);
      me.techTree = { ...me.techTree, units: { ...me.techTree.units, ...Object.fromEntries(words) } };
    }
    c.setDeckTab('armour');
    return c;
  });
  const [, redraw] = useState(0);
  useEffect(() => {
    window.__cardFaults = cardFaults;
    void document.fonts.ready.then(() => (window.__ready = true));
  }, []);
  const hud = ctrl.buildHudSnapshot();
  // Every unit can be trained, so that the words share the card with its corner buttons.
  const unitGroups = hud.unitGroups.map((g) => ({ ...g, units: g.units.map((u) => ({ ...u, available: true, reason: undefined })) }));
  const open = { ...hud, unitGroups, deck: { ...hud.deck, open: true } };
  const onTab = (tab: DeckTab) => {
    ctrl.setDeckTab(tab);
    redraw((n) => n + 1);
  };
  const none = () => {};
  const handlers = { onPick: none, onCancel: none, onRepeat: none };
  const special = hud.powers.filter((p) => p.superweapon).map((p) => ({ ...p, ready: true, online: true, permitted: true, secondsLeft: 0 }));
  const rail = { targeting: null, onSelect: none, onExplain: none };
  const warned = { ...hud, enemySuperweapons: special.map((p) => ({ key: p.id, siteId: 1, name: p.name, country: getCountry(nation).name, does: superweaponDoes(ctrl.sim.getPlayer(ctrl.localNationId).techTree.superweapon), secondsLeft: 42, ready: false, holdUntilSeconds: null })) };
  const units = hud.unitGroups.flatMap((g) => g.units).filter((u) => u.own);
  return (
    <div className={`${figureFont.variable} fixed inset-0 bg-[var(--bg)] text-[var(--text)]`}>
      <div data-own-unit className="flex max-h-[45%] w-[min(480px,100vw)] flex-col gap-1 overflow-hidden short:max-h-full short:w-1/2">
        {units.map((u) => (
          <div key={u.id} className={`${STRIP} flex h-[50px] shrink-0 items-center gap-3 overflow-hidden pl-5 pr-6`}>
            <SelectionTiles sel={{ ...hud.selection, rank: 0, types: [{ id: u.id, name: u.name, icon: u.icon ?? u.id, own: u.own ?? null, count: 12, share: 1, hurt: 0 }] }} onKeep={none} narrow={narrow} />
          </div>
        ))}
      </div>
      <div data-powers className={`absolute left-0 z-50 flex flex-col items-start gap-1 ${narrow ? 'bottom-2 w-full' : 'top-[46%] short:left-1/2 short:top-0'}`}>
        <SuperweaponTimers hud={warned} ctrl={ctrl} touch={false} narrow={narrow} />
        {!narrow && <PowerRail powers={special} {...rail} />}
        <PowerRail powers={special} {...rail} compact />
      </div>
      {narrow ? (
        <BuildSheet hud={open} nextId={null} message={null} onTab={onTab} onTool={none} onExplain={none} onClose={none} onCover={none} {...handlers} />
      ) : (
        <div className="absolute bottom-3 right-3">
          <BuildDeck hud={open} nextId={null} onOpen={none} onTab={onTab} {...handlers} />
        </div>
      )}
    </div>
  );
}
