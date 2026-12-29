/** What test:play runs inside the page: installPlay is sent there as source, so it may use nothing outside itself. */
import type { AIController, AIDifficulty, Entity, LockstepTransport, Pathfinder } from '../src/engine';
import type { GameCommandInput } from '../src/shared/types';
import type { GameController } from '../src/app/play/[matchId]/game/controller';
import type { SeatWatch } from '../src/app/play/[matchId]/game/seatWatch';

/** One unit from taking its seat to losing it, seconds of the match. */
export interface Ride {
  typeId: string;
  /** From the first shot by it or at it to its end. */
  life: number;
  /** Of those, with an armed enemy in sight within nine tiles. */
  contact: number;
  fell: boolean;
  kills: number;
  /** Smallest share of its hull left before the end, and times it went from under a half to over three quarters. */
  lowest: number;
  mended: number;
  /** Hull won back in all, percent of a whole one. */
  regained: number;
  /** Seconds with the cover mark up, and shells announced. */
  cover: number;
  shells: number;
}

export interface Report {
  minute: number;
  finished: boolean;
  won: boolean;
  /** The player's nation is beaten, while others may play on. */
  beaten: boolean;
  riding: string | null;
  fallen: boolean;
  /** A tank of the player's waits for a driver. */
  tank: boolean;
  /** Units in sight that fired or were hit in the last five seconds and are one fight with some of the player's; the largest in every two minutes. */
  fight: number;
  largest: number[];
  own: number[];
  enemy: number[];
  lost: number;
  destroyed: number;
  bank: number;
  rides: Ride[];
  /** Shells on their way and the cover mark, now. */
  shells: number;
  cover: boolean;
  contact: boolean;
  hull: number;
}

export interface Framed {
  units: number;
  /** Share of the fight in the part of the view that no panel covers. */
  inView: number;
  /** Units in the fight the game chose to show. */
  chosen: number;
  /** Share of it that is also in the fight the game chose to show; under a half it went to another one. */
  same: number;
  footPx: number;
  machinePx: number;
  /** Share of the frames of the last second that took over 25 ms. */
  slow: number;
}

/** What the driver's hands do until the next decision. */
export interface Hands {
  keys: string[];
  fire: boolean;
  smoke: boolean;
}

export type Play = 'careful' | 'careless';

export interface PlayProbe {
  landed(): boolean;
  /** An AI of this level builds and commands for the player; the clock runs at `speed` times real time (1 online, where the relay keeps the time). */
  begin(level: AIDifficulty, speed: number): void;
  report(): Report;
  /** Select the best tank to drive, so that V takes it. */
  pick(): void;
  drive(play: Play): Hands;
  /** Before Space: remembers the largest fight as it is, and runs the clock at real time so that it is still that one when the view arrives. */
  look(): void;
  /** What the view shows of that fight; the clock runs fast again. */
  framed(): Framed;
}

