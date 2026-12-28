/**
 * Lobby view-model checks (docs/lobby-redesign.md section 3), run by `npm run test:relay`.
 * Pure: builds LobbyState fixtures and checks joinAvailability, claimOptions (ROLE_TAKEN / ROLE_LIMIT
 * for 1–4 seats, mirroring the relay's CLAIM_ROLES rules), the startBlockers order, nationBoard grouping
 * (bloc members missing from COUNTRIES are skipped) and placeError anchors.
 */
import { battlefieldAt } from '@/config/maps/battlefields';
import { MAP_CATALOG, WORLD_MAP_ID } from '@/config/maps/catalog';
import { PLAYABLE_NATION_ORDER } from '@/config/countryFacts';
import { readFileSync } from 'node:fs';
import { announce, announcements, clearAnnouncements } from '../ui/LiveRegion';
import path from 'node:path';
import { ALL_ROLES, COMMAND_ROLE_MASK, ROLE_MILITARY, ROLE_MINING, ROLE_ORDER, ROLE_PREMIER, ROLE_PRESIDENT, effectiveRoles, maxClaimable } from '@/shared/roles';
import type { LobbyPlayer, LobbyState } from '@/shared/types';
import { BLOCS } from '@/config/blocs';
import { joinCodeErrorCopy } from '@/lib/quickPlay';
import { lastSkirmishSummary } from '@/lib/skirmish';
import { PLAYABLE_COUNTRY_IDS, isCountryId } from '@/config/countries';
import {
  leaveDestination,
  chatChannels,
  mutable,
  claimOptions,
  commandSubState,
  joinAvailability,
  lineChannelLabel,
  mapMarkers,
  blocBalance,
  minNations,
  DEFAULT_MIN_NATIONS,
  aiCandidates,
  aiToDeploy,
  nationBoard,
  popcount,
  projectedAiSlots,
  startBlockers,
  lobbyStateSettles,
  lostRoomOffer,
  roomSummaryLine,
  settingsApplied,
  deployRelation,
  earthSides,
  leavesSomething,
  coopAiNation,
  teamInviteBlock,
  unreadyReason,
  READY_TRACK_INIT,
  nextReadyTrack,
} from '../model';
import { ROLE_JOBS } from '../room/roleCopy';
import { UNREADY_FIRST } from '../errors';
import { TOO_MANY_BATTLES } from '@/shared/types';
import { heldUpLine } from '../room/heldUpLine';
import { parseTeam } from '@/lib/invite';
import { teamNation } from '@/lib/quickPlay';
import { BASE_STRUCTURES } from '@/config/structures';
import { BASE_UNITS } from '@/config/units';
import { structureDuty, unitDuty } from '@/config/roles';
import { displaySlot } from '@/app/components/slotColors';
import { ERROR_COPY, placeError } from '../errors';
import { DIPLOMACY_LABELS, blocDisclaimer } from '../model';
import { AUTO_AFTER_S, AUTO_TRACK_INIT, COUNTDOWN_S, autoCountdown, nextAutoTrack, type AutoTrack } from '../room/autoDeploy';
import { ROOM_DIPLOMACY_SETTINGS } from '@/shared/types';
import { aiDisplayName } from '@/shared/aiNames';
import { difficultyLevels } from '@/config/aiLabels';
import { SKIRMISH_MODES } from '@/lib/skirmish';
import { AI_NAVAL_MAPS } from '@/config/ai';
import { nextChallenge } from '@/lib/skirmish';
import { THEATRE_MAP_IDS } from '@/config/maps/catalog';
import { defaultSkirmishDifficulty, defaultVsAiDifficulty, finishedCount, type HistoryEntry, type MatchResult } from '@/lib/history';

let failures = 0;
let passed = 0;
function check(cond: unknown, msg: string) {
  if (cond) passed++;
  else {
    failures++;
    console.error(`  FAIL ${msg}`);
  }
}

function player(id: string, patch: Partial<LobbyPlayer> = {}): LobbyPlayer {
  return {
    id,
    person: `person ${id}`,
    name: id.toUpperCase(),
    slot: -1,
    countryId: null,
    claimedRoles: 0,
    roles: 0,
    order: -1,
    ready: false,
    isHost: false,
    connected: true,
    pingMs: 20,
    ...patch,
  };
}

function lobby(players: LobbyPlayer[], patch: Partial<LobbyState> = {}, settings: Partial<LobbyState['settings']> = {}): LobbyState {
  // Effective roles per nation, as the relay computes them.
  const byNation = new Map<string, LobbyPlayer[]>();
  for (const p of players) if (p.countryId) byNation.set(p.countryId, [...(byNation.get(p.countryId) ?? []), p]);
  for (const seats of byNation.values()) {
    seats.sort((a, b) => a.order - b.order);
    const roles = effectiveRoles(seats.map((s) => s.claimedRoles));
    seats.forEach((s, i) => (s.roles = roles[i]));
  }
  return {
    matchId: 'ABCDE',
    minNations: 2,
    hostId: players[0]?.id ?? 'h',
    phase: 'waiting',
    settings: {
      maxPlayers: 8,
      maxSeatsPerNation: 4,
      mapId: 'random',
      diplomacy: 'off',
      aiNations: [],
      partnerMode: 'off',
      mapEvents: true,
      listed: false,
      quickPlay: false,
      theatre: null,
      ...settings,
    },
    players,
    blocPreview: null,
    nationLocked: {},
    partners: {},
    ...patch,
  };
}

/** The relay's CLAIM_ROLES acceptance rule (server/relay.ts), for cross-checking claimOptions. */
function relayAccepts(l: LobbyState, me: LobbyPlayer, roles: number): 'ok' | 'ROLE_TAKEN' | 'ROLE_LIMIT' {
  const others = l.players.filter((p) => p.countryId === me.countryId && p.id !== me.id);
  const othersClaimed = others.reduce((m, p) => m | p.claimedRoles, 0);
  if ((roles & othersClaimed) !== 0) return 'ROLE_TAKEN';
  if (roles !== 0) {
    const cap = maxClaimable(others.length + 1);
    const unclaimed = others.filter((p) => p.claimedRoles === 0).length;
    if (popcount(roles) > cap || popcount(roles | othersClaimed) + unclaimed > 4) return 'ROLE_LIMIT';
  }
  return 'ok';
}

