'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { FIND_PLAYERS } from '@/config/playNames';
import { ROOM_CODE_RE, parseTeam } from '@/lib/invite';
import { getCountry } from '@/config/countries';
import NationEmblem from '@/app/components/NationEmblem';
import { joinAndSeat, playVsAiUrl } from '@/lib/quickPlay';
import { getRelay } from '@/lib/relayClient';
import { profileExistedAtLoad, saveProfile } from '@/lib/profile';
import type { CodeBriefing, ErrorCode } from '@/shared/types';
import { getMapCatalogEntry } from '@/config/maps/catalog';
import PlayButton from '@/app/components/PlayButton';
import { Fact } from '@/app/menu/Panel';
import CallSignInput from '@/app/identity/CallSignInput';
import Insignia from '@/app/identity/Insignia';
import { useProfile } from '@/app/identity/useProfile';
import { TERMINAL_CODES } from '@/app/lobby/errors';
import RemovedScreen from '@/app/lobby/screens/RemovedScreen';
import RelayDownScreen from '@/app/lobby/screens/RelayDownScreen';

const FAILURE_LINK = 'menu-act menu-act-plain';

/** Under QUICK MATCH on every card of a failed invite: retype the code, or see the open rooms. */
function FailureLinks() {
  return (
    <div className="flex flex-wrap gap-2">
      <Link href="/play#join" className={FAILURE_LINK}>
        Enter a code
      </Link>
      <Link href="/matches" className={FAILURE_LINK}>
        Browse battles
      </Link>
    </div>
  );
}

/** `starting`: somebody who has played before is on his way in at once. */
type Phase = 'starting' | 'checking' | 'first' | 'joining' | { error: ErrorCode | 'TIMEOUT' | 'OFFLINE' };

/** Background retries while HQ is unreachable (same backoff as /lobby): 2 s, doubling, capped at 10 s. */
const BACKGROUND_RETRY_MIN_MS = 2000;
const BACKGROUND_RETRY_MAX_MS = 10_000;

/**
 * The invite landing (docs/player-flows.md D8, 7.4) for /join/CODE and /lobby?code=CODE. With a
 * profile from an earlier visit it joins at once (Cancel undoes it); on a first visit it shows
 * one card: the generated call sign (editable) and Join room. Seats per D6, then /lobby. Before that
 * card it asks the relay whether the code is open (CHECK_CODE): an unknown, started or full briefing is
 * reported at once instead of after Join room (playtest 6).
 */
