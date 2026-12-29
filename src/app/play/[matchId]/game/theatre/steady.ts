/**
 * The lit next step, held long enough to be read: whoever presses Z gets what he has just read. A step gives way at once when the
 * match would refuse it by now, or when what is new cannot wait; the number in it may grow. Pure but for its memory.
 */
import type { TheatreOrder } from '@/engine/theatre/Theatre';
import { nextStep, type Aimed, type NextStep } from './nextStep';
import { refusal, type Crisis } from './view';

const HOLD_TICKS = 160;
/** So long an order may take until the match has it: the step it came from is not held on meanwhile. */
const TAKEN_TICKS = 40;

const commandOf = (s: NextStep) => (s.act.do === 'command' ? s.act.cmds[0] : null);
const aimedAt = (s: NextStep): Aimed | null => {
  const o = commandOf(s);
  return o?.type === 'LAUNCH' && o.targetId !== undefined && o.withId === undefined ? { weapon: o.weapon, targetId: o.targetId } : null;
};
/** Steps that differ only in a number are the same. */
const keyOf = (s: NextStep): string => {
  const a = aimedAt(s);
  return a ? `${a.weapon}/${a.targetId}` : s.text.replace(/\d[\d,]*/g, '#');
};
/** What arrives together with a strike under way, and batteries before a blow, are too late in eight seconds. */
const isUrgent = (s: NextStep | null): boolean => {
  const o = s && commandOf(s);
  return (o?.type === 'LAUNCH' && o.withId !== undefined) || (o?.type === 'RUN_OP' && (o.op === 'alert' || o.op === 'rescue'));
};

export class SteadyStep {
  /** What a chair saves for stays the same until it has it. */
  private goal: { chair: number; card: string } | null = null;
  private held: { step: NextStep; key: string; chair: number; since: number } | null = null;
  private taken: { key: string; tick: number } | null = null;

  next(c: Crisis): NextStep | null {
    const { held } = this;
    const hold = held && held.chair === c.chair && c.view.tick - held.since < HOLD_TICKS ? held : null;
    const fresh = nextStep(c, hold && aimedAt(hold.step), this.goal?.chair === c.chair ? this.goal.card : null);
    const goal = fresh?.saves ?? (fresh?.wait ? fresh.card : undefined);
    if (goal) this.goal = { chair: c.chair, card: goal };
    const key = fresh && keyOf(fresh);
    if (this.taken && c.view.tick - this.taken.tick < TAKEN_TICKS && key === this.taken.key) {
      this.held = null;
      return fresh;
    }
    if (held && fresh && key === held.key && held.chair === c.chair) {
      held.step = fresh;
      return fresh;
    }
    if (hold && !isUrgent(fresh) && this.stands(c, hold.step)) return hold.step;
    this.held = fresh && { step: fresh, key: key!, chair: c.chair, since: c.view.tick };
    return fresh;
  }

  /** It was taken: the next may be another. */
  done(c: Crisis | null): void {
    this.taken = this.held && c && { key: this.held.key, tick: c.view.tick };
    if (!this.held?.step.wait && this.held?.step.card === this.goal?.card) this.goal = null;
    this.held = null;
  }

  private stands(c: Crisis, s: NextStep): boolean {
    return s.act.do === 'command' && s.act.cmds.every((o) => refusal(c, o as TheatreOrder) === null && (!('unitIds' in o) || (o.unitIds as readonly number[]).some((id) => c.own.some((e) => e.id === id))));
  }
}