// --- joinAvailability ----------------------------------------------------------------------------
{
  const a = player('a', { countryId: 'usa', slot: 0, order: 0, isHost: true });
  const b = player('b');
  const l = lobby([a, b], {}, { maxSeatsPerNation: 1 });
  check(joinAvailability(l, a, 'usa').ok === false && (joinAvailability(l, a, 'usa') as { reason: string }).reason === 'MINE', 'own nation is MINE');
  check((joinAvailability(l, b, 'usa') as { reason?: string }).reason === 'FULL', 'full nation');
  check(joinAvailability(l, b, 'china').ok, 'empty nation joinable');
  const locked = lobby([player('a', { countryId: 'usa', slot: 0, order: 0 }), player('b')], { nationLocked: { usa: true } });
  check((joinAvailability(locked, locked.players[1], 'usa') as { reason?: string }).reason === 'LOCKED', 'locked nation');
  const ai = lobby([player('a')], {}, { aiNations: [{ countryId: 'china', difficulty: 'hard' }] });
  check((joinAvailability(ai, ai.players[0], 'china') as { reason?: string }).reason === 'AI_CONTROLLED', 'AI nation');
  const readyP = player('r', { countryId: 'usa', slot: 0, order: 0, ready: true });
  check((joinAvailability(lobby([readyP]), readyP, 'china') as { reason?: string }).reason === 'READY', 'ready seat cannot switch');
  // 4-spawn map: 3 human nations + 1 AI fill it; a 5th nation has no spawn. A sole seat switching frees its own.
  const map4 = lobby(
    [
      player('a', { countryId: 'usa', slot: 0, order: 0 }),
      player('b', { countryId: 'china', slot: 1, order: 0 }),
      player('c', { countryId: 'russia', slot: 2, order: 0 }),
      player('d'),
    ],
    {},
    { mapId: 'aus', aiNations: [{ countryId: 'japan', difficulty: 'normal' }] },
  );
  check((joinAvailability(map4, map4.players[3], 'united_kingdom') as { reason?: string }).reason === 'NO_SPAWN', 'no spawn left');
  check(joinAvailability(map4, map4.players[0], 'united_kingdom').ok, 'sole seat may switch to a new nation');
  // M4.1: the former nations are not joinable by humans (checked before spawns).
  for (const id of ['germany', 'australia', 'brazil']) { // (japan is this room's AI nation)
    check((joinAvailability(map4, map4.players[3], id) as { reason?: string }).reason === 'NOT_PLAYABLE', `${id} not playable`);
  }
  check(joinAvailability(map4, map4.players[3], 'usa').ok, 'joining an existing nation needs no spawn');
  check(projectedAiSlots(map4).get('japan') === 3, 'AI takes the lowest free slot');
  check(mapMarkers(map4).filter((m) => m.kind === 'free').length === 0, 'no free spawn marker on a full map');
}

// --- claimOptions vs the relay rule, 1..4 seats, every claim combination -------------------------
for (let seats = 1; seats <= 4; seats++) {
  for (let otherMask = 0; otherMask <= ALL_ROLES; otherMask++) {
    // Seat 0 is me; seat 1 (if any) holds otherMask; remaining seats claim nothing.
    if (seats === 1 && otherMask !== 0) continue;
    for (let mine = 0; mine <= ALL_ROLES; mine++) {
      if ((mine & otherMask) !== 0) continue;
      const players = Array.from({ length: seats }, (_, i) =>
        player(`p${i}`, { countryId: 'usa', slot: 0, order: i, claimedRoles: i === 0 ? mine : i === 1 ? otherMask : 0 }),
      );
      const l = lobby(players);
      const me = l.players[0];
      // Only consider states the relay could have reached (my current claim accepted).
      if (relayAccepts(l, me, mine) !== 'ok') continue;
      if (seats > 1 && relayAccepts(l, l.players[1], otherMask) !== 'ok') continue;
      for (const o of claimOptions(l, me)) {
        const next = mine ^ o.bit;
        const relay = relayAccepts(l, me, next);
        const ui = o.reason ?? 'ok';
        if (ui !== relay) check(false, `seats=${seats} other=${otherMask} mine=${mine} bit=${o.bit}: ui ${ui} vs relay ${relay}`);
        else passed++;
      }
    }
  }
}
{
  const a = player('a', { countryId: 'usa', slot: 0, order: 0, claimedRoles: ROLE_PRESIDENT });
  const b = player('b', { countryId: 'usa', slot: 0, order: 1 });
  const l = lobby([a, b]);
  const opts = claimOptions(l, l.players[1]);
  check(opts.find((o) => o.bit === ROLE_PRESIDENT)?.reason === 'ROLE_TAKEN', 'claimed role shows ROLE_TAKEN');
  check(opts.find((o) => o.bit === ROLE_PRESIDENT)?.takenBy === 'A', 'ROLE_TAKEN names the claimer');
  check(opts.find((o) => o.bit === ROLE_PREMIER)?.reason === null, 'free role claimable');
  const ready = lobby([player('a', { countryId: 'usa', slot: 0, order: 0, ready: true })]);
  check(claimOptions(ready, ready.players[0]).every((o) => o.reason === 'READY'), 'ready seat cannot claim');
}

