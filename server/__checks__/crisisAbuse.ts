/**
 * Somebody wants to spoil a World Crisis for the others, or his line does it for him. One case for each way that worked once
 * (review of online play, December 2026); each of them failed before its fix. Part of `npm run test:relay`.
 */
import { CHAIR_DEFENCE, CHAIR_NAVY, CHAIR_PRESIDENT } from '../../src/config/theatre';
import type { ServerMessage } from '../../src/shared/types';
import { filterWords } from '../wordFilter';
import { MOST_WAIT_S, World, chairs, check, crisisRoom, runCases, start, type Person } from './crisisWorld';

const cases: [string, () => void][] = [];
const test = (name: string, body: () => void) => cases.push([name, body]);

const nextTick = (w: World, code: string) => w.relay.tickLogStats(code)!.nextTick;
/** Seconds the others stood still while `each` ran before every tick of `seconds`. */
function waited(w: World, code: string, seconds: number, each: (tick: number) => void): number {
  const from = nextTick(w, code);
  for (let i = 0; i < seconds * 20; i++) {
    each(i);
    w.step();
  }
  return seconds - (nextTick(w, code) - from) / 20;
}
const delays = (p: Person) => p.inbox.flatMap((m) => (m.type === 'TICK' && m.delay !== undefined ? [m.delay] : []));

test('1: the length of a chat line or a name costs the relay nothing', () => {
  const w = new World();
  const { people } = crisisRoom(w, ['Ann', 'Ben']);
  const long = [`${'!'.repeat(16_000)}a`, `${'6'.repeat(16_000)}a`, 'f '.repeat(8_000), 'a.'.repeat(8_000), `${'a'.repeat(15_999)}*`];
  const t0 = performance.now();
  for (let i = 0; i < 20; i++) for (const text of long) people[0].send({ type: 'CHAT', text });
  for (const text of long) filterWords(text);
  const ms = (performance.now() - t0) / 105;
  check(ms < 5, `${ms.toFixed(1)} ms for one line of 16 KB`);
});

test('2: joining again and again does not make the relay send the whole war each time', () => {
  const w = new World();
  const { people, code } = crisisRoom(w, ['Ann', 'Ben']);
  start(people);
  w.steps(60_000);
  const eve = w.person('Eve');
  let most = 0;
  let joins = 0;
  for (let i = 0; i < 60 * 20; i++) {
    eve.inbox = [];
    if (eve.loop) eve.leave();
    eve.ask('JOIN_ROOM', { matchId: code });
    joins += eve.inbox.filter((m) => m.type === 'REJOINED').length;
    w.step();
    most = Math.max(most, eve.inbox.filter((m) => m.type === 'TICK').length);
  }
  check(joins <= 12, `${joins} joins in a minute`);
  check(most <= 2_500, `${most} ticks sent at once`);
  check(eve.errors.at(-1) === 'RATE_LIMITED', 'and he is told why');
});

for (const press of [false, true])
  test(`3: a reconnect that only says it is catching up stops nobody${press ? ', and may be tried again' : ''}`, () => {
    const w = new World();
    const { people, code } = crisisRoom(w, ['Ann', 'Ben', 'Cem', 'Mal']);
    const mal = people[3];
    start(people);
    w.steps(10_000);
    let total = 0;
    for (let round = 0; round < (press ? 3 : 1); round++) {
      if (!mal.online || !mal.loop) break;
      const { matchId } = mal.config!;
      const [seat, token] = [mal.id, mal.token];
      mal.drop();
      mal.frozen = true;
      mal.dial();
      const at = nextTick(w, code);
      mal.ask('REJOIN', { matchId, seat, token, lastTick: at - 21, submittedThrough: -1 });
      let replayed = at - 20;
      total += waited(w, code, 60, (i) => {
        if (mal.online && i % 300 === 0) mal.send({ type: 'PING', clientTime: 0, replayedTick: replayed++ });
      });
      mal.frozen = false;
      if (!mal.online) mal.rejoin(false);
      w.steps(15_000);
    }
    check(total <= MOST_WAIT_S, `the others waited ${total.toFixed(1)} s`);
  });