export default function InviteLanding({ rawCode, rawTeam = null }: { rawCode: string; rawTeam?: string | null }) {
  const router = useRouter();
  const profile = useProfile();
  const code = rawCode.trim().toUpperCase();
  const valid = ROOM_CODE_RE.test(code);
  /** A "Same team" link: the nation to share with whoever sent it. */
  const team = parseTeam(rawTeam);
  const [phase, setPhase] = useState<Phase>(() => (profileExistedAtLoad() ? 'starting' : 'checking'));
  /** Who invites and what the briefing is (CHECK_CODE), for the Join room card; null when unknown. */
  const [briefing, setBriefing] = useState<CodeBriefing | null>(null);
  const started = useRef(false);
  /**
   * The join in flight is still wanted: false once this page is left (unmounted or hidden) or the
   * player pressed Cancel. A join that lands after that is undone instead of seating the player and
   * pulling them back to /lobby (polish loop 31). Each attempt has its own token.
   */
  const live = useRef(false);
  const attempt = useRef(0);
  /**
   * Join room was pressed while a cancelled join was still finishing (awaitJoin cannot tell two
   * joins apart, so joins stay serialized): it starts as soon as that one ends (polish loop 54).
   */
  const queued = useRef(false);
  const phaseRef = useRef(phase);
  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);
  useEffect(() => {
    live.current = true;
    const attempts = attempt;
    return () => {
      live.current = false;
      // Hidden mid-join (Back, with the route kept alive): the join is abandoned, so the page must
      // come back with a live card instead of 'Joining…' with nothing in flight.
      if (phaseRef.current === 'joining') {
        attempts.current++;
        queued.current = false;
        setPhase(profileExistedAtLoad() ? 'starting' : 'first');
      }
    };
  }, []);

  const run = async (n: number) => {
    const wanted = () => live.current && attempt.current === n;
    const err = await joinAndSeat({ code }, (url) => router.replace(url), { toastErrors: false, stillWanted: wanted, team });
    started.current = false;
    if (queued.current) {
      queued.current = false;
      void join();
    }
    if (wanted()) return err;
    // Cancelled, and undone by now: the card says who invites and to what, without this player among them.
    if (live.current && !started.current && !briefing) setBriefing((await getRelay().checkCode(code))?.briefing ?? null);
    return null;
  };

  async function join() {
    if (started.current) {
      // A cancelled join is still finishing: queue this one instead of ignoring the press.
      if (!queued.current) {
        queued.current = true;
        setPhase('joining');
      }
      return;
    }
    started.current = true;
    setPhase('joining');
    const err = await run(++attempt.current);
    if (err) setPhase({ error: err });
  }

  /** Retry from the relay-down card: stays on that card (its own "Retrying…" feedback) until it works. */
  const retryJoin = async () => {
    if (started.current) return;
    started.current = true;
    const err = await run(++attempt.current);
    if (err) setPhase({ error: err });
  };

  /**
   * Stop a join in flight: it is undone if it still lands, and the player gets the Join room card
   * (a new join is queued until the cancelled one has finished: `started` stays set until then).
   */
  const cancelJoin = () => {
    attempt.current++;
    queued.current = false;
    setPhase('first');
  };

  // HQ unreachable: keep retrying the join in the background, like /lobby, so an invite tapped while
  // the relay is cold-starting goes through by itself once it is back (playtest 11). The card stays up
  // between attempts; Retry still tries at once.
  const offline = typeof phase === 'object' && phase.error === 'OFFLINE';
  useEffect(() => {
    if (!offline) return;
    let delay = BACKGROUND_RETRY_MIN_MS;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      void retryJoin();
      delay = Math.min(BACKGROUND_RETRY_MAX_MS, delay * 2);
      timer = setTimeout(tick, delay);
    };
    timer = setTimeout(tick, delay);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- retryJoin is stable for this code
  }, [offline]);

  // The room's page comes with the invitation, not after the answer.
  useEffect(() => {
    if (valid) router.prefetch('/lobby');
  }, [valid, router]);

  useEffect(() => {
    if (!valid || phase !== 'checking') return;
    let cancelled = false;
    void getRelay()
      .checkCode(code)
      .then((res) => {
        if (cancelled) return;
        // No answer (offline, rate limited, an older relay): offer the join; it reports any failure.
        setBriefing(res?.briefing ?? null);
        setPhase(res === null || res.status === 'OPEN' ? 'first' : { error: res.status });
      });
    return () => {
      cancelled = true;
    };
  }, [valid, phase, code]);

  useEffect(() => {
    if (!valid || phase !== 'starting') return;
    // Not in the effect itself: a page that is mounted twice joins once.
    const t = setTimeout(() => void join(), 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- join is stable for this code
  }, [valid, phase]);

  if (!valid)
    return (
      <section aria-labelledby="invite-broken" className="menu-message">
        <h1 id="invite-broken">
          Broken invite
        </h1>
        <p className="menu-message-text">Room codes are 5 characters. Ask for a new link, or press {FIND_PLAYERS}.</p>
        <PlayButton />
        <FailureLinks />
      </section>
    );

  if (typeof phase === 'object') {
    const e = phase.error;
    // KICKED, or this page is older than the relay: only a reload helps, and a quick match would fail the same way.
    if (e !== 'TIMEOUT' && e !== 'OFFLINE' && TERMINAL_CODES.has(e)) return <RemovedScreen code={e} onBack={() => router.replace('/play')} />;
    if (e === 'OFFLINE')
      return (
        <RelayDownScreen context={`Can't reach the game server to join ${code}`} onRetry={() => void retryJoin()} onOffline={() => router.push(playVsAiUrl())} />
      );
    return (
      <section aria-labelledby="invite-closed" className="menu-message">
        <h1 id="invite-closed">
          {e === 'ROOM_NOT_FOUND'
            ? `No room ${code}`
            : e === 'WRONG_PHASE'
              ? 'Already in battle'
              : e === 'ROOM_FULL'
                ? 'Room full'
                : 'Could not join'}
        </h1>
        <p className="menu-message-text">
          {e === 'ROOM_NOT_FOUND' ? 'Check the code, or ask for a new link. ' : ''}Press {FIND_PLAYERS} to get into another one.
        </p>
        <PlayButton />
        {/* Same pair as the broken-link card: a mistyped code is the likely cause (playtest 5). */}
        <FailureLinks />
      </section>
    );
  }

  if (phase === 'first')
    return (
      <section aria-labelledby="invite-first" className="menu-message">
        <p className="menu-label">Invitation · room {code}</p>
        <h1 id="invite-first">
          You are called up
        </h1>
        {/* Playtest 11: the card said nothing about who invited you or to what. */}
        {briefing && (
          <dl className="menu-facts">
            <Fact term="Host">{briefing.hostName}</Fact>
            <Fact term="Battlefield">{getMapCatalogEntry(briefing.mapId).name}</Fact>
            <Fact term="Players">
              {briefing.humans} of {briefing.maxPlayers} commanders{briefing.aiNations > 0 ? ` · ${briefing.aiNations} AI ${briefing.aiNations === 1 ? 'nation' : 'nations'}` : ''}
            </Fact>
          </dl>
        )}
        {team && (
          <p className="flex items-center gap-2.5 text-[14px] text-[var(--text)]">
            <NationEmblem nation={team} size={24} />
            <span>
              <span className="font-semibold text-[var(--text-strong)]">Same team.</span> You join {getCountry(team).name} and share its command.
            </span>
          </p>
        )}
        <div className="flex items-center gap-3">
          <Insignia callSign={profile.callSign} emblem={profile.emblem} size={48} />
          <div className="min-w-0 flex-1">
            <CallSignInput value={profile.callSign} onCommit={(callSign) => saveProfile({ callSign })} compact />
          </div>
        </div>
        <button
          type="button"
          onClick={() => void join()}
          data-sfx="deploy"
          className="menu-big"
        >
          <span className="menu-big-label">Join room</span>
        </button>
        {/* Playtest 11: after Cancel the card had no way back but the logo. */}
        <Link href="/" className={`${FAILURE_LINK} self-start`}>
          Not now
        </Link>
      </section>
    );

  return (
    <div role="status" aria-live="polite" className="menu-message">
      <p className="menu-label">Invitation</p>
      <p className="menu-message-title bf-pulse">
        {phase === 'checking' ? `Checking room ${code}…` : `Joining room ${code}…`}
      </p>
      {phase !== 'checking' && <p className="menu-message-text">as {profile.callSign}{team ? `, same team in ${getCountry(team).name}` : ''}</p>}
      {phase !== 'checking' && (
        <button type="button" onClick={cancelJoin} className="menu-act menu-act-plain self-start">
          Cancel
        </button>
      )}
    </div>
  );
}