// --- startBlockers order ---------------------------------------------------------------------------
{
  const me = player('me', { isHost: true });
  const other = player('o', { countryId: 'usa', slot: 0, order: 0 });
  const idle = player('i');
  const off = player('x', { countryId: 'usa', slot: 0, order: 1, connected: false });
  const l = lobby([me, other, idle, off]);
  const ids = startBlockers(l, l.players[0]).map((b) => b.id);
  check(
    JSON.stringify(ids) === JSON.stringify(['me-nation', 'others-nation', 'others-ready', 'nations', 'offline-x']),
    `blocker order ${ids.join(',')}`,
  );
  const nations = startBlockers(l, l.players[0]).find((b) => b.id === 'nations');
  check(nations?.fix?.target === 'deploy-ai', 'host fix adds an AI opponent and deploys');
  // Polish loop 53: the command bar shows the fix's short label, so the deploy-ai button never reads 'Fix'.
  // With others in the room a new AI nation un-readies everyone, so the button must not promise a deploy.
  check(nations?.fix?.short === 'Add AI opponent', `with others here the deploy-ai fix only adds the AI (${nations?.fix?.short})`);
  {
    const solo = lobby([player('me', { isHost: true, countryId: 'usa', slot: 0, order: 0 })]);
    const fix = startBlockers(solo, solo.players[0]).find((b) => b.id === 'nations')?.fix;
    check(fix?.short === 'Add AI & deploy', `a lone host's deploy-ai fix says it deploys (${fix?.short})`);
  }
  {
    const bar = readFileSync(path.join(__dirname, '../room/CommandBar.tsx'), 'utf8');
    check(bar.includes('{fix.short}') && !/>\s*Fix\s*</.test(bar), 'CommandBar renders the blocker fix label, not a bare Fix');
    // Polish loop 62: in the blocked state the fix is the big primary button and Stand down the ghost one.
    // Loop 309: except while a friend who was asked can still come.
    check(/variant=\{asked\.length > 0 \? 'outline' : 'primary'\} size="lg" onClick=\{\(\) => onFix\(fix\.target\)\}/.test(bar) && /const standDown = \(\s*<Button id="ready" variant="ghost"/.test(bar) && bar.includes('secondary = standDown;'), 'CommandBar: blocked with a fix makes the fix primary and Stand down secondary');
  }
  const ai = aiToDeploy(l);
  check(ai.length >= 1 && ai.every((n) => !l.players.some((p) => p.countryId === n.countryId)), 'aiToDeploy adds free nations only');
  check(ai.every((n) => n.difficulty === 'normal'), 'aiToDeploy defaults to Normal AI');
  check(aiToDeploy(l, 'easy').every((n) => n.difficulty === 'easy'), 'aiToDeploy uses the given difficulty (Easy for newcomers)');
  // The nation rotates with the room code (not always the first country in config order).
  const picks = new Set(['ABCDE', 'QWERT', 'ZXCVB', 'MNBVC', 'LKJHG', 'POIUY'].map((code) => aiToDeploy({ ...l, matchId: code })[0]?.countryId));
  check(picks.size >= 2, `aiToDeploy varies the AI nation by room code (got ${[...picks].join(',')})`);
  check(aiToDeploy({ ...l, matchId: 'QWERT' })[0]?.countryId === aiToDeploy({ ...l, matchId: 'QWERT' })[0]?.countryId, 'aiToDeploy is stable for one room');
  check(nations?.text === 'Need at least 2 nations (1 now)', `nations text: ${nations?.text}`);
  // Polish 18: the "All ready, but …" clause never changes a call sign's case.
  check(nations?.clause === 'the battle needs at least 2 nations (1 now)', `nations clause: ${nations?.clause}`);
  const caps = lobby([player('me', { isHost: true }), player('VIPER-7', { countryId: 'usa', slot: 0, order: 0, connected: false, name: 'VIPER-7' })]);
  const offline = startBlockers(caps, caps.players[0]).find((b) => b.id === 'offline-VIPER-7');
  check(!!offline && (offline.clause ?? offline.text) === 'VIPER-7 is offline', `offline clause keeps the call sign: ${offline?.clause ?? offline?.text}`);

  const solo = lobby([player('a', { countryId: 'usa', slot: 0, order: 0, ready: true, isHost: true })]);
  const bl = startBlockers(solo, solo.players[0]);
  check(bl.length === 1 && bl[0].id === 'nations', 'all ready but one nation: only the nations blocker');
  check(commandSubState(solo, solo.players[0], bl) === 'blocked', 'sub-state blocked');
  // M1/M2 (docs/player-flows.md 4.1): the relay's value wins; an older relay without it falls back.
  check(minNations({ ...solo, minNations: 3 }) === 3, 'minNations reads the relay field');
  check(minNations({ ...solo, minNations: 1 }) === 1, 'minNations 1 (solo testing relay)');
  const legacy: Partial<LobbyState> = { ...solo };
  delete legacy.minNations;
  check(minNations(legacy as LobbyState) === DEFAULT_MIN_NATIONS, 'minNations falls back when the field is missing');
  check(minNations({ ...solo, minNations: 0 }) === DEFAULT_MIN_NATIONS, 'minNations falls back on junk');
  const three = lobby([player('a', { countryId: 'usa', slot: 0, order: 0, ready: true, isHost: true }), player('b', { countryId: 'china', slot: 1, order: 0, ready: true })], { minNations: 3 });
  check(startBlockers(three, three.players[0]).some((b) => b.id === 'nations'), 'the checklist uses lobby.minNations');

  const go = lobby(
    [player('a', { countryId: 'usa', slot: 0, order: 0, ready: true }), player('b', { countryId: 'china', slot: 1, order: 0 })],
  );
  check(commandSubState(go, go.players[0], startBlockers(go, go.players[0])) === 'standing-by', 'standing by');
  check(commandSubState(go, go.players[1], startBlockers(go, go.players[1])) === 'not-ready', 'not ready');
}

// --- nationBoard -------------------------------------------------------------------------------------
{
  const l = lobby([player('a')]);
  const groups = nationBoard(l, 'a');
  const all = groups.flatMap((g) => g.nations.map((n) => n.countryId));
  check(all.every((id) => isCountryId(id)), 'board lists only defined countries');
  check(new Set(all).size === all.length, 'each nation once');
  const missing = BLOCS.flatMap((b) => [...b.superpowers, ...b.partners]).filter((id) => !isCountryId(id));
  check(missing.every((id) => !all.includes(id)), `bloc members missing from COUNTRIES skipped (${missing.join(',') || 'none'})`);
  check(groups[0]?.id === BLOCS[0].id, 'first group is the first bloc');
  // M4.1: the board lists exactly the playable nations (no former nation without an AI seat).
  check(JSON.stringify([...all].sort()) === JSON.stringify([...PLAYABLE_COUNTRY_IDS]), `board = playable list (${all.join(',')})`);
  check(!groups.some((g) => g.id === 'nonaligned'), 'no non-aligned group without a non-aligned AI nation');
  // An AI nation of a former (unplayable) country still shows, in its own group.
  const withAi = nationBoard(lobby([player('a')], {}, { aiNations: [{ countryId: 'brazil', difficulty: 'normal' }] }), 'a');
  check(withAi.some((g) => g.id === 'nonaligned' && g.nations.some((n) => n.countryId === 'brazil')), 'non-aligned AI nation on the board');
  check(aiCandidates(lobby([player('a')])).join(',') === PLAYABLE_COUNTRY_IDS.join(','), 'AI candidates = playable list');
}

// --- chat ------------------------------------------------------------------------------------------
{
  const a = player('a', { countryId: 'usa', slot: 0, order: 0 });
  const b = player('b', { countryId: 'china', slot: 1, order: 0 });
  const l = lobby([a, b]);
  check(mutable(l, l.players[0]).length === l.players.length - 1 && !mutable(l, l.players[0]).includes(l.players[0].name), 'everybody else in the room can be muted');
  const ch = chatChannels(l, l.players[0]).map((c) => c.key);
  check(JSON.stringify(ch) === JSON.stringify(['all', 'nation', 'to:china']), `channels ${ch.join(',')}`);
  check(chatChannels(l, player('z')).length === 1, 'no nation: only All');
  const dmIn = { type: 'CHAT_MESSAGE' as const, id: 1, fromId: 'b', name: 'B', text: 'hi', serverTime: 0, channel: { to: 'usa' } };
  check(lineChannelLabel(dmIn, l, l.players[0]).tag.startsWith('DM ←'), 'incoming DM tag');
  check(lineChannelLabel({ ...dmIn, fromId: 'a', channel: { to: 'china' } }, l, l.players[0]).tag.startsWith('DM →'), 'outgoing DM tag');
}

// --- bloc balance: an AI nation counts as one commander -------------------------------------------
{
  const a = player('a', { countryId: 'usa', slot: 0, order: 0 });
  const b = player('b', { countryId: 'russia', slot: 1, order: 0 });
  const c = player('c', { countryId: 'usa', slot: 0, order: 1 });
  const l = lobby(
    [a, b, c],
    {
      blocPreview: {
        cap: 2,
        nations: [
          { countryId: 'usa', slot: 0, blocId: 'atlantic_pacific' },
          { countryId: 'russia', slot: 1, blocId: 'eurasian' },
          { countryId: 'japan', slot: 2, blocId: 'atlantic_pacific' },
        ],
        solo: ['japan'],
      },
    },
    { diplomacy: 'blocs', aiNations: [{ countryId: 'japan', difficulty: 'normal' }] },
  );
  const bal = blocBalance(l);
  check(bal.max === 2 && bal.min === 1 && !bal.warn, `AI-only solo group counts as 1 (got ${bal.max} vs ${bal.min})`);
}

// --- errors ------------------------------------------------------------------------------------------
{
  check(Object.values(ERROR_COPY).every((c) => c.title && c.body), 'every error code has copy');
  const full = placeError({ type: 'ERROR', code: 'NATION_FULL', message: 'x' }, { kind: 'selectCountry', target: 'usa', at: 0 }, { seatCap: 3 });
  check(full.anchor === 'join-usa' && full.copy.body.includes('All 3 seats'), 'NATION_FULL at the join button with the cap');
  const rl = placeError({ type: 'ERROR', code: 'RATE_LIMITED', message: 'x' }, { kind: 'chat', at: 0 });
  check(rl.anchor === 'composer', 'chat rate limit at the composer');
  check(placeError({ type: 'ERROR', code: 'KICKED', message: 'x' }, null).copy.placement === 'screen', 'KICKED is a screen');
  check(placeError({ type: 'ERROR', code: 'NOT_HOST', message: 'x' }, null).anchor === null, 'NOT_HOST is a toast');
  // Polish loop 62: the host is never told to "ask the host".
  const nen = { type: 'ERROR', code: 'NOT_ENOUGH_NATIONS', message: 'x' } as const;
  const asHost = placeError(nen, { kind: 'ready', at: 0 }, { minNations: 2, host: true });
  check(!asHost.copy.body.includes('ask the host') && asHost.copy.body.includes('Add AI & deploy'), `host copy for NOT_ENOUGH_NATIONS (${asHost.copy.body})`);
  check(placeError(nen, { kind: 'ready', at: 0 }, { minNations: 2 }).copy.body.includes('ask the host'), 'guest copy still asks the host');
}

// --- join by code: refusals about the code show inline under the box, the rest stay toasts (playtest 3) ---
{
  check(joinCodeErrorCopy('ROOM_NOT_FOUND', 'ZZZZZ')?.includes('ZZZZZ') === true, 'ROOM_NOT_FOUND is inline and names the code');
  check(['ROOM_FULL', 'LISTING_GONE', 'WRONG_PHASE', 'KICKED'].every((c) => joinCodeErrorCopy(c as 'ROOM_FULL', 'AB12C') !== null), 'code refusals are inline');
  check(['RATE_LIMITED', 'TIMEOUT', 'OFFLINE', 'VERSION_MISMATCH'].every((c) => joinCodeErrorCopy(c as 'TIMEOUT', 'AB12C') === null), 'other join failures stay toasts');
}

// --- playtest 4 batch 3: one alliance-mode vocabulary; AI call signs, not "AI 1 (easy)" ---
{
  check(DIPLOMACY_LABELS.off === 'Free-for-all' && DIPLOMACY_LABELS.blocs === 'Starting blocs' && DIPLOMACY_LABELS.locked === 'Locked blocs', 'room labels match Create room');
  const sk = (id: string) => SKIRMISH_MODES.find((m) => m.id === id)?.label;
  check(sk('ffa') === DIPLOMACY_LABELS.off && sk('open') === DIPLOMACY_LABELS.open && sk('blocs') === DIPLOMACY_LABELS.blocs && sk('locked') === DIPLOMACY_LABELS.locked, 'Skirmish uses the same mode names');
  check(aiDisplayName(1, 'easy') === 'Bastion · Recruit AI' && aiDisplayName(2, 'hard', true) === 'Ironside · Ruthless partner AI', `AI call signs (${aiDisplayName(1, 'easy')})`);
  check(aiDisplayName(9, 'normal') === 'Bastion 2 · Seasoned AI' && !/\(/.test(aiDisplayName(3, 'easy')), 'AI call signs stay unique and bracket-free');
}

// --- polish loop 23: online Deploy vs AI and skirmish share one difficulty curve (no Easy -> Normal cliff) ---
{
  /** Newest-first history with these results. */
  const hist = (...results: MatchResult[]): HistoryEntry[] =>
    results.map((result, i) => ({ id: `m${i}`, at: 0, mode: 'online', mapId: 'random', countryId: 'usa', result, durationS: 60, opponents: [], squad: [] }));
  // Loop 100: the first Regular after a Recruit win is not fought where nations meet at sea; later levels may be.
  for (const mapId of ['usa', 'aus', 'random'] as const) {
    const won = { playerName: '', countryId: 'usa' as const, mapId, opponents: [{ countryId: 'china' as const, difficulty: 'easy' as const }] };
    const next = nextChallenge(won, () => true);
    check(next.opponents[0].difficulty === 'medium' && !AI_NAVAL_MAPS.includes(next.mapId) && next.mapId !== mapId, `after Recruit in ${mapId}: ${next.opponents[0].difficulty} in ${next.mapId}`);
  }
  check(nextChallenge({ playerName: '', countryId: 'usa', mapId: 'usa', opponents: [{ countryId: 'china', difficulty: 'medium' }] }, () => true).mapId === 'gbr', 'after Regular the sea maps come up again');
  check(defaultVsAiDifficulty([]) === 'easy', 'first match: Easy');
  check(defaultVsAiDifficulty(hist('abandoned')) === 'easy', 'abandoned only: still Easy');
  check(defaultVsAiDifficulty(hist('win')) === 'medium', 'a newcomer gets Medium');
  check(defaultVsAiDifficulty(hist('loss', 'loss', 'loss', 'loss', 'loss')) === 'easy', 'five losses: not Normal (backs off to Easy)');
  check(defaultVsAiDifficulty(hist('draw', 'loss', 'draw', 'loss', 'draw')) === 'easy', 'five matches with no win: still Easy');
  check(defaultVsAiDifficulty(hist('loss')) === 'easy', 'playtest 8: a first loss does not raise Easy to Medium');
  check(defaultVsAiDifficulty(hist('loss', 'win')) === 'medium', 'a newcomer with a win who then lost once stays Medium');
  // Polish loop 61: a Recruit win (or an older record without a difficulty) opens Regular, not Seasoned.
  check(defaultVsAiDifficulty(hist('win', 'loss', 'loss', 'loss', 'loss')) === 'medium', 'past newcomer whose only win was vs Recruit: Regular');
  const beat = (difficulty: 'easy' | 'medium' | 'normal' | 'hard', ...results: MatchResult[]): HistoryEntry[] =>
    hist(...results).map((e) => (e.result === 'win' ? { ...e, opponents: [{ name: 'AI', countryId: 'germany', ai: true, difficulty }] } : e));
  check(defaultVsAiDifficulty(beat('easy', 'win', 'loss', 'loss', 'loss', 'loss')) === 'medium', 'a recorded Recruit win caps at Regular');
  check(defaultVsAiDifficulty(beat('medium', 'win', 'loss', 'loss', 'loss', 'loss')) === 'normal', 'a Regular win past newcomer: Seasoned');
  check(defaultVsAiDifficulty(beat('medium', 'win')) === 'medium', 'a newcomer with a Regular win stays Regular');
  check(defaultVsAiDifficulty(beat('normal', 'loss', 'loss', 'win', 'win', 'win')) === 'medium', 'two losses in a row back off to Medium');
  const crises = beat('easy', 'win', 'win', 'win', 'win', 'win').map((e, i) => ({ ...e, id: `c${i}`, mapId: THEATRE_MAP_IDS[0] }));
  check(finishedCount(crises) === 0 && defaultVsAiDifficulty(crises) === 'easy', `five World Crisis wins: still a newcomer to battles, against Recruit (${finishedCount(crises)}, ${defaultVsAiDifficulty(crises)})`);
  check(finishedCount([...crises, ...hist('win')]) === 1 && defaultVsAiDifficulty([...crises, ...hist('win')]) === 'medium', 'one battle won among them counts as one');
  const h = hist('win', 'draw', 'loss');
  check(defaultSkirmishDifficulty(h) === defaultVsAiDifficulty(h), 'skirmish uses the same curve');
}

// Polish loop 44: the bloc disclaimer follows the mode (Locked blocs said "can change alliances").
{
  check(!/can change/i.test(blocDisclaimer('locked')) && /locked/i.test(blocDisclaimer('locked')), `locked disclaimer: ${blocDisclaimer('locked')}`);
  check(!/alliance/i.test(blocDisclaimer('off')), `free-for-all disclaimer mentions no alliances: ${blocDisclaimer('off')}`);
  check(/can change alliances/.test(blocDisclaimer('blocs')) && /can change alliances/.test(blocDisclaimer('open')), 'blocs / open: Presidents can change alliances');
  check(/can change alliances in a battle/.test(blocDisclaimer(null)), 'no mode (nation primer): generic wording');
  for (const d of ROOM_DIPLOMACY_SETTINGS) check(blocDisclaimer(d).startsWith('Starting alignment loosely based on present-day agreements; not a judgement.'), `${d}: neutral base text`);
}

// Playtest 11: the live region kept '2 of 2 commanders ready.' from the last deploy into the next lobby.
{
  announce('2 of 2 commanders ready.');
  announce('Deploying', 'assertive');
  check(announcements().polite.startsWith('2 of 2'), 'announce: the polite region speaks');
  clearAnnouncements();
  check(announcements().polite === '' && announcements().assertive === '', 'clearAnnouncements: a later lobby starts silent');
}

// Polish loop 59: another player's LOBBY_STATE settled the host's pending settings edit, so the map
// picker jumped back to the old value under an 'Applied' flash.
{
  const before = lobby([]).settings;
  const after = { ...before, mapId: 'rus' };
  const sent = { mapId: 'rus' };
  check(!settingsApplied(before, sent) && settingsApplied(after, sent), 'settingsApplied: true only once the server carries the sent value');
  check(!lobbyStateSettles('settings', sent, before), "a squadmate's LOBBY_STATE with the old map leaves the edit pending");
  check(lobbyStateSettles('settings', sent, after), 'the LOBBY_STATE that carries the edit settles it');
  check(lobbyStateSettles('ready', null, before) && lobbyStateSettles('settings', null, before), 'other actions (and unpatched settings moves) settle on any LOBBY_STATE');
  const ai = [{ countryId: 'china', difficulty: 'easy' }] as unknown as typeof before.aiNations;
  check(settingsApplied({ ...before, aiNations: ai }, { aiNations: ai }) && !settingsApplied(before, { aiNations: ai }), 'settingsApplied compares arrays by value');
}

// Playtest 12: after a relay restart the host's room was gone and every setting had to be redone by hand.
{
  const held = lobby([]);
  const host = lostRoomOffer(held, held.hostId);
  check(host !== null && host.code === held.matchId && host.settings === held.settings, 'lostRoomOffer: the host gets the room code and its settings back');
  const guest = lostRoomOffer(held, 'someone-else');
  check(guest !== null && guest.code === held.matchId && guest.settings === null, 'lostRoomOffer: a guest gets the code only (no reopen)');
  check(lostRoomOffer(null, held.hostId) === null && lostRoomOffer(held, null)?.settings === null, 'lostRoomOffer: nothing held, nothing offered; no seat id, no reopen');
  // Polish loop 62: the solo host's room shows the map, the mode and the AI level it would deploy with.
  const line = roomSummaryLine(held.settings, 'normal');
  check(held.settings.aiNations.length === 0 ? line.endsWith(' · Seasoned AI if alone') : line.includes(' · AI: '), `room summary line: with no AI nations the level is a condition, not 'AI: Seasoned' (${line})`);
  const withAi = roomSummaryLine({ ...held.settings, aiNations: [{ countryId: 'germany', difficulty: 'easy' }, { countryId: 'russia', difficulty: 'hard' }] } as typeof held.settings, 'normal');
  check(withAi.endsWith('AI: Recruit/Ruthless'), `room summary uses the room's AI levels (${withAi})`);
  check(difficultyLevels(['normal', 'normal']) === 'Seasoned' && difficultyLevels(['easy', 'hard', 'easy']) === 'Recruit/Ruthless', 'difficulty levels: distinct labels in roster order');
  {
    const sk = readFileSync(path.join(__dirname, '..', '..', '(hub)', 'skirmish', 'SkirmishClient.tsx'), 'utf8');
    check(/\{aiCount\} AI\{levels \? ` \(\$\{levels\}\)` : ''\}/.test(sk), 'skirmish start bar names the AI levels');
  }
  const app = path.join(__dirname, '..', '..');
  const actions = readFileSync(path.join(app, 'lobby', 'useLobbyActions.ts'), 'utf8');
  const hub = readFileSync(path.join(app, 'playhub', 'PlayHub.tsx'), 'utf8');
  check(/set\(\{ lostRoom: lost \}\);\s*if \(lost && window\.location\.pathname\.startsWith\('\/lobby'\)\) return;/.test(actions), 'room lost from the lobby: no toast over the Play page (its notice explains it)');
  check(/id="playhub-lost-room"/.test(hub) && /void create\(settings, code\)/.test(hub) && /Reopen room/.test(hub), 'Play page: the lost-room notice offers Reopen room with the old settings');
}

// --- playtest 13: DEPLOYING wears the match's colours (you / ally / enemy, or your nation first) ---
{
  const l = lobby([player('a', { countryId: 'usa', slot: 1 }), player('b', { countryId: 'russia', slot: 0 })], {
    blocPreview: {
      cap: 2,
      nations: [
        { countryId: 'usa', slot: 1, blocId: 'atlantic_pacific' },
        { countryId: 'russia', slot: 0, blocId: 'eurasian' },
        { countryId: 'uk', slot: 2, blocId: 'atlantic_pacific' },
        { countryId: 'japan', slot: 3, blocId: 'atlantic_pacific' },
      ],
      solo: ['japan'],
    },
  });
  check(deployRelation(l, 'usa', 'usa') === 'self' && deployRelation(l, 'usa', 'russia') === 'enemy', 'deploy relation: own nation self, other bloc enemy');
  check(deployRelation(l, 'usa', 'uk') === 'ally' && deployRelation(l, 'usa', 'japan') === 'enemy', 'deploy relation: same starting bloc ally, solo over the cap enemy');
  check(deployRelation({ ...l, blocPreview: null }, 'usa', 'uk') === 'enemy', 'deploy relation: free-for-all, everyone else enemy');
  check(displaySlot(1, 1) === 0 && displaySlot(0, 1) === 1 && displaySlot(2, 1) === 2 && displaySlot(1, undefined) === 1, 'display slot: own nation wears slot 0, swapped with its holder');
  const overlay = readFileSync(path.join(__dirname, '..', 'screens', 'DeployingOverlay.tsx'), 'utf8');
  check(/RELATION_COLORS\[rel\]/.test(overlay) && /displaySlot\(slot, mySlot\)/.test(overlay), 'DEPLOYING colours nations as the match will, not by raw lobby slot');
}

// Polish loop 67: 'Leave for HQ' in room A stuck in the cached lobby route, so a later lost room B went
// to HQ and skipped the Play page's lost-room notice and reopen rejoin.
{
  check(leaveDestination({ to: '/', matchId: 'AAAAA' }, 'AAAAA') === '/', 'leave: Leave for HQ goes to HQ for the room it was pressed in');
  check(leaveDestination({ to: '/', matchId: 'AAAAA' }, 'BBBBB') === '/play', 'leave: a later lost room B goes to /play after Leave for HQ in room A');
  check(leaveDestination(null, 'BBBBB') === '/play' && leaveDestination({ to: '/play', matchId: 'BBBBB' }, 'BBBBB') === '/play', 'leave: the default and plain Leave room go to /play');
  const client = readFileSync(path.join(__dirname, '..', 'LobbyClient.tsx'), 'utf8');
  check(/leaveDestination\(leaveChoice, /.test(client) && !/useState<'\/' \| '\/play'>/.test(client), 'LobbyClient: the leave destination is kept with its room (no bare leaveTo state)');
}

// Polish loop 68: quick-play auto-deploy fired at once (no countdown) when it became possible after
// second 55: the uplink came back, a nation was picked, or the setting was turned on.
{
  // Drives QuickPlayWait's clock (a tick a second) with `auto` per second; returns the deploy second
  // and how many seconds of visible countdown came just before it.
  const run = (autoAt: (s: number) => boolean) => {
    const start = 1_000_000;
    let track: AutoTrack = AUTO_TRACK_INIT;
    let visible = 0;
    for (let sec = 0; sec <= 200; sec++) {
      const now = start + sec * 1000;
      track = nextAutoTrack(track, autoAt(sec), now);
      const { counting, left } = autoCountdown(start, now, track);
      if (counting && left <= 0) return { at: sec, visible };
      visible = counting && left > 0 ? visible + 1 : 0;
    }
    return { at: -1, visible };
  };
  const plain = run(() => true);
  check(plain.at === AUTO_AFTER_S + COUNTDOWN_S && plain.visible === COUNTDOWN_S, `auto-deploy: a plain wait deploys at ${AUTO_AFTER_S + COUNTDOWN_S} s after a ${COUNTDOWN_S} s countdown (got ${JSON.stringify(plain)})`);
  const relink = run((sec) => sec < 20 || sec >= 70); // uplink lost (frozen) from 20 s to 70 s
  check(relink.at === 70 + COUNTDOWN_S && relink.visible === COUNTDOWN_S, `auto-deploy: back from a lost uplink at 70 s it counts down the full ${COUNTDOWN_S} s first (got ${JSON.stringify(relink)})`);
  const midway = run((sec) => sec < 50 || sec >= 52); // the link drops mid-countdown
  check(midway.at === 52 + COUNTDOWN_S && midway.visible === COUNTDOWN_S, `auto-deploy: a drop mid-countdown restarts the countdown (got ${JSON.stringify(midway)})`);
  const never = run(() => false);
  check(never.at === -1, 'auto-deploy: never deploys while auto-deploy is not possible');
  const view = readFileSync(path.join(__dirname, '..', 'room', 'QuickPlayWait.tsx'), 'utf8');
  check(/autoCountdown\(/.test(view) && /nextAutoTrack\(/.test(view) && !/elapsed >= AUTO_AFTER_S/.test(view), 'QuickPlayWait: the countdown comes from autoCountdown / nextAutoTrack');
}

// Polish loop 68: the Play hub's Quick skirmish line left out partner AIs and the alliance mode; it and
// Home's Continue card now share lastSkirmishSummary.
{
  const blocs = { countryId: 'iran' as const, mapId: 'random', ai: [{ difficulty: 'easy' }, { difficulty: 'easy' }], mode: 'balanced' as const, partners: [{ difficulty: 'easy' }, { difficulty: 'normal' }] };
  const line = lastSkirmishSummary(blocs, { levels: true });
  check(/^Iran vs 2 AI \+ 2 partner AI · .*Recruit.* · Balanced blocs · .+theatre$/i.test(line), `summary: partners, levels and mode (${line})`);
  const ffa = lastSkirmishSummary({ ...blocs, mode: 'ffa' });
  check(!/partner|Free-for-all/.test(ffa) && /^Iran vs 2 AI · /.test(ffa), `summary: free-for-all drops partners and the mode (${ffa})`);
  const appDir = path.join(__dirname, '..', '..');
  const cont = readFileSync(path.join(appDir, 'home', 'ContinueCard.tsx'), 'utf8');
  check(/lastSkirmishSummary\(/.test(cont), 'the Continue line is built with lastSkirmishSummary');
}

// --- Redesign step 5: a Ready the relay takes away is explained --------------------------------------
{
  const two = (patch: Partial<LobbyPlayer>, settings: Partial<LobbyState['settings']> = {}, extra: LobbyPlayer[] = []) =>
    lobby([player('h', { isHost: true, countryId: 'usa', slot: 0, order: 0 }), player('g', { countryId: 'uk', slot: 1, order: 0, ...patch }), ...extra], {}, settings);
  const was = two({ ready: true });
  const why = (next: LobbyState, prev: LobbyState = was) => unreadyReason(prev, next, 'g');
  check(why(two({ ready: true })) === null, 'un-ready: a kept Ready says nothing');
  check(why({ ...two({}), matchId: 'ZZZZZ' }) === null && unreadyReason(null, was, 'g') === null, 'un-ready: another room says nothing');
  check(/^Alliances are now /.test(why(two({}, { diplomacy: 'open' })) ?? ''), `un-ready: names an alliance change (${why(two({}, { diplomacy: 'open' }))})`);
  check(why(two({}, { aiNations: [{ countryId: 'iran', difficulty: 'easy' }] })) === 'Iran joined as an AI opponent.', 'un-ready: names a new AI opponent');
  check(why(two({}, { aiNations: [{ countryId: 'iran', difficulty: 'hard' }] }), two({ ready: true }, { aiNations: [{ countryId: 'iran', difficulty: 'easy' }] })) === 'The AI level changed.', 'un-ready: names an AI level change');
  check(why(two({ slot: 2 })) === 'Your start position moved.', 'un-ready: names a moved start position');
  const mate = two({}, {}, [player('m', { countryId: 'uk', slot: 1, order: 1 })]);
  check(why(mate) === 'Your roles changed: you now hold President and Chief of Defence.', `un-ready: names the roles left after a teammate joins (${why(mate)})`);
  check(why(two({})) === 'The room changed.', 'un-ready: always says something');
  // Review of step 5: the tracker (each case below was a real bug in its first version).
  const at = (...states: Array<LobbyState | null>) => states.reduce((t, l) => nextReadyTrack(t, l, 'g'), READY_TRACK_INIT);
  const ai = (countryId: 'iran' | 'russia') => two({}, { aiNations: [{ countryId, difficulty: 'easy' }] });
  const asked = { ...at(was), expected: true };
  check([two({ ready: true, pingMs: 90 }), two({})].reduce((t, l) => nextReadyTrack(t, l, 'g'), asked).notice === null, 'ready track: Stand down stays silent when a ping update lands first');
  check(at(was, ai('iran'), ai('russia')).notice?.reason === 'Russia joined as an AI opponent.' && at(was, ai('iran'), ai('russia')).seq === 1, 'ready track: the reason follows the room, with one cue');
  check(at(was, null, ai('iran')).notice?.reason === 'Iran joined as an AI opponent.', 'ready track: a Ready lost while the link was down is explained');
  check(at(was, ai('iran'), null, ai('iran')).notice !== null, 'ready track: the notice survives a link drop');
  check(at(was, ai('iran'), was).notice === null && at(was, ai('iran'), { ...ai('iran'), matchId: 'ZZZZZ' }).notice === null, 'ready track: ready again, or another room, clears it');
  check(nextReadyTrack(at(was), ai('iran'), 'h').notice === null, 'ready track: a new seat starts over');
}

// --- Redesign step 5: Same team invites -------------------------------------------------------------
{
  const l = lobby([player('h', { isHost: true, countryId: 'usa', slot: 0, order: 0 }), player('a', { countryId: 'uk', slot: 1, order: 0 }), player('new')]);
  check(teamNation(l, 'new', 'uk') === 'uk', 'team invite: seats the guest in the nation of the link');
  check(teamNation(l, 'new', 'iran') === 'usa', "team invite: falls back to the host's nation when nobody leads the link's any more");
  check(teamNation(l, 'new', null) === null, 'versus invite, typed code: no shared nation');
  check(parseTeam('usa') === 'usa' && parseTeam('germany') === null && parseTeam('<b>') === null && parseTeam(null) === null, 'team invite: only a playable nation is read from a link');
  check(teamInviteBlock(l, l.players[0]) === null && teamInviteBlock(l, l.players[2]) !== null, 'team invite: needs a nation of my own');
  check(teamInviteBlock({ ...l, nationLocked: { usa: true } } as LobbyState, l.players[0]) !== null, 'team invite: not into a closed nation');
  const one = lobby([player('h', { countryId: 'usa', slot: 0, order: 0 })], {}, { maxSeatsPerNation: 1 });
  check(teamInviteBlock(one, one.players[0]) !== null, 'team invite: not with one commander per nation');
  for (const id of PLAYABLE_COUNTRY_IDS) check(coopAiNation(id) !== null && coopAiNation(id) !== id, `co-op preset: the AI never takes the host's nation (${id})`);
}

// --- Review of step 5: a role kept for a teammate is not 'Limit: 2 roles each' -------------------------
{
  const l = lobby([
    player('a', { countryId: 'usa', slot: 0, order: 0, claimedRoles: ROLE_PRESIDENT | ROLE_PREMIER }),
    player('b', { countryId: 'usa', slot: 0, order: 1, claimedRoles: ROLE_MINING }),
    player('c', { countryId: 'usa', slot: 0, order: 2 }),
  ]);
  const o = claimOptions(l, l.players[1]).find((x) => x.bit === ROLE_MILITARY);
  check(o?.reason === 'ROLE_LIMIT' && o.reserved, 'claim options: the last free role is kept for the seat without one');
  const src = (f: string) => readFileSync(path.join(__dirname, '..', f), 'utf8');
  check((src('ui/Sheet.tsx').match(/if \(e\.target !== e\.currentTarget\) return;/g) ?? []).length === 2, 'Sheet: a dialog inside it does not close it');
  check(!/addAiOpponent/.test(src('room/InviteSheet.tsx')), 'InviteSheet: inviting never adds the AI itself (Ready up would then start without the friend)');
}

{
  const p = placeError({ type: 'ERROR', code: 'RATE_LIMITED', message: `${TOO_MANY_BATTLES}: wait for one to end` }, { kind: 'ready', at: 0 });
  const [ann, ben, cem] = ['Ann', 'Ben', 'Cem'].map((name) => ({ id: name, name }) as LobbyPlayer);
  const waiting = { players: [ann, ben, cem] } as LobbyState;
  const held = [{ id: 'Ben', untilMs: 50_000 }, { id: 'Cem', untilMs: 42_100 }];
  const mine = heldUpLine(held, waiting, ben, 20_000);
  check(mine?.mine === true && mine.seconds === 30 && /Press Ready/.test(mine.text), 'held up: the one they wait for reads what to press, and his own seconds');
  const other = heldUpLine(held, waiting, ann, 20_000);
  check(other?.mine === false && other.seconds === 23 && other.text.includes('Cem'), 'held up: the others read whom they wait for first');
  check(heldUpLine([], waiting, ann, 0) === null, 'held up: no line when nobody is waited for');
  check(/<div ref=\{stripRef\} className="relative z-10">\s*\{strip\}/.test(readFileSync(path.join(__dirname, '..', 'shell', 'LobbyShell.tsx'), 'utf8')), 'the line under the top bar (countdown, uplink lost) is in front of the Earth');
  check(p.anchor === 'ready' && /network/.test(p.copy.body) && !/few seconds/.test(p.copy.body), 'too many battles from one network: said at Ready, not as "slow down"');
}

// --- Redesign step 5: 'The match is already starting' was shown to a ready player changing roles -----
{
  const relay = readFileSync(path.join(__dirname, '..', '..', '..', '..', 'server', 'relay.ts'), 'utf8');
  const refusals = [...relay.matchAll(/if \(me\.ready\) return fail\(ws, 'WRONG_PHASE', '([^']+)'\)/g)].map((m) => m[1]);
  check(refusals.length >= 3 && refusals.every((m) => m.startsWith(UNREADY_FIRST)), `the relay's stand-down refusals all start with UNREADY_FIRST (${refusals.join(' / ')})`);
  for (const message of refusals) {
    const p = placeError({ type: 'ERROR', code: 'WRONG_PHASE', message }, { kind: 'claimRoles', at: 0 });
    check(p.anchor === 'claim-roles' && /Stand down first/.test(p.copy.body) && !/starting/.test(p.copy.body), `ready seat refused: says to stand down (${message})`);
  }
  check(/already starting/.test(placeError({ type: 'ERROR', code: 'WRONG_PHASE', message: 'Match already started' }, { kind: 'claimRoles', at: 0 }).copy.body), 'a started match still says so');
  check(/claimedMask !== 0 && !standingBy/.test(readFileSync(path.join(__dirname, '..', 'room', 'RoleClaimer.tsx'), 'utf8')), 'RoleClaimer: no Clear my claims while ready');
}

// --- Redesign step 5: the role cards say what the rules allow -----------------------------------------
{
  const says = (bit: number) => `${ROLE_JOBS[bit].job} ${ROLE_JOBS[bit].also}`;
  check(ROLE_ORDER.every((bit) => ROLE_JOBS[bit]?.job && ROLE_JOBS[bit].also), 'every role has a job text');
  const may = (bit: number, mask: number) => (mask & bit) !== 0;
  const places = (id: keyof typeof BASE_STRUCTURES) => structureDuty(BASE_STRUCTURES[id]);
  check(may(ROLE_MINING, places('refinery')) && may(ROLE_MINING, places('naval_yard')) && /refineries and naval yards/.test(says(ROLE_MINING)), 'Mining places refineries and naval yards');
  check(may(ROLE_MINING, unitDuty(BASE_UNITS.engineer)) && /trains engineers/.test(says(ROLE_MINING)), 'Mining trains engineers');
  check(may(ROLE_PRESIDENT, places('superweapon_site')) && /places the superweapon site/.test(says(ROLE_PRESIDENT)), 'the President places the superweapon site');
  check(COMMAND_ROLE_MASK.USE_POWER === ROLE_PRESIDENT && COMMAND_ROLE_MASK.ASSIGN_ROLE === ROLE_PRESIDENT && COMMAND_ROLE_MASK.PROPOSE_ALLIANCE === ROLE_PRESIDENT, 'powers, roles and alliances are the President only');
  check(COMMAND_ROLE_MASK.SELL === ROLE_PREMIER && !may(ROLE_PREMIER, unitDuty(BASE_UNITS.rifleman)) && /Does not train the army/.test(says(ROLE_PREMIER)), 'the Premier sells, and does not train the army');
  check(unitDuty(BASE_UNITS.rifleman) === ROLE_MILITARY, 'the Chief of Defence trains the army');
}

// --- Loop 47: the Earth behind the briefing ------------------------------------------------------------
{
  const near = ([lon, lat]: readonly [number, number], [lon2, lat2]: readonly [number, number]) => {
    const D = Math.PI / 180;
    return Math.sin(lat * D) * Math.sin(lat2 * D) + Math.cos(lat * D) * Math.cos(lat2 * D) * Math.cos((lon - lon2) * D);
  };
  const seats = [player('a', { countryId: 'usa', slot: 0, order: 0 }), player('b', { countryId: 'iran', slot: 1, order: 1 }), player('c', { countryId: 'iran', slot: 1, order: 2 }), player('d')];
  const l = lobby(seats, { blocPreview: { nations: [{ countryId: 'usa', blocId: 'west' }, { countryId: 'uk', blocId: 'west' }, { countryId: 'iran', blocId: 'east' }], solo: [] } as unknown as LobbyState['blocPreview'] }, { mapId: 'aus', aiNations: [{ countryId: 'uk', difficulty: 'easy' }] });
  const s = earthSides(l, 'a');
  check(s.mine === 'usa' && s.rivals.join() === 'iran' && s.allies.join() === 'uk', 'earth: mine, rivals and allies as the match will start');
  check(s.leaders.usa === 'You' && s.leaders.iran === 'B +1' && s.leaders.uk === 'AI', 'earth: each nation lit names who leads it');
  // Behind the rim, from the menus' distance, at about 73 degrees.
  const farthest = Math.cos((60 * Math.PI) / 180);
  const hidden = MAP_CATALOG.filter((m) => m.id !== WORLD_MAP_ID).flatMap((m) =>
    PLAYABLE_NATION_ORDER.flatMap((a) =>
      [null, ...PLAYABLE_NATION_ORDER].flatMap((b) => {
        const people = [player('a', { countryId: a }), ...(b && b !== a ? [player('b', { countryId: b, slot: 1, order: 1 })] : [])];
        return near(earthSides(lobby(people, {}, { mapId: m.id }), 'a').facing, battlefieldAt(m.id)) < farthest ? [`${m.id} with ${a} and ${b}`] : [];
      }),
    ),
  );
  check(hidden.length === 0, `earth: the battlefield is well on the near side, whoever fights there: ${hidden.join(', ')}`);
  const war = earthSides(lobby([player('a', { countryId: 'usa' })], {}, { mapId: 'gulf', theatre: 'gulf' }), 'a');
  check(war.closed && war.mine === 'usa' && war.rivals.join() === 'iran' && war.leaders.iran === 'Bots', `earth: a crisis shows both sides, also the one without people: ${JSON.stringify(war)}`);
  const undecided = earthSides(l, 'd');
  check(undecided.mine === null && undecided.rivals.length === 3, 'earth: nations light up for a commander who has none yet');
  const empty = earthSides(lobby([player('a')], {}, { mapId: 'world' }), 'a');
  check(empty.facing.every(Number.isFinite), 'earth: an empty room on the world map has a side to show');
  check(leavesSomething(l, seats[1]) && !leavesSomething(l, seats[0]), 'switching asks only when a teammate or roles are left behind');
}

if (failures) {
  console.error(`lobby model checks: ${failures} failed, ${passed} passed`);
  process.exit(1);
}
console.log(`lobby model checks: ${passed} passed`);