test('4: neither does going silent, leaving and joining again', () => {
  const w = new World();
  const { people, code } = crisisRoom(w, ['Ann', 'Ben', 'Cem', 'Dee']);
  start(people);
  w.steps(40_000);
  const eve = w.person('Eve');
  eve.dial(200);
  let since = 0;
  const cost = waited(w, code, 300, () => {
    if (!eve.online) {
      eve.dial(200);
      eve.loop = null;
    }
    if (!eve.loop) {
      eve.frozen = false;
      eve.ask('JOIN_ROOM', { matchId: code, countryId: 'iran' });
      since = 0;
    } else if (eve.playing && !since) {
      eve.frozen = true;
      since = w.now;
    } else if (since && w.now - since >= 4_800) eve.leave();
  });
  check(cost <= MOST_WAIT_S, `the others waited ${cost.toFixed(1)} s of 300`);
});

test('5: nor a stop that is always just short enough', () => {
  const w = new World();
  const { people, code } = crisisRoom(w, ['Ann', 'Ben', 'Cem', 'Mal']);
  const mal = people[3];
  start(people);
  w.steps(40_000);
  const cost = waited(w, code, 600, (i) => {
    mal.frozen = i % 410 < 78;
    if (!mal.online) mal.rejoin(false);
  });
  check(cost <= MOST_WAIT_S, `the others waited ${cost.toFixed(1)} s of 600`);
});

test('6: a false state hash warns its sender and nobody else', () => {
  const w = new World();
  const { people } = crisisRoom(w, ['Ann', 'Ben', 'Cem', 'Dee', 'Eve', 'Mal']);
  start(people);
  const mal = people[5];
  mal.lie = 1;
  mal.mayDesync = true;
  w.steps(20_000);
  check(mal.desyncs > 0, 'he is told');
});

test('7: extra tabs are no extra voices', () => {
  const w = new World();
  const { people, code } = crisisRoom(w, ['Ann', 'Ben', 'Cem'], { listed: true });
  start(people);
  w.steps(5_000);
  const tabs = Array.from({ length: 5 }, (_, i) => w.person(`Guest ${i}`));
  for (const t of tabs) {
    t.dial(200);
    t.ask('JOIN_ROOM', { matchId: code });
  }
  w.steps(5_000);
  for (const p of people) for (const t of tabs) t.send({ type: 'KICK', seat: p.id });
  check(people[0].notes.filter((t) => /asks to remove Ben/.test(t)).length === 1, 'and are told once');
  check(people.every((p) => p.playing && p.removedBy === null), `removed: ${people.map((p) => p.removedBy)}`);
  // Two real people still can remove one of the three others.
  for (const p of people) p.send({ type: 'KICK', seat: tabs[0].id });
  check(tabs[0].removedBy !== null, 'the people can remove one of the tabs');
});

test('8: a flood of orders does not end reloading and joining', () => {
  const w = new World({ inboundLimit: undefined });
  const { people, code } = crisisRoom(w, ['Ann', 'Ben', 'Mal']);
  const [, ben, mal] = people;
  start(people);
  w.steps(5_000);
  for (let i = 0; i < 200 * 20; i++) {
    if (mal.playing) for (let k = 0; k < 64; k++) mal.inject.push({ type: 'PRESENT', seq: k });
    w.step();
  }
  const log = w.relay.tickLogStats(code)!;
  check(log.ticks === log.nextTick && log.bytes < 3e6, `${log.ticks} of ${log.nextTick} ticks, ${(log.bytes / 1e6).toFixed(1)} MB`);
  ben.drop();
  w.steps(500);
  ben.rejoin(true);
  const cem = w.person('Cem');
  cem.ask('JOIN_ROOM', { matchId: code });
  w.steps(8_000);
  check(ben.playing && cem.playing, `reload ${ben.errors}, newcomer ${cem.errors}`);
});

test('9: somebody alone in a war cannot report the empty side as beaten', () => {
  const w = new World();
  const { people, code } = crisisRoom(w, ['Mal'], { listed: true });
  start(people);
  w.steps(2_000);
  people[0].send({ type: 'REPORT_EVENT', events: [{ kind: 'player_defeated', playerId: 'n-iran' }] });
  const ben = w.person('Ben');
  ben.ask('JOIN_ROOM', { matchId: code, countryId: 'iran' });
  w.steps(5_000);
  let heard = 0;
  for (let s = 0; s < 240; s += 2) {
    ben.issue({ type: 'BUY', item: 'drone', count: 1 });
    w.steps(2_000);
    heard += ben.inbox.filter((m) => m.type === 'TICK' && m.commands.some((c) => c.playerId === ben.id)).length;
    ben.inbox = [];
  }
  check(heard === 120 && ben.errors.length === 0, `${heard} of 120 orders let through, ${ben.errors}`);
});

