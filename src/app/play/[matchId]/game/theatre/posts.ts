/** Ground troops at their posts: whoever was sent somewhere stays there for a while, so that the lit step does not march the same few to and fro. Pure but for its memory. */
import type { LocalCommand } from '@/engine';
import { distance, groundAt, middleOf, type Crisis, type Post } from './view';

/** A guard stays so long, and an attack is given so long to take its place. */
const GUARD_TICKS = 2_400;
const ATTACK_TICKS = 1_300;
const THERE = 6;

export class Posts {
  private readonly all = new Map<number, Post>();

  /** An order this person gave: its troops belong to that place now. */
  order(c: Crisis, cmd: LocalCommand): void {
    if (cmd.type !== 'MOVE' || !cmd.target) return;
    const attack = c.foes.some((e) => e.kind === 'structure' && distance(middleOf(e), cmd.target) <= THERE);
    for (const e of c.own) if (cmd.unitIds.includes(e.id) && e.kind === 'unit' && !e.naval && e.layer === 'ground' && !e.load) this.all.set(e.id, { at: { ...cmd.target }, guard: !attack, until: c.view.tick + (attack ? ATTACK_TICKS : GUARD_TICKS) });
  }

  /** Those who still hold theirs: a post is left when its time is over, when the enemy has the place, or when they are no longer welcome there. */
  held(c: Crisis): ReadonlyMap<number, Post> {
    for (const [id, p] of this.all) {
      const g = groundAt(c, p.at);
      const unwelcome = g.kind === 'state' && c.view.states[g.index].grant[c.side] < 2;
      const taken = p.until - c.view.tick <= 0 || unwelcome || (p.guard && c.foes.some((e) => e.kind === 'structure' && distance(middleOf(e), p.at) <= THERE));
      if (taken || !c.own.some((e) => e.id === id)) this.all.delete(id);
    }
    return this.all;
  }
}
