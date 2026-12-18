'use client';

import { use, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { browser } from 'react-dom';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { askSeatLiveElsewhere, getRelay, loadMatchSession, loadRejoin, navigationAllowsRestore, relayStore, type RegroupFailure } from '@/lib/relayClient';
import { joinAndSeat } from '@/lib/quickPlay';
import { dismissToast, showToast } from '@/app/toasts/toastStore';
import { isSkirmishMatchId, loadSkirmish, pinSkirmishCountries, showsSkirmishResult, skirmishSetupQuery } from '@/lib/skirmish';
import { DISCONNECT_GRACE_MS, PARKED_HOLD_MS, nationOfSeat } from '@/shared/types';
import HubFrame from '@/app/shell/HubFrame';
import { ErrorCard, HqLink, errorBtn } from '@/app/shell/ErrorCard';
import SkirmishEnded from './SkirmishEnded';
import { connectionLostCopy, regroupOfferCopy } from './game/hudText';
import { buildHistoryEntry } from './game/matchRecord';
import { upgradeAbandoned, voidAbandoned } from '@/lib/history';
import { useHistory } from '@/app/identity/useProfile';
import type { ErrorMsg } from '@/shared/types';
import { useArmedConfirm } from './useArmedConfirm';

function LoadingBattlefield() {
  return (
    <div className="flex h-full items-center justify-center font-mono text-sm uppercase tracking-[0.3em] text-teal-300/70">
      Deploying battlefield…
    </div>
  );
}

// Canvas + engine bundle: browser-only and code-split from the route (Next 16: ssr:false
// must be used from a Client Component).
/**
 * How long a dropped seat can still come back (the relay's grace plus its parked hold), in player words
 * (polish loop 38: the copy still promised the old 15 s window after the hold grew to a minute).
 */
const RESUME_S = Math.round((DISCONNECT_GRACE_MS + PARKED_HOLD_MS) / 1000);
const RESUME_WINDOW = RESUME_S >= 55 && RESUME_S <= 65 ? 'about a minute' : `${RESUME_S} seconds`;

/** A tab told its seat is live in another tab asks again this often (playtest 12); well inside the relay's grace. */
const SEAT_RECHECK_MS = 2000;

/** Seconds the reconnect screen's Leave stays armed for its confirming second tap. */
const LEAVE_CONFIRM_S = 5;

const GameCanvas = dynamic(() => import('./GameCanvas'), { ssr: false, loading: LoadingBattlefield });

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

export default function PlayClient() {
  // The relay socket and sessionStorage exist only in the browser.
  use(browser('The match is driven by a browser WebSocket and sessionStorage.'));

  const params = useParams<{ matchId: string }>();
  const search = useSearchParams();
  const snap = useSyncExternalStore(relayStore.subscribe, relayStore.getSnapshot, relayStore.getServerSnapshot);

  const matchId = safeDecode(params.matchId ?? '');
  const seedHint = search.get('seed');
  const router = useRouter();

  // Regroup / Play again moved this socket into a waiting briefing: follow it to the lobby.
  const movedTo =
    !isSkirmishMatchId(matchId) && snap.lobby?.phase === 'waiting' && snap.lobby.matchId !== matchId ? snap.lobby.matchId : null;
  useEffect(() => {
    if (movedTo) router.replace('/lobby');
  }, [movedTo, router]);

  // A squadmate regrouped after the match (docs/player-flows.md 7.5): offer to follow them.
  // The toast belongs to this finished match's results: it is dismissed when the player leaves them
  // (unmount, or the relay's match is no longer this one), so a later click can never pull the
  // player out of another battle or briefing.
  const offer = snap.regroupOffer;
  const regroupToasts = useRef(new Set<number>());
  useEffect(() => {
    if (!offer) return;
    getRelay().clearRegroupOffer();
    const ids = regroupToasts.current;
    const at = getRelay().getSnapshot();
    const copy = regroupOfferCopy(at.match, at.playerId, offer.name);
    const id = showToast({
      key: `regroup-${offer.code}`,
      title: copy.title,
      body: copy.body,
      tone: 'info',
      // A minute: the squadmate may read the results for a while first.
      durationMs: 60_000,
      actions: [
        {
          label: 'Join',
          onClick: () => {
            const now = getRelay().getSnapshot();
            // Already somewhere else (another match, or seated in a briefing): joining would leave it.
            if ((now.match && now.match.matchId !== matchId) || now.lobby?.phase === 'waiting') {
              dismissToast(id);
              ids.delete(id);
              return;
            }
            void joinAndSeat({ code: offer.code }, (url) => router.replace(url));
          },
        },
      ],
    });
    ids.add(id);
  }, [offer, router, matchId]);
  const liveMatchId = snap.match?.matchId ?? null;
  useEffect(() => {
    if (liveMatchId === matchId) return;
    for (const id of regroupToasts.current) dismissToast(id);
    regroupToasts.current.clear();
  }, [liveMatchId, matchId]);
  useEffect(() => {
    const ids = regroupToasts.current;
    return () => {
      for (const id of ids) dismissToast(id);
      ids.clear();
    };
  }, [matchId]);
  // A duplicated tab (its sessionStorage holds the seat, but it did not reload): ask this browser's
  // other tabs whether one is playing this match, so it says so instead of "Connection lost".
  // 'asking' until answered (at most ~0.4 s); a tab that runs the match itself never asks.
  const notLiveHere = !isSkirmishMatchId(matchId) && !(snap.match?.matchId === matchId) && !snap.restoring;
  const [otherTab, setOtherTab] = useState<{ matchId: string; live: boolean } | null>(null);
  // A reload goes through RestoreSeat instead (its SEAT_IN_USE answer asks the same question).
  // A copy that already gave up its seat copy (no stored seat left) still knows the match: ask too.
  const mayAsk =
    notLiveHere && (loadRejoin(matchId) !== null ? !navigationAllowsRestore() : loadMatchSession(matchId) !== null);
  useEffect(() => {
    if (!mayAsk) return;
    let cancelled = false;
    void askSeatLiveElsewhere(matchId).then((live) => {
      if (!cancelled) setOtherTab({ matchId, live });
    });
    return () => {
      cancelled = true;
    };
  }, [mayAsk, matchId]);
  const otherTabLive = otherTab?.matchId === matchId ? otherTab.live : mayAsk ? 'asking' : null;
  // Playtest 12: the copy kept saying 'Playing in another tab' after that tab was closed, and the seat
  // timed out unless the player guessed F5. While it says so (or the relay said SEAT_IN_USE), ask again
  // every few seconds; once no tab answers, take the seat back here inside the relay's grace.
  const seatElsewhere = (otherTabLive === true || snap.lastError?.code === 'SEAT_IN_USE') && !snap.restoring && snap.match?.matchId !== matchId;
  useEffect(() => {
    if (!seatElsewhere) return;
    let cancelled = false;
    const timer = setInterval(() => {
      void askSeatLiveElsewhere(matchId).then((live) => {
        if (cancelled || live) return;
        cancelled = true;
        clearInterval(timer);
        // No stored seat to reclaim (a copy that only knows the match): it says Connection lost instead.
        if (!getRelay().restoreSeat(matchId)) setOtherTab({ matchId, live: false });
      });
    }, SEAT_RECHECK_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [seatElsewhere, matchId]);
  if (movedTo) return <LoadingBriefing />;

  // Single-player skirmish: config + AI seats come from sessionStorage; no relay involved.
  if (isSkirmishMatchId(matchId)) {
    const s = loadSkirmish(matchId);
    if (!s) {
      return <SkirmishEnded />;
    }
    // Playtest 13: a reload after the Victory card restarted the same skirmish at 0:00. Polish loop 66:
    // only a fresh open shows the card; the battle that just finished here keeps its results overlay.
    if (s.finished && showsSkirmishResult(s)) {
      return <SkirmishEnded finished={s.finished} setupHref={s.setup ? `/skirmish?${skirmishSetupQuery(pinSkirmishCountries(s.setup, s.config))}` : '/skirmish'} />;
    }
    return <GameCanvas key={s.config.matchId} config={s.config} seatId={s.playerId} bots={s.bots} skirmishSetup={s.setup} />;
  }
  const live = snap.match;
  const playerId = snap.playerId;

  if (!live || live.matchId !== matchId || !playerId) {
    if (otherTabLive === 'asking' && !snap.lastError) return <LoadingBattlefield />;
    if (otherTabLive === true && !snap.restoring) {
      return (
        <Screen kicker="Seat in use" title="Playing in another tab" tone="warn" newBattle={false}>
          <p>
            Match <b className="font-mono text-[var(--text-strong)]">{matchId || '—'}</b> is live in another tab or window of this browser.
            Switch to that tab to keep playing; you can close this one (it leaves your seat alone). Closed that tab instead? This one
            takes your seat back within a few seconds.
          </p>
        </Screen>
      );
    }
    // A page reload (or Back) mid-match: this tab stored the seat; reclaim it inside the relay's grace.
    // A duplicated tab copies sessionStorage too, but it must not take the seat from the original.
    if (snap.restoring === matchId || (!snap.lastError && !live && loadRejoin(matchId) && navigationAllowsRestore())) {
      // A battle this tab saw end: the relay answers with its result (no seat to hold, nothing to forfeit).
      return loadRejoin(matchId)?.finished ? <LoadingResult matchId={matchId} /> : <RestoreSeat matchId={matchId} />;
    }
    if (snap.leftMatchId === matchId && !snap.lastError) {
      return (
        <Screen kicker="Seat released" title="You left this match" tone="warn">
          <p>
            You left match <b className="font-mono text-[var(--text-strong)]">{matchId || '—'}</b>. Your seat was released; start or join a new
            battle from HQ.
          </p>
        </Screen>
      );
    }
    const stored = loadMatchSession(matchId);
    // Never seated here (a friend's pasted /play link, a stale bookmark): nothing will reconnect.
    if (!stored && !loadRejoin(matchId) && !snap.lastError) {
      // A seat's own battle link (?player=…) opened in a new tab: the seat lives only in the tab that
      // played it (per-tab storage), so do not call it "not your battle" (playtest 6: after a frozen
      // tab was dropped, its player was told the finished match was not theirs).
      const seatLink = search.get('player') !== null;
      return (
        // The hub shell around it (playtest 5): PLAY and Back to HQ are one click, like the 404 page.
        <div className="h-full overflow-y-auto">
          <HubFrame>
            <ErrorCard
              kicker="Battle not found here"
              // Playtest 12: 'Not your battle' accused the player of a typo or a stale link.
              title={seatLink ? 'Battle not in this tab' : 'Battle not found'}
              tone="warn"
              actions={
                <>
                  <Link href="/play" className={errorBtn.primary}>
                    Play
                  </Link>
                  <Link href="/play#join" className={errorBtn.outline}>
                    Enter a code
                  </Link>
                  <HqLink />
                </>
              }
            >
              {seatLink ? (
                <p>
                  Match <b className="font-mono text-[var(--text-strong)]">{matchId || '—'}</b> was played in another tab, and only
                  that tab can take its seat back. If that tab froze or closed for too long, your seat was released and the battle
                  went on without you; it may be over by now. Start a new battle, or ask your squad for their invite link
                  or room code to regroup.
                </p>
              ) : (
                <p>
                  {printableMatchId(matchId) ? (
                    <>
                      Match <b className="font-mono text-[var(--text-strong)]">{printableMatchId(matchId)}</b> is not running in this tab.
                    </>
                  ) : (
                    // Playtest 12: /play/%00 printed 'Match   is not running' with an empty name.
                    'This battle link is not valid.'
                  )}{' '}
                  To join friends, ask for their invite link or room code; running battles cannot be joined.
                </p>
              )}
              <Link href="/matches" className="mt-3 inline-block font-mono text-xs uppercase tracking-widest text-[var(--accent)] underline-offset-4 hover:underline">
                Open matches
              </Link>
            </ErrorCard>
          </HubFrame>
        </div>
      );
    }
    // A refused REJOIN after a reload lands here, not in GameCanvas (polish loop 57): it said 'Seat
    // released' even when the relay had restarted, and a battle that ended while away had no result.
    if (snap.lastError?.code === 'REJOIN_FAILED') return <RejoinRefused matchId={matchId} error={snap.lastError} endedAway={snap.endedAway === matchId} seen={snap.endedSeen} />;
    const elsewhere = snap.lastError?.code === 'SEAT_IN_USE';
    // Polish loop 41: a reload's restore ran out of attempts (no error, and the stored seat is gone):
    // nothing retries, so do not promise a reconnect. With the seat still stored, offer a retry.
    const rejoinStored = !snap.lastError && !!loadRejoin(matchId);
    const gaveUp = !snap.lastError && !rejoinStored;
    return (
      <Screen
        kicker={elsewhere ? 'Seat in use' : 'Uplink lost'}
        title={elsewhere ? 'Playing in another tab' : gaveUp ? 'Could not reconnect' : 'Connection lost'}
        tone={elsewhere ? 'warn' : 'err'}
        newBattle={!elsewhere}
        extraAction={
          rejoinStored ? (
            <button type="button" onClick={() => getRelay().restoreSeat(matchId)} className={errorBtn.outline}>
              Try again
            </button>
          ) : null
        }
      >
        <p>
          {elsewhere ? (
            <>
              Your seat in match <b className="font-mono text-[var(--text-strong)]">{matchId || '—'}</b> is still connected in another tab
              or window. Carry on there, or close it: this tab then takes the seat back within a few seconds.
            </>
          ) : gaveUp ? (
            <>
              HQ did not answer in time, so your seat in match <b className="font-mono text-[var(--text-strong)]">{matchId || '—'}</b> was
              released and the battle went on without you. Start a new battle, or ask your squad for their invite link or room code.
            </>
          ) : (
            <>
              There is no live connection to match <b className="font-mono text-[var(--text-strong)]">{matchId || '—'}</b>. A dropped link or
              a page reload reconnects on its own for up to {RESUME_WINDOW} while the battle goes on; after that the seat is released.
            </>
          )}
        </p>
      </Screen>
    );
  }

  if (seedHint !== null && Number(seedHint) !== live.matchSeed) {
    return (
      <Screen kicker="Link out of date" title="Match mismatch" tone="warn">
        <p>The link&apos;s seed does not match the running match. Go back to HQ and open the battle from your briefing.</p>
      </Screen>
    );
  }

  // Online, the connection is a seat (it sends commands as that seat); the game runs from its
  // nation's point of view. The controller derives the nation from the seat itself.
  const nationId = nationOfSeat(live, playerId);
  if (!live.players.some((p) => p.id === nationId)) {
    return (
      <Screen kicker="Battle not found here" title="Not in this match" tone="warn">
        <p>This connection is not one of the players in match {live.matchId}.</p>
      </Screen>
    );
  }

  return <GameCanvas key={`${live.matchId}:${live.matchSeed}:${playerId}`} config={live} seatId={playerId} />;
}

/**
 * The relay refused this tab's REJOIN (after a reload, so no GameCanvas): the same words as the in-game
 * connection-lost card (relay restarted, dropped, or ended while away with its result), Regroup when
 * the battle is over, and that result on the service record in place of the pagehide 'abandoned'.
 */
function RejoinRefused({ matchId, error, endedAway, seen }: { matchId: string; error: ErrorMsg; endedAway: boolean; seen: boolean }) {
  const router = useRouter();
  const history = useHistory();
  const [regrouping, setRegrouping] = useState(false);
  const outcome = endedAway ? (error.outcome ?? null) : null;
  const copy = connectionLostCopy(error.code, endedAway, false, error.dropped === true, outcome, error.gone === true, seen);
  const known = history.find((e) => e.id === matchId) ?? null;
  const gone = error.gone === true;
  useEffect(() => {
    // The relay no longer runs the battle (restart / redeploy): the pagehide 'abandoned' is void.
    if (gone && !outcome) return void voidAbandoned(matchId);
    if (!outcome) return;
    if (known) {
      if (known.result === 'abandoned') upgradeAbandoned({ ...known, result: outcome });
      return;
    }
    const s = loadMatchSession(matchId);
    const e = s ? buildHistoryEntry(s.config, s.playerId, { skirmish: false, result: outcome, durationS: 0 }) : null;
    if (e) upgradeAbandoned(e);
  }, [outcome, known, matchId, gone]);
  const regroup = () => {
    if (regrouping) return;
    setRegrouping(true);
    getRelay()
      .regroup()
      .then((r) => {
        // 'moved': this page follows the socket to the new briefing (movedTo); take the same nation there.
        if (r.kind === 'moved') {
          const s = loadMatchSession(matchId);
          const mine = s?.config.players.find((p) => p.id === nationOfSeat(s.config, s.playerId));
          if (mine) getRelay().send({ type: 'SELECT_COUNTRY', countryId: mine.countryId });
        } else if (r.kind === 'offer') {
          void joinAndSeat({ code: r.code }, (url) => router.replace(url)).then((err) => {
            if (err) setRegrouping(false);
          });
        }
      })
      .catch((f: RegroupFailure) => {
        setRegrouping(false);
        showToast(
          f.code === 'WRONG_PHASE'
            ? { key: 'regroup', title: 'Regroup not open yet', body: 'Regroup opens once the result is confirmed.', tone: 'info' }
            : { key: 'regroup', title: 'Regroup unavailable', body: f.code === 'OFFLINE' ? 'Could not reach HQ.' : f.message, tone: 'warning' },
        );
      });
  };
  return (
    <Screen
      kicker={endedAway ? 'Battle over' : 'Uplink lost'}
      title={copy.title}
      tone={endedAway || error.gone ? 'warn' : 'err'}
      extraPrimary={copy.action === 'regroup'}
      extraAction={
        copy.action === 'regroup' ? (
          <button type="button" onClick={regroup} disabled={regrouping} className={errorBtn.primary}>
            {regrouping ? 'Regrouping…' : 'Regroup'}
          </button>
        ) : null
      }
    >
      <p>
        Match <b className="font-mono text-[var(--text-strong)]">{matchId || '—'}</b>: {copy.body}
      </p>
    </Screen>
  );
}

/** Page reload during an online match: REJOIN with the stored seat; the match renders once REJOINED. */
function RestoreSeat({ matchId }: { matchId: string }) {
  const router = useRouter();
  // Polish loop 54: this screen flashes by on every reload; one stray tap must not forfeit the seat.
  const confirm = useArmedConfirm(LEAVE_CONFIRM_S);
  useEffect(() => {
    getRelay().restoreSeat(matchId);
  }, [matchId]);
  const giveUp = () => {
    getRelay().leaveMatch(); // frees the seat now (after the REJOIN lands) and forgets it
    // Same notice as leaving from the battlefield (GameCanvas leave()).
    showToast({ key: 'left-match', title: `You left ${matchId}`, body: 'You forfeited a running battle: it counts as a defeat.', tone: 'info' });
    router.replace('/');
  };
  return (
    <div role="status" aria-live="polite" className="flex h-full items-center justify-center p-6">
      <div className="w-[min(28rem,100%)] rounded-sm border border-l-2 border-[#1f2a36] border-l-[#f2b544] bg-[#0d131a]/95 p-8 text-center shadow-md shadow-black/40">
        <div className="font-mono text-[10px] uppercase tracking-[0.35em] text-[#f2b544]">Re-establishing uplink</div>
        <h1 className="mt-2 font-mono text-xl font-bold uppercase tracking-[0.2em] text-[#e6edf3]">Reconnecting to your battle…</h1>
        <p className="mt-3 text-sm text-[#c4ced8]">
          Your seat in <b className="font-mono text-[#e6edf3]">{matchId}</b> is held while the battle goes on (up to {RESUME_WINDOW}). Hang tight, commander.
        </p>
        <div className="mx-auto mt-5 h-1 w-40 overflow-hidden rounded-sm bg-[#1f2a36]">
          <div className="h-full w-1/3 motion-safe:animate-pulse bg-[#f2b544]/80" />
        </div>
        <button
          type="button"
          onClick={confirm.armed ? giveUp : confirm.arm}
          className={`mt-6 min-h-[44px] rounded-sm border px-4 font-mono text-xs uppercase tracking-widest ${
            confirm.armed
              ? 'border-rose-400/70 bg-rose-950/60 text-rose-200 hover:bg-rose-950'
              : 'border-[#2a3846] text-[#c4ced8] hover:border-[#2dd4bf] hover:text-[#e6edf3]'
          }`}
        >
          {confirm.armed ? `Tap again to forfeit (counts as a defeat) · ${confirm.left}` : 'Leave the battle'}
        </button>
        <p className="mt-2 text-xs text-[#c4ced8]/80">Leaving gives up your seat: the battle goes on without you.</p>
      </div>
    </div>
  );
}

/** Reload of a finished battle: the stored seat asks the relay for its result (RejoinRefused shows it). */
function LoadingResult({ matchId }: { matchId: string }) {
  useEffect(() => {
    getRelay().restoreSeat(matchId);
  }, [matchId]);
  return (
    <div role="status" aria-live="polite" className="flex h-full items-center justify-center font-mono text-sm uppercase tracking-[0.3em] text-teal-300/70">
      Loading after-action report…
    </div>
  );
}

function LoadingBriefing() {
  return (
    <div role="status" className="flex h-full items-center justify-center font-mono text-sm uppercase tracking-[0.3em] text-teal-300/70">
      Moving to briefing…
    </div>
  );
}

/** The match id as a player can read it, or null for a blank or garbage one (control characters, odd symbols). */
function printableMatchId(matchId: string): string | null {
  const id = matchId.trim();
  return /^[\w-]{1,64}$/.test(id) ? id : null;
}

/** A dead-end screen in the hub shell (nav, PLAY one click away), like 'Not your battle'. */
function Screen({
  kicker,
  title,
  tone,
  extraAction = null,
  extraPrimary = false,
  newBattle = true,
  children,
}: {
  kicker: string;
  title: string;
  tone: 'err' | 'warn';
  /** An action before the standard ones (e.g. Try again). */
  extraAction?: ReactNode;
  /** `extraAction` is the card's one primary (Regroup): Play drops to an outline (playtest 13: two yellow buttons). */
  extraPrimary?: boolean;
  /**
   * Offer Play / Enter a code. Off while this seat is live in another tab (playtest 10: Play led to
   * a hub whose PLAY was refused with 'You are in a battle in another tab', a circle).
   */
  newBattle?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="h-full overflow-y-auto">
      <HubFrame>
        <ErrorCard
          kicker={kicker}
          title={title}
          tone={tone}
          actions={
            <>
              {extraAction}
              {newBattle && (
                <>
                  <Link href="/play" className={extraPrimary ? errorBtn.outline : errorBtn.primary}>
                    Play
                  </Link>
                  <Link href="/play#join" className={errorBtn.outline}>
                    Enter a code
                  </Link>
                </>
              )}
              <HqLink primary={!newBattle && !extraAction} />
            </>
          }
        >
          {children}
        </ErrorCard>
      </HubFrame>
    </div>
  );
}