test('10: nobody has the name of a bot, of an office or of the game, or a name that looks like another', () => {
  const w = new World();
  const given = (name: string) => {
    const { people } = crisisRoom(w, ['Alice', name]);
    return people[0].lobby!.players[1].name;
  };
  for (const n of ['Navy (bot)', 'Defence (bot)', 'President (bot)', 'Ann (bot)', 'Relay server', 'System message', 'Intel', 'Moderator 2', 'N\u0430vy (bot)']) check(given(n) === 'Commander', `${n} -> ${given(n)}`);
  check(given('\u039davy') === 'Commander', 'Greek capital nu');
  // Cyrillic a and i, palochka, Greek capital alpha, Armenian o.
  for (const n of ['\u0410lice', 'Al\u0456ce', 'A\u04cfice', '\u0391lice']) check(/^Alice \(\d\)$/.test(given(n)), `${n} -> ${given(n)}`);
  check(given('B\u0585b') === 'Bob' && !/\u13aa/.test(given('\u13aalice')), 'one name, one alphabet');
  for (const n of ['Robot', 'Navy Blue', 'Groundhog', '\u0412\u043e\u043b\u043a', '\u0391\u03bb\u03ad\u03be\u03b7\u03c2', '\u738b\u4f1f', 'Zo\u00eb', 'Air Wolf', 'Badbot (EU)']) check(given(n) === n, `${n} -> ${given(n)}`);
});

test('11: a person is known by himself, not by his seat (src/lib/muted.ts mutes by this)', () => {
  const w = new World();
  const { people, code } = crisisRoom(w, ['Ann', 'Ben', 'Troll']);
  const [ann, , troll] = people;
  start(people);
  w.steps(3_000);
  const person = (p: Person) => ann.lobby!.players.find((q) => q.id === p.id)?.person;
  const lastLine = () => ann.inbox.filter((m): m is Extract<ServerMessage, { type: 'CHAT_MESSAGE' }> => m.type === 'CHAT_MESSAGE' && m.fromId !== null).at(-1)!;
  const seat = troll.id;
  const his = person(troll);
  troll.leave();
  w.steps(3_000);
  const dee = w.person('Dee');
  dee.ask('JOIN_ROOM', { matchId: code, countryId: 'usa' });
  w.steps(4_000);
  dee.send({ type: 'CHAT', text: 'hello', channel: 'all' });
  check(his !== undefined && dee.id === seat && person(dee) !== his && lastLine().person === person(dee), 'whoever takes the seat is another');
  troll.ask('JOIN_ROOM', { matchId: code, countryId: 'usa', name: 'Trol' });
  w.steps(4_000);
  troll.send({ type: 'CHAT', text: 'me again', channel: 'all' });
  check(troll.playing && troll.id !== seat && person(troll) === his && lastLine().person === his, 'and he is the same, on another seat under another name');
  // The same after a new connection from his address.
  troll.leave();
  w.steps(1_000);
  troll.dial(2);
  troll.ask('JOIN_ROOM', { matchId: code, countryId: 'usa', name: 'Tro' });
  check(person(troll) === his, 'a new connection does not change that');
});

test('12: two connections do not get around being removed, and a housemate stays', () => {
  const w = new World();
  const { people, code } = crisisRoom(w, ['Ann', 'Ben', 'Cem', 'Dee']);
  start(people);
  w.steps(3_000);
  const pair = [w.person('Eve'), w.person('Eva')];
  const join = (p: Person) => {
    p.dial(200);
    p.loop = null;
    p.removedBy = null;
    p.ask('JOIN_ROOM', { matchId: code });
    w.steps(4_000);
  };
  const remove = (p: Person) => people.forEach((q) => p.removedBy === null && q.send({ type: 'KICK', seat: p.id }));
  pair.forEach(join);
  remove(pair[0]);
  check(pair[0].removedBy !== null && pair[1].playing, 'one goes, the other of that house stays');
  join(pair[0]);
  check(pair[0].playing, 'somebody of that house may still come');
  remove(pair[1]);
  join(pair[1]);
  check(!pair[1].playing && pair[1].errors.at(-1) === 'KICKED', 'the second removal closes the door');
});

