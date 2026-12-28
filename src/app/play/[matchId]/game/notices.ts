import type { HudSnapshot } from './controller';
import { AIRLIFT } from '@/config/supportPowers';
import { PAD } from './gamepad';
import { nationCalled } from './whoIs';
import { remnantLiveText, remnantText } from './hudText';

/**
 * What the command view, the globe and a ridden unit tell the player at one moment. Everything that wants to be read goes through here and one
 * notice comes out, so notices can never pile up over the battlefield.
 */

/** Most urgent first. */
export const NOTICE_ORDER = [
  /** The answer to what the player did this second (a refusal, a switch). It is gone in three seconds. */
  'answer',
  /** The player's own base is gone and a clock runs. */
  'last_stand',
  /** On a unit: another own unit is being shot at and a key takes the player there. Not given while something graver is told of. */
  'help',
  'danger',
  /** An alliance is breaking up. */
  'break',
  /** What the next click does. */
  'aim',
  'warn',
  /** Another nation is about to drop out. */
  'nation',
  /** How to win, how to give the first order. */
  'lesson',
  'info',
  /** The offer to drive a unit. */
  'offer',
] as const;

export type NoticeKind = (typeof NOTICE_ORDER)[number];

/** The one notice to show: the most urgent; of two equal ones, the first given. */
export function topNotice<T extends { kind: NoticeKind }>(notices: readonly T[]): T | null {
  let top: T | null = null;
  for (const n of notices) if (!top || NOTICE_ORDER.indexOf(n.kind) < NOTICE_ORDER.indexOf(top.kind)) top = n;
  return top;
}

type AimState = Pick<HudSnapshot, 'placing' | 'cursorMode' | 'attackMoveArmed' | 'moveArmed' | 'pingArmed' | 'powerTargeting' | 'view'> & { drones?: { aiming: boolean } | null } & { powers: readonly { id: string; name: string }[] };

/** What the next click does while an order, a tool or a power is armed; null with nothing armed. */
export function aimText(hud: AimState, touch: boolean, riding = false): string | null {
  // On a unit a press fires or turns the view: what was armed over the battlefield waits there.
  if (riding) return hud.placing ? 'Your building waits for its place in Command view' : null;
  if (hud.view?.pad) {
    const { ability: a, command: b } = PAD;
    if (hud.placing) return `Placing: ${a.name} builds, the left stick moves it, ${b.name} cancels`;
    const what = hud.powerTargeting ? (hud.powers.find((p) => p.id === hud.powerTargeting)?.name ?? 'Power') : hud.cursorMode === 'repair' ? 'Repair' : hud.cursorMode === 'sell' ? 'Sell' : hud.attackMoveArmed ? 'Attack-move' : hud.moveArmed ? 'Move' : hud.pingArmed ? 'Ping' : hud.drones?.aiming ? 'Drone' : null;
    return what && `${what}: aim with the left stick, ${a.name} does it, ${b.name} cancels`;
  }
  if (hud.placing) return touch ? 'Placing: tap the outline to build, or tap elsewhere to move it' : 'Placing: click or Enter builds, arrow keys move it, Esc cancels';
  if (hud.cursorMode === 'repair') return touch ? 'Repair: tap a damaged structure' : 'Repair mode: click a damaged structure to start/stop repairs, right-click / Esc to exit';
  if (hud.cursorMode === 'sell') return touch ? 'Sell: tap a structure' : 'Sell mode: click a structure to sell it, right-click / Esc to exit';
  if (hud.attackMoveArmed) return touch ? 'Attack-move: tap a destination' : 'Attack-move: left-click a destination, right-click / Esc to cancel';
  if (hud.moveArmed) return touch ? 'Move: tap a spot: units go there without stopping to fight' : 'Move: click a spot: units go there without stopping to fight';
  if (hud.pingArmed) return touch ? 'Ping: tap a spot' : 'Ping: click a spot, right-click / Esc to cancel';
  if (hud.drones?.aiming) return touch ? 'Drone: tap an enemy' : 'Drone: click an enemy, right-click / Esc to cancel';
  if (hud.powerTargeting) {
    if (hud.powerTargeting === AIRLIFT.id && touch) return `Airlift, $${AIRLIFT.cost}: tap green ground, tap again to land`;
    const name = hud.powers.find((p) => p.id === hud.powerTargeting)?.name ?? 'Power';
    return `${name}: ${touch ? 'tap to aim, tap the circle to fire' : 'left-click a target, right-click / Esc to cancel'}`;
  }
  return null;
}

export interface NationNotice {
  key: string;
  kind: 'last_stand' | 'nation';
  text: string;
  /** For screen readers: without the seconds, which would be read out every second. */
  live: string;
}

/** Nations on a clock: left by every commander, or without a building. */
export function nationNotices(hud: Pick<HudSnapshot, 'players' | 'remnants'>): NationNotice[] {
  const out: NationNotice[] = [];
  for (const r of hud.remnants) {
    const name = nationCalled(hud.players, r.id);
    if (r.self)
      out.push({
        key: `remnant-${r.id}`,
        kind: 'last_stand',
        text: r.hasMcv ? `Your base is lost: deploy your MCV within ${r.surrenderInS}s or surrender` : `Your base is lost: you surrender in ${r.surrenderInS}s`,
        live: remnantLiveText(null, r),
      });
    else out.push({ key: `remnant-${r.id}`, kind: 'nation', text: remnantText(name, r), live: remnantLiveText(name, r) });
  }
  for (const p of hud.players) {
    if (p.abandonedInS === null || p.relation === 'self') continue;
    const end = p.relation === 'ally' ? 'leaves the field' : 'forfeits';
    out.push({ key: `abandon-${p.id}`, kind: 'nation', text: `${nationCalled(hud.players, p.id)} abandoned · ${end} in ${p.abandonedInS}s`, live: `${nationCalled(hud.players, p.id)} abandoned: ${end} soon` });
  }
  return out;
}
