'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ROOM_CODE_RE, parseTeam } from '@/lib/invite';
import { getCountry } from '@/config/countries';
import NationEmblem from '@/app/components/NationEmblem';
import { joinAndSeat, playVsAiUrl } from '@/lib/quickPlay';
import { getRelay } from '@/lib/relayClient';
import { profileExistedAtLoad, saveProfile } from '@/lib/profile';
import type { CodeBriefing, ErrorCode } from '@/shared/types';
import { getMapCatalogEntry } from '@/config/maps/catalog';
import PlayButton from '@/app/components/PlayButton';
import CallSignInput from '@/app/identity/CallSignInput';
import Insignia from '@/app/identity/Insignia';
import { useProfile } from '@/app/identity/useProfile';
import RemovedScreen from '@/app/lobby/screens/RemovedScreen';
import RelayDownScreen from '@/app/lobby/screens/RelayDownScreen';
import Panel from '@/app/lobby/ui/Panel';

const FAILURE_LINK =
  'flex min-h-[44px] items-center justify-center border border-[var(--line)] text-[13px] text-[var(--text)] hover:border-[var(--accent)]';

/** Under PLAY on every invite-failure card: retype the code, or browse the open briefings. */
function FailureLinks() {
  return (
    <div className="grid grid-cols-2 gap-2">
      <Link href="/play#join" className={FAILURE_LINK}>
        Enter a code
      </Link>
      <Link href="/matches" className={FAILURE_LINK}>
        Browse matches
      </Link>
    </div>
  );
}

type Phase = 'countdown' | 'checking' | 'first' | 'joining' | { error: ErrorCode | 'TIMEOUT' | 'OFFLINE' };

const AUTO_JOIN_MS = 1500;
/** Background retries while HQ is unreachable (same backoff as /lobby): 2 s, doubling, capped at 10 s. */
const BACKGROUND_RETRY_MIN_MS = 2000;
const BACKGROUND_RETRY_MAX_MS = 10_000;

/**
 * The invite landing (docs/player-flows.md D8, 7.4) for /join/CODE and /lobby?code=CODE. With a
 * profile from an earlier visit it auto-joins after 1.5 s (Cancel stops it); on a first visit it shows
 * one card: the generated call sign (editable) and Join briefing. Seats per D6, then /lobby. Before that
 * card it asks the relay whether the code is open (CHECK_CODE): an unknown, started or full briefing is
 * reported at once instead of after Join briefing (playtest 6).
 */