test('13: a new connection brings no new chat limit', () => {
  const w = new World();
  const { people } = crisisRoom(w, ['Ann', 'Ben', 'Eve']);
  const [ann, , eve] = people;
  start(people);
  w.steps(2_000);
  ann.chat = [];
  for (let i = 0; i < 12; i++) {
    for (let k = 0; k < 6; k++) eve.send({ type: 'CHAT', text: `spam ${i}.${k}`, channel: 'all' });
    eve.drop();
    eve.rejoin(false);
    w.step();
  }
  check(ann.chat.length === 5, `${ann.chat.length} lines within a second`);
});

test('14: a false ping delays nobody, a real one still does', () => {
  const w = new World();
  const { people } = crisisRoom(w, ['Ann', 'Ben', 'Mal']);
  const [ann, , mal] = people;
  start(people);
  for (let s = 0; s < 60; s++) {
    if (s % 2 === 0) mal.send({ type: 'PING', clientTime: 0, rttMs: 9_999 });
    w.steps(1_000);
  }
  check(delays(ann).every((d) => d <= 4), `delays: ${delays(ann)}`);
  // A line that really needs 300 ms.
  mal.lagMs = 300;
  for (let s = 0; s < 20; s++) {
    if (s % 2 === 0) mal.send({ type: 'PING', clientTime: 0, rttMs: 300 });
    w.steps(1_000);
  }
  check(delays(ann).at(-1)! >= 6, `delays: ${delays(ann)}`);
});

test('15: somebody who sends no hash does not hide that another is out of step', () => {
  const w = new World();
  const { people } = crisisRoom(w, ['Ann', 'Ben', 'Cem', 'Mal']);
  const [, ben, , mal] = people;
  start(people);
  ben.lie = 1;
  ben.mayDesync = true;
  mal.silentAcks = true;
  w.steps(30_000);
  check(ben.desyncs >= 2, `Ben is told ${ben.desyncs} times`);
});

test('16: nobody pays for the bad line of somebody else in his house', () => {
  const w = new World();
  const { people, code } = crisisRoom(w, ['Ann', 'Ben', 'Cem', 'Mal']);
  const [ann, , , mal] = people;
  start(people);
  w.steps(4_000);
  const again = (p: Person, at: number) => {
    const { matchId } = p.config!;
    const [seat, token] = [p.id, p.token];
    p.dial(at);
    p.ask('REJOIN', { matchId, seat, token, lastTick: nextTick(w, code) - 1, submittedThrough: -1 });
  };
  mal.drop();
  w.steps(200);
  again(mal, 99);
  w.steps(2_000);
  mal.drop();
  w.steps(500);
  again(mal, 99);
  w.steps(2_000);
  const sis = w.person('Sis');
  sis.dial(99);
  sis.ask('JOIN_ROOM', { matchId: code, countryId: 'iran' });
  w.steps(4_000);
  for (let i = 0; i < 2; i++) {
    mal.drop();
    w.steps(500);
    again(mal, 99);
    w.steps(2_000);
  }
  check(sis.playing, 'she plays');
  ann.send({ type: 'KICK', seat: sis.id });
  check(sis.removedBy === null, `and is not removed for his line: ${sis.removedBy}`);
});

test('17: a reload right after a return costs no chair', () => {
  const w = new World();
  const { people } = crisisRoom(w, ['Ann', 'Ben', 'Cem', 'Dee']);
  const [, ben, cem] = people;
  ben.send({ type: 'CLAIM_ROLES', roles: CHAIR_PRESIDENT | CHAIR_NAVY | CHAIR_DEFENCE });
  start(people);
  w.steps(3_000);
  const mine = chairs(ben);
  ben.drop();
  w.steps(6_000);
  cem.frozen = true;
  w.steps(1_000);
  ben.rejoin(false);
  w.steps(500);
  ben.drop();
  w.steps(200);
  ben.rejoin(true);
  cem.frozen = false;
  w.steps(12_000);
  check(ben.playing && chairs(ben) === mine, `he had ${mine} and has ${ben.playing ? chairs(ben) : 'nothing'}`);
});

