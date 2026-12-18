/**
 * Lobby view-model checks (docs/lobby-redesign.md section 3), run by `npm run test:relay`.
 * Pure: builds LobbyState fixtures and checks joinAvailability, claimOptions (ROLE_TAKEN / ROLE_LIMIT
 * for 1–4 seats, mirroring the relay's CLAIM_ROLES rules), the startBlockers order, nationBoard grouping
 * (bloc members missing from COUNTRIES are skipped) and placeError anchors.
 */
import { readFileSync } from 'node:fs';
import { announce, announcements, clearAnnouncements } from '../ui/LiveRegion';
import path from 'node:path';
import { ALL_ROLES, ROLE_PREMIER, ROLE_PRESIDENT, effectiveRoles, maxClaimable } from '@/shared/roles';
import type { LobbyPlayer, LobbyState } from '@/shared/types';
import { BLOCS } from '@/config/blocs';
import { joinCodeErrorCopy } from '@/lib/quickPlay';
import { lastSkirmishSummary } from '@/lib/skirmish';
import { PLAYABLE_COUNTRY_IDS, isCountryId } from '@/config/countries';
import {
  leaveDestination,
  chatChannels,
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
} from '../model';
import { displaySlot } from '@/app/components/slotColors';
import { ERROR_COPY, placeError } from '../errors';
import { DIPLOMACY_LABELS, blocDisclaimer } from '../model';
import { AUTO_AFTER_S, AUTO_TRACK_INIT, COUNTDOWN_S, autoCountdown, nextAutoTrack, type AutoTrack } from '../room/autoDeploy';
import { ROOM_DIPLOMACY_SETTINGS } from '@/shared/types';
import { aiDisplayName } from '@/shared/aiNames';
import { difficultyLevels } from '@/config/aiLabels';
import { SKIRMISH_MODES } from '@/lib/skirmish';
import { defaultSkirmishDifficulty, defaultVsAiDifficulty, type HistoryEntry, type MatchResult } from '@/lib/history';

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
      listed: false,
      quickPlay: false,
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
  check(nations?.fix?.short === 'Add AI & deploy', `the deploy-ai fix says it deploys (${nations?.fix?.short})`);
  {
    const bar = readFileSync(path.join(__dirname, '../room/CommandBar.tsx'), 'utf8');
    check(bar.includes('{fix.short}') && !/>\s*Fix\s*</.test(bar), 'CommandBar renders the blocker fix label, not a bare Fix');
    // Polish loop 62: in the blocked state the fix is the big primary button and Stand down the ghost one.
    check(/variant="primary" size="lg" onClick=\{\(\) => onFix\(fix\.target\)\}/.test(bar) && /variant="ghost" busy=\{pending\} onClick=\{onPrimary\}>\s*Stand down/.test(bar), 'CommandBar: blocked with a fix makes the fix primary and Stand down secondary');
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
  check(nations?.clause === 'the match needs at least 2 nations (1 now)', `nations clause: ${nations?.clause}`);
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
  check(DIPLOMACY_LABELS.off === 'Free-for-all' && DIPLOMACY_LABELS.blocs === 'Starting blocs' && DIPLOMACY_LABELS.locked === 'Locked blocs', 'room labels match Create briefing');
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
  const h = hist('win', 'draw', 'loss');
  check(defaultSkirmishDifficulty(h) === defaultVsAiDifficulty(h), 'skirmish uses the same curve');
}

// Polish loop 44: the bloc disclaimer follows the mode (Locked blocs said "can change alliances").
{
  check(!/can change/i.test(blocDisclaimer('locked')) && /locked/i.test(blocDisclaimer('locked')), `locked disclaimer: ${blocDisclaimer('locked')}`);
  check(!/alliance/i.test(blocDisclaimer('off')), `free-for-all disclaimer mentions no alliances: ${blocDisclaimer('off')}`);
  check(/can change alliances/.test(blocDisclaimer('blocs')) && /can change alliances/.test(blocDisclaimer('open')), 'blocs / open: Presidents can change alliances');
  check(/can change alliances in a match/.test(blocDisclaimer(null)), 'no mode (nation primer): generic wording');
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
  check(held.settings.aiNations.length === 0 ? line.endsWith(' · No AI (Add AI & deploy: Seasoned)') : line.includes(' · AI: '), `room summary line: no AI nations reads 'No AI', not 'AI: Seasoned' (${line})`);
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
  const hub = readFileSync(path.join(appDir, 'playhub', 'PlayHub.tsx'), 'utf8');
  const cont = readFileSync(path.join(appDir, 'home', 'ContinueCard.tsx'), 'utf8');
  check(/lastSkirmishSummary\(last, \{ levels: true \}\)/.test(hub) && /lastSkirmishSummary\(/.test(cont) && !/last\.ai\.length/.test(hub), 'Play hub and Continue card build the line with lastSkirmishSummary');
}

if (failures) {
  console.error(`lobby model checks: ${failures} failed, ${passed} passed`);
  process.exit(1);
}
console.log(`lobby model checks: ${passed} passed`);
