/** What a mark on the war map stands for, in the words of its small plate: only what the own side knows. Pure. */
import type { Entity } from '@/engine';
import { isEntityVisibleTo } from '../renderer';
import { THEATRE_STRUCTURES } from '@/config/theatre/forces';
import { TICK_RATE_HZ } from '@/shared/types';
import { foeWords, isDown, middleOf, nameOf, nearWords, type Crisis, type Foe, unitWords, structureName } from './view';

export interface MarkWords {
  title: string;
  /** Whose it is, what it is, and its health. */
  line: string;
  /** The enemy's is in his colour: that he stands whole is no good news. */
  tone: 'ok' | 'warn' | 'err';
}

/** Below this share a base is out of action (game3d/globe/crisis.ts crosses it out). */
const DOWN = 40;
const WHOLE = 95;
/** What was looked at longer ago than this may have changed. */
const FRESH_TICKS = 5 * TICK_RATE_HZ;
/** Kinds of units named before the rest is only counted. */
const KINDS = 2;

interface Known {
  e: Foe;
  pct: number;
  down: boolean;
  /** Ticks since it was seen; 0 for what is in sight. */
  age: number;
}
const capital = (s: string) => s[0].toUpperCase() + s.slice(1);
const seconds = (ticks: number): string => {
  const s = Math.round(ticks / TICK_RATE_HZ);
  return s < 90 ? `${s} s ago` : `${Math.round(s / 60)} min ago`;
};

/** Own things as they are; of the enemy what the side last saw. What it never saw is not found. */
function knownOf(c: Crisis, id: number): Known | null {
  const own = c.own.find((e) => e.id === id);
  const real = own ?? c.sim.getEntity(id);
  const seen = real && real.hp > 0 && (own || isEntityVisibleTo(c.sim, c.sim.getVisibility(c.nationId) ?? NOTHING, c.nationId, real)) ? real : null;
  if (seen) return { e: seen, pct: (seen.hp * 100) / Math.max(1, seen.maxHp), down: seen.kind === 'structure' && isDown(seen), age: 0 };
  const contact = c.view.contacts.find((q) => q.id === id);
  const e = contact && c.foes.find((q) => q.id === id);
  return contact && e ? { e, pct: contact.hpPct, down: e.kind === 'structure' && contact.hpPct < DOWN, age: c.view.tick - contact.tick } : null;
}
const NOTHING = new Uint8Array(0);
/** Plain words for a structure; anything else is the name of a type and keeps its capitals. */
const THEATRE_NAMES: ReadonlySet<string> = new Set(Object.values(THEATRE_STRUCTURES).map((d) => d.name));

const health = (pct: number, down: boolean): string => (down ? 'out of action' : pct >= WHOLE ? 'undamaged' : `${Math.max(1, Math.round(pct))}% left`);
const toneOf = (pct: number, down: boolean): MarkWords['tone'] => (down || pct < DOWN ? 'err' : pct < 70 ? 'warn' : 'ok');

export function markWords(c: Crisis, ids: readonly number[]): MarkWords | null {
  const all = ids.flatMap((id) => knownOf(c, id) ?? []);
  if (!all.length) return null;
  const [{ e, pct, down, age }] = all;
  const mine = e.ownerId === c.nationId;
  const whose = mine ? 'Ours' : e.ownerId === c.foeId ? 'Enemy' : 'Neutral';
  if (all.length === 1) {
    const kind = (e.kind === 'structure' ? structureName(c.sim, e) : c.sim.getUnitDef(e as Entity)?.name) ?? '';
    const title = e.kind === 'structure' ? nameOf(c, e) : mine ? `our ${unitWords(c, e)} ${nearWords(c, middleOf(e))}` : foeWords(c, e);
    const what = title.toLowerCase().includes(kind.toLowerCase()) ? '' : `, ${e.kind === 'unit' ? unitWords(c, e) : THEATRE_NAMES.has(kind) ? kind.toLowerCase() : kind}`;
    // A base stays where it is, so only its damage gets old; whatever moves may be gone.
    const old = age <= FRESH_TICKS ? '' : e.kind === 'structure' ? ' when last seen' : `, seen ${seconds(age)}`;
    return { title: capital(title), line: `${whose}${what}: ${health(pct, down)}${old}`, tone: mine ? toneOf(pct, down) : e.ownerId === c.foeId ? 'err' : 'warn' };
  }
  const kinds = new Map<string, Foe[]>();
  for (const k of all) kinds.set(nameOf(c, k.e), [...(kinds.get(nameOf(c, k.e)) ?? []), k.e]);
  const list = [...kinds].sort((a, b) => b[1].length - a[1].length);
  const rest = list.slice(KINDS).reduce((n, [, m]) => n + m.length, 0);
  const counted = [...list.slice(0, KINDS).map(([, es]) => `${es.length} ${unitWords(c, es[0], es.length)}`), ...(rest ? [`${rest} more`] : [])].join(', ');
  const group = all.every((k) => (k.e as Entity).naval || c.sim.getUnitDef(k.e as Entity)?.category === 'naval') ? 'fleet' : all.every((k) => k.e.typeId.endsWith('_launcher')) ? 'launchers' : 'forces';
  const mean = all.reduce((n, k) => n + k.pct, 0) / all.length;
  const last = Math.min(...all.map((k) => k.age));
  return { title: `${mine ? 'Our' : 'Their'} ${group} ${nearWords(c, middleOf(e))}`, line: `${counted}: ${health(mean, false)}${last > FRESH_TICKS ? `, seen ${seconds(last)}` : ''}`, tone: mine ? toneOf(mean, false) : 'err' };
}