export default function InviteLanding({ rawCode, rawTeam = null }: { rawCode: string; rawTeam?: string | null }) {
  const router = useRouter();
  const profile = useProfile();
  const code = rawCode.trim().toUpperCase();
  const valid = ROOM_CODE_RE.test(code);
  /** A "Same team" link: the nation to share with whoever sent it. */
  const team = parseTeam(rawTeam);
  const [phase, setPhase] = useState<Phase>(() => (profileExistedAtLoad() ? 'countdown' : 'checking'));
  /** Who invites and what the briefing is (CHECK_CODE), for the Join briefing card; null when unknown. */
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
   * Join briefing was pressed while a cancelled join was still finishing (awaitJoin cannot tell two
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
        setPhase(profileExistedAtLoad() ? 'countdown' : 'first');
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
    return wanted() ? err : null;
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
   * Stop a join in flight: it is undone if it still lands, and the player gets the Join briefing card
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
    if (!valid || phase !== 'countdown') return;
    const t = setTimeout(() => void join(), AUTO_JOIN_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- join is stable for this code
  }, [valid, phase]);

  const wrap = (children: React.ReactNode) => <div className="mx-auto flex w-full max-w-[480px] flex-1 flex-col justify-center gap-4 py-10">{children}</div>;

  if (!valid)
    return wrap(
      <Panel labelledBy="invite-broken">
        <h1 id="invite-broken" className="text-xl font-semibold text-[var(--text-strong)]">
          That invite link is broken.
        </h1>
        <p className="text-sm text-[var(--text-muted)]">Room codes are 5 characters. Ask for a new link, or press Play to find or start a briefing.</p>
        <PlayButton />
        <FailureLinks />
      </Panel>,
    );

  if (typeof phase === 'object') {
    const e = phase.error;
    if (e === 'KICKED') return <RemovedScreen code="KICKED" onBack={() => router.replace('/play')} />;
    if (e === 'OFFLINE')
      return (
        <RelayDownScreen context={`Can't reach HQ to join ${code}`} onRetry={() => void retryJoin()} onOffline={() => router.push(playVsAiUrl())} />
      );
    return wrap(
      <Panel labelledBy="invite-closed">
        <h1 id="invite-closed" className="text-xl font-semibold text-[var(--text-strong)]">
          {e === 'ROOM_NOT_FOUND'
            ? `No briefing with code ${code}.`
            : e === 'WRONG_PHASE'
              ? 'That briefing already deployed.'
              : e === 'ROOM_FULL'
                ? 'That briefing is full.'
                : 'Could not join that briefing.'}
        </h1>
        <p className="text-sm text-[var(--text-muted)]">
          {e === 'ROOM_NOT_FOUND' ? 'Check the code, or ask for a new link. ' : ''}Play finds or starts a briefing for you instead.
        </p>
        <PlayButton />
        {/* Same pair as the broken-link card: a mistyped code is the likely cause (playtest 5). */}
        <FailureLinks />
      </Panel>,
    );
  }

  if (phase === 'first')
    return wrap(
      <Panel labelledBy="invite-first">
        <p className="text-[13px] font-semibold text-[var(--accent)]">Invitation · briefing {code}</p>
        <h1 id="invite-first" className="text-2xl font-bold tracking-tight text-[var(--text-strong)]">
          You have been called up.
        </h1>
        {/* Playtest 11: the card said nothing about who invited you or to what. */}
        {briefing && (
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-y border-[var(--line)] py-2 text-sm">
            <dt className="text-[13px] text-[var(--text-muted)]">Host</dt>
            <dd className="min-w-0 truncate text-[var(--text-strong)]">{briefing.hostName}</dd>
            <dt className="text-[13px] text-[var(--text-muted)]">Map</dt>
            <dd className="text-[var(--text-strong)]">{getMapCatalogEntry(briefing.mapId).name}</dd>
            <dt className="text-[13px] text-[var(--text-muted)]">Players</dt>
            <dd className="text-[var(--text-strong)]">
              {briefing.humans} of {briefing.maxPlayers} commanders{briefing.aiNations > 0 ? ` · ${briefing.aiNations} AI ${briefing.aiNations === 1 ? 'nation' : 'nations'}` : ''}
            </dd>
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
          className="min-h-[56px] rounded-sm bg-[var(--cta)] text-[15px] font-bold text-[var(--on-cta)] hover:bg-[var(--cta-hover)]"
        >
          Join briefing
        </button>
        {/* Playtest 11: after Cancel the card had no way back but the logo. */}
        <Link href="/" className={FAILURE_LINK}>
          Not now · Back to HQ
        </Link>
        <p className="text-xs text-[var(--text-muted)]">Your call sign is stored on this device only. You can change it any time.</p>
      </Panel>,
    );

  return wrap(
    <div role="status" aria-live="polite" className="bf-ticks flex flex-col items-center gap-3 rounded-sm border border-[var(--line)] bg-[var(--panel)] p-6 text-center">
      <span aria-hidden className="bf-pulse h-2 w-2 bg-[var(--accent)]" />
      <p className="text-[13px] font-semibold text-[var(--text-strong)]">
        {phase === 'checking' ? `Checking briefing ${code}…` : `Joining briefing ${code}…`}
      </p>
      {phase !== 'checking' && <p className="text-xs text-[var(--text-muted)]">as {profile.callSign}{team ? `, same team in ${getCountry(team).name}` : ''}</p>}
      {(phase === 'countdown' || phase === 'joining') && (
        <button
          type="button"
          // Cancel during the countdown runs the first visit's code check (playtest 7): it opens the
          // link (the header said LINKING… forever on a socket never asked for) and reports a closed
          // or full briefing before the Join briefing card.
          onClick={() => (phase === 'joining' ? cancelJoin() : setPhase('checking'))}
          className="min-h-[44px] px-3 text-[13px] text-[var(--text-muted)] hover:text-[var(--text-strong)]"
        >
          Cancel
        </button>
      )}
    </div>,
  );
}
