/** Whoever is asked to win over a neighbour hears and says its name: goodwill belongs to a country, not to the base that marks it on the map. */
import { CHAIR_FINANCE, CHAIR_INTEL, CHAIR_NAVY, CHAIR_PRESIDENT, getTheatre, matchConfigFor } from '@/config/theatre';
import { Simulation } from '@/engine';
import type { TheatreNews } from '@/engine/theatre/news';
import { cannot } from '../advice';
import { askPlaces } from '../askPlaces';
import { AskWatch } from '../askWatch';
import { lineOf } from '../lines';
import { panelOf } from '../panels';
import { crisisFor, requestName, withThe, type Crisis } from '../view';

let passed = 0;
let failed = 0;
function check(ok: unknown, what: string): void {
  if (ok) passed++;
  else {
    failed++;
    console.error(`  FAIL ${what}`);
  }
}

const def = getTheatre('gulf');
for (const side of [0, 1] as const) {
  const sim = new Simulation(matchConfigFor({ def, matchId: 'GOODWILL', matchSeed: 5, tickRateHz: 20, inputDelayTicks: 1, people: [{ id: 'me', name: 'Ann', countryId: def.sides[side].countryId, chairs: CHAIR_NAVY }] }));
  sim.step([]);
  const now = crisisFor(sim, 'me', CHAIR_NAVY, { x: 0, y: 0 })!;
  const later = (ticks: number, over: Partial<Crisis['view']> = {}): Crisis => ({ ...now, view: { ...now.view, tick: now.view.tick + ticks, ...over } });
  // Whatever stands so far, every one of them can be asked about.
  const cold = { ...now, view: { ...now.view, states: now.view.states.map((s) => ({ ...s, grant: [0, 0] as const })) } };
  const places = askPlaces(cold, CHAIR_PRESIDENT, 'court');
  check(places.length > 3, `side ${side}: only ${places.length} neighbours can be asked about`);
  for (const site of def.sites.filter((s) => s.stateId !== null)) {
    const at = { x: site.x, y: site.y };
    const state = def.states.find((s) => s.id === site.stateId)!;
    const on = (text: string | null | undefined, what: string) => {
      const name = withThe(state.name);
      const rest = text?.replaceAll(name, '');
      check(text?.includes(name) && !/ base|port|terminal|garrison|anchorage|\bhis\b|\bher\b/.test(rest!), `side ${side}, ${site.name}, ${what}: "${text}"`);
    };
    on(lineOf(now, { tick: 1, kind: 'request', id: 'court', chair: CHAIR_PRESIDENT, side, x: at.x, y: at.y } as unknown as TheatreNews)?.text, 'the bot takes it on');
    on(requestName(now, 'court', at), 'the row of a request');
    on(panelOf(later(1, { requests: [{ id: 1, chair: CHAIR_PRESIDENT, forChair: CHAIR_NAVY, ask: 'court', target: at }] as unknown as Crisis['view']['requests'] }), 'cabinet').rows.find((r) => r.chair === CHAIR_PRESIDENT)?.note, 'the cabinet');
    const told = (chair: number, ticks: number, over: Partial<Crisis['view']>) => {
      const watch = new AskWatch();
      watch.sent(now, { chair, ask: 'court', target: at });
      return watch.step(later(ticks, over))[0]?.text;
    };
    const with_ = (over: object) => ({ states: now.view.states.map((s) => (s.id === state.id ? { ...s, ...over } : s)) });
    on(told(CHAIR_PRESIDENT, 5, with_({ envoyAt: now.view.tick + 400 })), 'the envoy');
    on(told(CHAIR_FINANCE, 5, with_({ aidAt: now.view.tick + 400 })), 'the aid');
    on(told(CHAIR_INTEL, 5, { ops: [{ id: 1, op: 'influence', stateId: state.id, target: at, startTick: now.view.tick + 1, endTick: now.view.tick + 300 }] as unknown as Crisis['view']['ops'] }), 'the people of Intelligence');
    if (cannot(later(4_000), { chair: CHAIR_INTEL, ask: 'court', target: at }) === null) on(told(CHAIR_INTEL, 4_000, {}), 'nothing came of it');
  }
}
console.log(`goodwill: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