export function installPlay({ seed, old }: { seed: number | null; old: boolean }): void {
  const S = 256;
  const TICKS = 20;
  const real = crypto.getRandomValues.bind(crypto);
  // One number is asked for at a time only for the match and its seed: the same match every time. Online (null) the relay picks
  // the seed, and Next numbers its page loads this way: two loads with one number never finish.
  if (seed !== null) crypto.getRandomValues = ((a: Uint32Array) => (a instanceof Uint32Array && a.length === 1 ? a.fill(seed) : real(a))) as typeof crypto.getRandomValues;

  if (old) {
    // The same match by the rules before bigger fights.
    const keep = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      keep.call(this, key, value.replace(',"bigFights":true', ''));
    };
  }

  const game = () => (window as { __game?: GameController }).__game;
  const need = (): GameController => {
    const g = game();
    if (!g || g.isDisposed) throw new Error('no match on this page');
    return g;
  };
  const far = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y) / S;
  const armed = (g: GameController) => g.sim.state.entities.filter((e) => e.kind === 'unit' && e.hp > 0 && e.transportId === null && g.sim.getUnitDef(e)?.weapon);
  const TANKS = ['heavy_tank', 'light_tank'];
  const FIGHT = 9;
  const LINK = 6;

  /** The largest fight in sight that some of the player's units are in. */
  const largestNow = (g: GameController): Entity[] => {
    const { sim } = g;
    const vis = sim.getVisibility(g.localNationId);
    const rest = new Set(armed(g).filter((e) => Math.max(e.lastFireTick, e.lastHitTick) > Math.max(0, sim.tick - 100) && (e.ownerId === g.localNationId || vis[Math.floor(e.y / S) * sim.state.width + Math.floor(e.x / S)] === 2)));
    let most: Entity[] = [];
    // Whoever is near, or shoots or is shot at by, one of a fight belongs to it.
    for (const first of rest) {
      rest.delete(first);
      const one = [first];
      for (let i = 0; i < one.length; i++)
        for (const o of rest)
          if (far(one[i], o) <= LINK || (o.lastFireTargetId === one[i].id && o.lastFireTick > sim.tick - 100) || (one[i].lastFireTargetId === o.id && one[i].lastFireTick > sim.tick - 100)) {
            rest.delete(o);
            one.push(o);
          }
      if (one.length > most.length && one.some((o) => o.ownerId === g.localNationId)) most = one;
    }
    return most;
  };

  let watched: GameController | null = null;
  let lookedTick = -1;
  let fight: Entity[] = [];
  let asked: number[] = [];
  let shown: number[] = [];
  let fast = 100;
  let ride: (Ride & { id: number; met: number; kills0: number; hurt: boolean; share: number; seen: Set<number> }) | null = null;
  const rides: Ride[] = [];
  const largest: number[] = [];
  const own: number[] = [];
  const enemy: number[] = [];
  const alive = new Map<number, boolean>();
  let lost = 0;
  let destroyed = 0;
  let gaps: number[] = [];
  let last = -1;
  let contact = false;
  let away = false;
  let quietSince = 0;

  const seatOf = (g: GameController) => (g as unknown as { seatWatch: SeatWatch }).seatWatch;
  const foesInSight = (g: GameController): Entity[] => {
    const vis = g.sim.getVisibility(g.localNationId);
    const { width } = g.sim.state;
    return armed(g).filter((e) => g.sim.isHostile(g.localNationId, e.ownerId) && vis[Math.floor(e.y / S) * width + Math.floor(e.x / S)] === 2);
  };

  const closeRide = (tick: number, fell: boolean) => {
    if (!ride) return;
    const { typeId, contact: near, kills, lowest, mended, regained, cover, shells } = ride;
    if (ride.met >= 0) rides.push({ typeId, life: (tick - ride.met) / TICKS, contact: near, fell, kills, lowest, mended, regained, cover, shells });
    ride = null;
  };
  const watch = (t: number) => {
    requestAnimationFrame(watch);
    const g = game();
    if (!g || g !== watched || g.isDisposed) return;
    if (last > 0) gaps.push(t - last);
    if (gaps.length > 60) gaps = gaps.slice(-60);
    last = t;
    const { sim } = g;
    const step = sim.tick - lookedTick;
    if (step <= 0) return;
    lookedTick = sim.tick;
    const units = armed(g);
    const now = new Set(units.map((e) => e.id));
    for (const [id, mine] of alive) {
      if (now.has(id) || (sim.getEntity(id)?.hp ?? 0) > 0) continue;
      alive.delete(id);
      if (mine) lost++;
      else destroyed++;
    }
    for (const e of units) alive.set(e.id, e.ownerId === g.localNationId);
    if (Math.floor(sim.tick / 40) !== Math.floor((sim.tick - step) / 40)) {
      fight = largestNow(g);
      const k = Math.floor(sim.tick / (TICKS * 120));
      largest[k] = Math.max(largest[k] ?? 0, fight.length);
      own[k] = units.filter((e) => e.ownerId === g.localNationId).length;
      enemy[k] = units.length - own[k];
    }
    const p = g.views.pilot;
    const u = p && !g.views.mourning ? p.unit : undefined;
    if (ride && ride.id !== u?.id) closeRide(sim.tick, (sim.getEntity(ride.id)?.hp ?? 0) <= 0);
    contact = false;
    if (!u) return;
    if (!ride) {
      ride = { id: u.id, met: -1, kills0: u.kills, hurt: false, share: u.hp / u.maxHp, seen: new Set(), typeId: u.typeId, life: 0, contact: 0, fell: false, kills: 0, lowest: 100, mended: 0, regained: 0, cover: 0, shells: 0 };
      away = false;
    }
    if (ride.met < 0 && Math.max(u.lastHitTick, u.lastFireTick) >= sim.tick - step) ride.met = sim.tick;
    const share = u.hp / u.maxHp;
    ride.kills = u.kills - ride.kills0;
    ride.lowest = Math.min(ride.lowest, Math.round(share * 100));
    ride.regained += Math.max(0, share - ride.share) * 100;
    ride.share = share;
    if (share < 0.5) ride.hurt = true;
    else if (ride.hurt && share > 0.75) {
      ride.hurt = false;
      ride.mended++;
    }
    contact = foesInSight(g).some((e) => far(e, u) <= FIGHT);
    if (contact && ride.met >= 0) ride.contact += step / TICKS;
    const seat = seatOf(g);
    if (seat.cover) ride.cover += step / TICKS;
    for (const s of seat.shells) {
      if (s.targetId !== u.id || ride.seen.has(s.firedTick)) continue;
      ride.seen.add(s.firedTick);
      ride.shells++;
    }
  };
  requestAnimationFrame(watch);

  /** The first turn of a walkable way there. */
  const wayTo = (g: GameController, u: Entity, to: { x: number; y: number }): { x: number; y: number } => {
    const inside = g.sim as unknown as { pathfinder: Pathfinder; passFor(e: Entity): (i: number) => boolean };
    const W = g.sim.state.width;
    const at = (p: { x: number; y: number }) => Math.floor(p.y / S) * W + Math.floor(p.x / S);
    const way = inside.pathfinder.findPath(at(u), at(to), inside.passFor(u), 20_000);
    const next = way[Math.min(2, way.length - 1)];
    return next === undefined ? to : { x: (next % W) * S + S / 2, y: Math.floor(next / W) * S + S / 2 };
  };

  const api: PlayProbe = {
    landed: () => (game()?.views.battle?.world as unknown as { stage?: string } | undefined)?.stage === 'drawing',
    begin: (level, speed) => {
      const g = need();
      const loop = g.loop as unknown as { _speedPct: number; transport: LockstepTransport & { bots?: AIController[] } };
      const { transport } = loop;
      const Ai = (transport.bots ?? (g.loop.ai as unknown as { bots: AIController[] }).bots)[0].constructor as typeof AIController;
      const mine = new Ai(g.sim, g.localNationId, level);
      if (transport.bots) {
        const submit = transport.submit.bind(transport);
        let seq = 1_000_000;
        transport.submit = (tick, commands) => submit(tick, [...commands, ...mine.update().map((c) => ({ ...c, seq: seq++ }) as GameCommandInput)]);
      } else {
        // Online its orders go to the relay like the player's own.
        const stepped = g.loop.onStepped;
        g.loop.onStepped = (tick, ran) => {
          stepped?.(tick, ran);
          for (const c of mine.update()) g.loop.issue(c);
        };
      }
      fast = speed * 100;
      loop._speedPct = fast;
      const { views } = g;
      const frame = views.frameFight.bind(views);
      views.frameFight = (f) => {
        shown = (f as readonly { id?: number }[]).flatMap((u) => u.id ?? []);
        frame(f);
      };
      watched = g;
      lookedTick = g.sim.tick;
    },
    report: () => {
      const g = need();
      const { sim } = g;
      const finished = sim.state.phase === 'finished';
      const me = sim.findPlayer(g.localNationId)!;
      if (finished || me.defeated) closeRide(sim.tick, false);
      const u = g.views.mourning ? undefined : g.views.pilot?.unit;
      const seat = seatOf(g);
      return {
        minute: sim.tick / TICKS / 60,
        finished,
        won: finished && (sim.state.winnerMask & (1 << me.index)) !== 0,
        beaten: me.defeated,
        riding: u?.typeId ?? null,
        fallen: g.views.mourning,
        tank: armed(g).some((e) => e.ownerId === me.id && TANKS.includes(e.typeId)),
        fight: fight.length,
        largest,
        own,
        enemy,
        lost,
        destroyed,
        bank: me.credits,
        rides,
        shells: u ? seat.shells.length : 0,
        cover: !!u && !!seat.cover,
        contact,
        hull: u ? Math.round((100 * u.hp) / u.maxHp) : 0,
      };
    },
    pick: () => {
      const g = need();
      const mine = armed(g).filter((e) => e.ownerId === g.localNationId && TANKS.includes(e.typeId));
      // The one that is nearest to the fighting, and whole.
      const at = fight[0] ?? mine[0];
      const best = mine.sort((a, b) => far(a, at) - 30 * (a.hp / a.maxHp) - (far(b, at) - 30 * (b.hp / b.maxHp)) || a.id - b.id)[0];
      if (!best) return;
      const { selection } = g as unknown as { selection: Set<number> };
      selection.clear();
      selection.add(best.id);
    },
    drive: (play) => {
      const g = need();
      const p = g.views.pilot;
      const u = p?.unit;
      const hands: Hands = { keys: [], fire: false, smoke: false };
      if (!p || !u || g.views.mourning) return hands;
      const { sim } = g;
      const eye = (p as unknown as { eyes: { eye: { x: number; y: number; z: number } } }).eyes.eye;
      const weapon = p.weaponOf(u);
      const reach = (e: Entity) => (sim.getUnitDef(e)?.weapon?.rangeTiles ?? 0) + 0.5;
      const foes = foesInSight(g).sort((a, b) => far(a, u) - far(b, u) || a.id - b.id);
      const vis = sim.getVisibility(g.localNationId);
      const seen = (e: Entity) => vis[Math.floor((e.y + (e.tileH * S) / 2) / S) * sim.state.width + Math.floor((e.x + (e.tileW * S) / 2) / S)] === 2;
      const buildings = sim.state.entities.filter((e) => e.kind === 'structure' && e.hp > 0 && sim.isHostile(g.localNationId, e.ownerId) && !sim.isTechStructure(e)).sort((a, b) => far(a, u) - far(b, u));
      const range = weapon?.rangeTiles ?? 6;
      const threat = foes.some((e) => far(e, u) <= reach(e) + 1.5);
      if (threat || u.lastHitTick > sim.tick - 40) quietSince = sim.tick;
      const share = u.hp / u.maxHp;
      if (!away && share < 0.34) away = true;
      // Mended, or nothing has come of it for half a minute.
      if (away && (share > 0.75 || sim.tick - quietSince > 600)) away = false;
      const target = foes.find((e) => far(e, u) <= range && !e.flight && weapon?.targets.includes(e.layer)) ?? buildings.find((e) => far(e, u) <= range - 1 && seen(e)) ?? null;

      /** Where the hull should go; null = stand. */
      let to: { x: number; y: number } | null = null;
      const home = sim.state.entities.find((e) => e.kind === 'structure' && e.hp > 0 && e.ownerId === g.localNationId);
      const near = foes[0];
      if (play === 'careless') to = near ?? buildings[0] ?? null;
      else if (away) to = threat || foes.some((e) => far(e, u) <= reach(e) + 5) ? (home ?? null) : null;
      else {
        const shell = seatOf(g).shells.find((s) => Math.hypot(s.x - u.x, s.y - u.y) < 2 * S);
        const cover = seatOf(g).cover;
        if (shell) to = { x: u.x + (u.y - shell.y || 1) * 3 + S, y: u.y - (u.x - shell.x) * 3 + S };
        else if (cover && share < 0.67) to = { x: cover.x * S, y: cover.y * S };
        else if (near && far(near, u) < range - 2.5) to = { x: 2 * u.x - near.x, y: 2 * u.y - near.y };
        else if (!near || far(near, u) > range - 0.5) {
          // With the army, not ahead of it: to where most of its fighting units are, nearest to the enemy.
          const friends = armed(g).filter((e) => e.ownerId === g.localNationId && e.id !== u.id && e.layer === 'ground' && !e.naval);
          const goal = near ?? buildings[0];
          const crowd = (e: Entity) => friends.filter((o) => far(e, o) <= 7).length;
          const lead = friends.filter((e) => crowd(e) >= 4).sort((a, b) => far(a, goal ?? a) - far(b, goal ?? b))[0];
          if (near && lead && far(lead, u) < 10) to = near;
          else if (lead && far(lead, u) > 3) to = lead;
        }
      }
      // Look at the target, else along the way.
      const way = to && far(to, u) > 0.4 ? (threat && !away ? to : wayTo(g, u, to)) : null;
      const middle = { x: 0, y: 0, z: 0 };
      let yaw = p.lookYaw;
      let pitch = -0.06;
      if (target) {
        p.middle(target, middle);
        if (p.lead.entity === target) [middle.x, middle.y, middle.z] = [p.lead.x, p.lead.y, p.lead.z];
        yaw = Math.atan2(middle.z - eye.z, middle.x - eye.x);
        pitch = Math.atan2(middle.y - eye.y, Math.hypot(middle.x - eye.x, middle.z - eye.z));
      } else if (near) yaw = Math.atan2(near.y - u.y, near.x - u.x);
      else if (way) yaw = Math.atan2(way.y - u.y, way.x - u.x);
      const shake = () => (Math.random() - 0.5) * 0.024;
      const turn = yaw + shake() - p.lookYaw;
      p.turn(Math.atan2(Math.sin(turn), Math.cos(turn)) * 0.7, pitch + shake() / 2 - p.lookPitch);
      if (way) {
        const off = Math.atan2(way.y - u.y, way.x - u.x) - p.lookYaw;
        const [ahead, side] = [Math.cos(off), Math.sin(off)];
        if (ahead > 0.38) hands.keys.push('w');
        if (ahead < -0.38) hands.keys.push('s');
        if (side > 0.38) hands.keys.push('d');
        if (side < -0.38) hands.keys.push('a');
      }
      hands.fire = target !== null && p.sighted.entity !== null && p.sighted.inRange;
      hands.smoke = play === 'careful' && threat && u.lastHitTick > sim.tick - 30 && share < 0.8 && p.ability()?.wait === 0;
      return hands;
    },
    look: () => {
      asked = largestNow(need()).map((e) => e.id);
      shown = [];
      (need().loop as unknown as { _speedPct: number })._speedPct = 100;
    },
    framed: () => {
      const g = need();
      (g.loop as unknown as { _speedPct: number })._speedPct = fast;
      const battle = g.views.battle!;
      const { sim } = g;
      const { clientWidth: W, clientHeight: H } = battle.world.canvas;
      const px = { foot: [] as number[], machine: [] as number[] };
      const here = asked.flatMap((id) => sim.getEntity(id) ?? []).filter((e) => e.hp > 0);
      const { insets } = g.cam;
      let inView = 0;
      for (const e of here) {
        const at = battle.toScreen(e.x / S, e.y / S);
        if (at.x > 0 && at.x < W && at.y > (insets?.top ?? 0) && at.y < H - (insets?.bottom ?? 0)) inView++;
        const size = battle.unitSize(e);
        if (size) px[sim.getUnitDef(e)?.category === 'infantry' ? 'foot' : 'machine'].push(size.height * battle.pxPerTile(e.x / S, e.y / S));
      }
      const middle = (a: number[]) => Math.round(a.sort((x, y) => x - y)[a.length >> 1] ?? 0);
      return { units: here.length, inView: here.length ? inView / here.length : 0, chosen: shown.length, same: here.filter((e) => shown.includes(e.id)).length / Math.max(1, here.length), footPx: middle(px.foot), machinePx: middle(px.machine), slow: gaps.filter((t) => t > 25).length / Math.max(1, gaps.length) };
    },
  };
  (window as unknown as { __play: PlayProbe }).__play = api;
}