test('18: one silent page does not keep the others from regrouping after the war', () => {
  const w = new World();
  const { people } = crisisRoom(w, ['Ann', 'Ben', 'Cem', 'Mal']);
  const [ann, ben, cem, mal] = people;
  start(people);
  w.steps(3_000);
  ann.send({ type: 'REGROUP' });
  check(ann.errors.join() === 'WRONG_PHASE', 'not before the end');
  for (const p of [ann, ben, cem]) p.send({ type: 'REPORT_EVENT', events: [{ kind: 'match_over', winnerId: 'n-usa', winnerIds: ['n-usa'] }] });
  ann.send({ type: 'REGROUP' });
  check(ann.errors.length === 1 && ann.lobby!.phase === 'waiting', `Ann: ${ann.errors}`);
  const offered = (p: Person) => p.inbox.some((m) => m.type === 'REGROUP_OFFER' && m.code === ann.lobby!.matchId);
  check(offered(ben) && offered(cem) && !offered(mal), 'those who saw the end are invited');
});

test('19: more space between the letters does not get a word past the filter', () => {
  for (const t of ['you fu  ck', 'fu   ck off', 'nig  ger', 'f  u  c  k']) check(filterWords(t).includes('***'), `${t} passes`);
});

test('20: a malformed wish seats nobody halfway', () => {
  const w = new World();
  const { people, code } = crisisRoom(w, ['Ann', 'Ben']);
  const eve = w.person('Eve');
  for (const chair of [{ toString: 1, valueOf: 1 }, [16], '16', null]) {
    eve.ask('JOIN_ROOM', { matchId: code, chair });
    check(eve.errors.length === 0 && people[0].lobby!.players.some((p) => p.id === eve.id), `${JSON.stringify(chair)}: he is in, and everybody sees him`);
    eve.leave();
  }
  eve.ask('JOIN_ROOM', { matchId: code, countryId: { toString: 1 } });
  check(eve.errors.length === 0, 'the same for a side');
});

test('21: coming and going fills nobody\u2019s talk', () => {
  const w = new World({ lobbyRateLimit: undefined, inboundLimit: undefined });
  const { people, code } = crisisRoom(w, ['Ann', 'Ben', 'Cem']);
  const [ann, ben] = people;
  start(people);
  w.steps(5_000);
  ann.send({ type: 'CHAT', text: 'cover the strait', channel: 'all' });
  ben.send({ type: 'CHAT', text: 'on my way', channel: 'all' });
  const eve = w.person('Eve');
  ann.notes = [];
  for (let i = 0; i < 30 * 20; i++) {
    if (eve.loop) eve.leave();
    eve.ask('JOIN_ROOM', { matchId: code, name: `BUY GOLD ${i}` });
    w.step();
  }
  check(ann.notes.length <= 8, `${ann.notes.length} lines in 30 s`);
  const fay = w.person('Fay');
  fay.ask('JOIN_ROOM', { matchId: code });
  check(fay.chat.join() === 'cover the strait,on my way', `a newcomer reads what people said: ${fay.chat}`);
});

test('22: the war stands still while nobody is connected, also when the last one drops twice', () => {
  const w = new World();
  const { people, code } = crisisRoom(w, ['Ann']);
  const [ann] = people;
  start(people);
  w.steps(60_000);
  ann.drop();
  w.steps(500);
  ann.rejoin(true);
  ann.frozen = true;
  w.steps(500);
  ann.drop();
  const at = nextTick(w, code);
  w.steps(20_000);
  check(nextTick(w, code) - at <= 3, `it ran ${nextTick(w, code) - at} ticks`);
  ann.frozen = false;
  ann.rejoin(true);
  w.steps(8_000);
  check(ann.playing && nextTick(w, code) - at > 100, 'and goes on when he is back');
});

test('23: whoever takes the seat of somebody who flooded the war with orders may give his own', () => {
  const w = new World({ inboundLimit: undefined });
  const { people, code } = crisisRoom(w, ['Ann', 'Ben', 'Mal']);
  const mal = people[2];
  start(people);
  w.steps(5_000);
  for (let i = 0; i < 20 * 20; i++) {
    for (let k = 0; k < 64; k++) mal.inject.push({ type: 'PRESENT', seq: k });
    w.step();
  }
  check(mal.errors.length > 0, 'the flood is refused');
  const seat = mal.id;
  mal.leave();
  w.steps(1_000);
  const cem = w.person('Cem');
  cem.ask('JOIN_ROOM', { matchId: code, countryId: 'usa' });
  w.steps(1_500);
  for (let i = 0; i < 20 && !cem.playing; i++) w.step();
  for (let i = 0; i < 6; i++) {
    for (let k = 0; k < 60; k++) cem.inject.push({ type: 'PRESENT', seq: k });
    w.step();
  }
  w.steps(300);
  check(cem.id === seat && cem.playing, 'he sits there');
  check(!cem.errors.includes('BAD_MESSAGE'), `his orders are refused: ${cem.errors}`);
});

