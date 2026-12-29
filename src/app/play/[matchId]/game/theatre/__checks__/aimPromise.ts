/** The line of an armed weapon promises exactly what the match does with the order: for every weapon, target and number, alone or with another strike. */
import { CHAIR_AIR, CHAIR_NAVY, getTheatre, matchConfigFor } from '@/config/theatre';
import { Simulation, type LocalCommand } from '@/engine';
import { LocalAIDriver } from '@/engine/ai/LocalAIDriver';
import { planLaunch } from '@/engine/theatre/flights';
import type { Field } from '@/engine/theatre/field';
import { CHAIR_DECKS } from '../decks';
import { lineTiles } from '../preview';
import { batteriesOf, crisisFor, distance, middleOf, secondsOf } from '../view';

let passed = 0;
let failed = 0;
function check(ok: unknown, what: string): void {
  if (ok) passed++;
  else if (failed++ < 12) console.error(`  FAIL ${what}`);
}

const def = getTheatre('gulf');
let orders = 0;
let together = 0;
let guarded = 0;
let grows = 0;
for (const side of [0, 1] as const)
  for (const chair of [CHAIR_AIR, CHAIR_NAVY])
    for (const seed of [41, 42]) {
      const sim = new Simulation(matchConfigFor({ def, matchId: 'AIM', matchSeed: seed, tickRateHz: 20, inputDelayTicks: 1, people: [{ id: 'me', name: 'Ann', countryId: def.sides[side].countryId, chairs: chair }] }));
      const bots = LocalAIDriver.forSim(sim)!;
      for (let t = 1; t <= 3_600; t++) {
        sim.step(bots.merge(t, []));
        bots.afterStep(t);
        if (t % 1_200) continue;
        const c = crisisFor(sim, 'me', chair, { x: 0, y: 0 })!;
        // The judge is the match itself.
        const field = (sim as unknown as { theatre: Field }).theatre;
        const other = c.view.flights.filter((f) => f.own && (f.phase === 'ready' || f.phase === 'out')).sort((a, b) => b.arriveAt - a.arriveAt)[0];
        for (const card of CHAIR_DECKS[chair]) {
          if (!card.aim?.flight) continue;
          for (const foe of c.foes) {
            const at = middleOf(foe);
            let few = '';
            for (const count of [1, 2, 6, 12, 24])
              for (const withId of [null, ...(other ? [other.id] : [])]) {
                const act = card.aim.fire(c, at, count, withId);
                if (act.do !== 'command') continue;
                const cmd = act.cmds[0] as Extract<LocalCommand, { type: 'LAUNCH' }>;
                const plan = planLaunch(field, side, chair, cmd);
                if (typeof plan === 'string') continue;
                const line = card.aim.about(c, at, count, withId).map((l) => l.text).join('; ');
                const who = `${def.sides[side].countryId}, ${count} ${card.aim.flight} at ${foe.typeId} ${foe.id}${withId === null ? '' : ' with another'}`;
                orders++;
                if (withId !== null) together++;
                const seconds = secondsOf(plan.arriveAt - c.view.tick);
                // The map looks where a moving enemy is every few ticks: he may be a tile further, and that a second more or less.
                const moved = Math.abs(plan.target.x - cmd.target.x) + Math.abs(plan.target.y - cmd.target.y);
                const said = Number(/^(\d+) s to /.exec(line)?.[1] ?? NaN);
                check(said === seconds || (moved > 0 && moved <= 2 && Math.abs(said - seconds) <= 1), `${who}: there in ${seconds} s, and the line says: ${line}`);
                const on = batteriesOf(c).filter((b) => plan.parts.some((p) => lineTiles(middleOf(p.e), plan.target).some((q) => distance(middleOf(b.e), q) <= b.reach))).length;
                check(on === Number(/(\d+) known batter/.exec(line)?.[1] ?? 0), `${who}: ${on} batteries on its ways, and the line says: ${line}`);
                const sent = plan.parts.reduce((n, p) => n + p.count, 0);
                const get = /About (\d+) of (\d+) gets? through/.exec(line);
                check(!get || (Number(get[2]) === sent && Number(get[1]) < sent), `${who}: ${sent} go, and the line says: ${line}`);
                if (['drone', 'cruise', 'ballistic', 'strike_jet'].includes(card.aim.flight)) check(/get(s)? through/.test(line), `${who}: how many arrive is not said: ${line}`);
                if (get) guarded++;
                if (withId === null) {
                  if (few && few !== line) grows++;
                  few = line;
                }
              }
          }
        }
      }
    }
check(orders > 2_000 && together > 500 && guarded > 500, `too few looked at: ${orders} orders, ${together} with another, ${guarded} against batteries`);
check(grows > 500, `the line changed with the number only ${grows} times`);
console.log(`aim promise: ${passed} passed, ${failed} failed (${orders} orders, ${together} with another strike, ${guarded} against batteries)`);
process.exit(failed ? 1 : 0);