test('24: no field of any message can stop the handler, whatever is in it', () => {
  // Each message, with one field after the other replaced by what a client of ours never sends.
  const whole: Record<string, object> = {
    CREATE_ROOM: { name: 'E', settings: { theatre: null, maxPlayers: 4, mapId: 'random', diplomacy: 'off', aiNations: [], maxSeatsPerNation: 2, partnerMode: 'off', mapEvents: true, listed: true }, reopen: 'ABCDE' },
    JOIN_ROOM: { matchId: 'CODE', name: 'E', countryId: 'usa', chair: 1 },
    JOIN_LISTED: { listingId: 'AAAAAAAA', name: 'E', countryId: 'usa', chair: 1 },
    QUICK_PLAY: { name: 'E', theatre: 'gulf', countryId: 'usa', chair: 1, held: { matchId: 'CODE', seat: 's', token: 't' } },
    CHECK_CODE: { code: 'CODE' },
    LIST_MATCHES: {},
    REJOIN: { matchId: 'CODE', seat: 'SEAT', token: 't', lastTick: -1, submittedThrough: -1 },
    REGROUP: { matchId: 'CODE', seat: 'SEAT', token: 't', watch: true },
    UPDATE_SETTINGS: { settings: { listed: true } },
    SELECT_COUNTRY: { countryId: 'usa' },
    REORDER_SLOTS: { order: ['usa', 'iran'] },
    CLAIM_ROLES: { roles: 1 },
    SELECT_PARTNER: { partnerId: null },
    LOCK_NATION: { locked: true },
    KICK: { seat: 'SEAT' },
    SET_READY: { ready: true },
    CHAT: { text: 'hi', channel: 'all', quick: 'yes' },
    MAP_PING: { x: 1, y: 1, channel: 'nation', mark: 'look' },
    SUBMIT_COMMANDS: { tick: 1, commands: [{ type: 'PRESENT', seq: 1 }] },
    TICK_ACK: { tick: 100, checksum: 1, parts: [1] },
    STOP_WAITING: { tick: 1 },
    REPORT_EVENT: { events: [{ kind: 'match_over', winnerId: null }] },
    PING: { clientTime: 1, rttMs: 1, replayedTick: 1 },
    SUBSCRIBE_FEED: { schema: 2 },
  };
  const trap = { toString: 1, valueOf: 1 };
  const junk = [trap, [trap], [[trap]], { length: 3 }, null, true, '', -1, 1e308, 0.5, [], {}];
  const said = console.error;
  const broken = new Set<string>();
  let at = '';
  console.error = (...a: unknown[]) => void broken.add(`${at}: ${a.map(String).join(' ').slice(0, 120)}`);
  try {
    for (const running of [false, true]) {
      const w = new World();
      const { people, code } = crisisRoom(w, ['Ann', 'Ben', 'Eve']);
      if (running) start(people);
      w.steps(2_000);
      const stranger = w.person('Zed');
      for (const [type, body] of Object.entries(whole))
        for (const path of Object.keys(body))
          for (const bad of junk) {
            const real = JSON.parse(JSON.stringify(body).replaceAll('CODE', code).replaceAll('SEAT', people[1].id)) as Record<string, unknown>;
            const variants: Record<string, unknown>[] = [{ ...real, [path]: bad }];
            const inner = real[path];
            if (inner !== null && typeof inner === 'object' && !Array.isArray(inner)) for (const k of Object.keys(inner)) variants.push({ ...real, [path]: { ...inner, [k]: bad } });
            if (Array.isArray(inner) && inner.length > 0 && typeof inner[0] === 'object') for (const k of Object.keys(inner[0] as object)) variants.push({ ...real, [path]: [{ ...(inner[0] as object), [k]: bad }] });
            for (const v of variants) {
              at = `${running ? 'in the war' : 'before it'}, ${type}.${path} = ${JSON.stringify(v[path])}`;
              for (const p of [people[2], stranger]) p.ask(type, v);
              w.now += 1_000;
            }
          }
    }
  } finally {
    console.error = said;
  }
  check(broken.size === 0, `${broken.size} stop it: ${[...broken].slice(0, 4).join(' | ')}`);
});

runCases('World Crisis abuse', cases);
