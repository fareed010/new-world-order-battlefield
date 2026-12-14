'use client';

import { use, useEffect, useSyncExternalStore, type ReactNode } from 'react';
import { browser } from 'react-dom';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { getRelay, loadMatchSession, relayStore } from '@/lib/relayClient';
import { joinAndSeat } from '@/lib/quickPlay';
import { showToast } from '@/app/toasts/toastStore';
import { isSkirmishMatchId, loadSkirmish } from '@/lib/skirmish';
import { getCountry, isCountryId } from '@/config/countries';
import { nationOfSeat } from '@/shared/types';

function LoadingBattlefield() {
  return (
    <div className="flex h-full items-center justify-center font-mono text-sm uppercase tracking-[0.3em] text-teal-300/70">
      Deploying battlefield…
    </div>
  );
}

// Canvas + engine bundle: browser-only and code-split from the route (Next 16: ssr:false
// must be used from a Client Component).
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
  const offer = snap.regroupOffer;
  useEffect(() => {
    if (!offer) return;
    getRelay().clearRegroupOffer();
    showToast({
      key: `regroup-${offer.code}`,
      title: `${offer.name} is regrouping`,
      body: 'Same squad, new briefing.',
      tone: 'info',
      actions: [{ label: 'Join', onClick: () => void joinAndSeat({ code: offer.code }, (url) => router.replace(url)) }],
    });
  }, [offer, router]);
  if (movedTo) return <LoadingBriefing />;

  // Single-player skirmish: config + AI seats come from sessionStorage; no relay involved.
  if (isSkirmishMatchId(matchId)) {
    const s = loadSkirmish(matchId);
    if (!s) {
      return (
        <Screen title="Skirmish ended" tone="amber" backHref="/skirmish" backLabel="New skirmish">
          <p>This skirmish is no longer available in this tab. Start a new one from the skirmish setup.</p>
        </Screen>
      );
    }
    return <GameCanvas key={s.config.matchId} config={s.config} seatId={s.playerId} bots={s.bots} skirmishSetup={s.setup} />;
  }
  const live = snap.match;
  const playerId = snap.playerId;

  if (!live || live.matchId !== matchId || !playerId) {
    const stored = loadMatchSession(matchId);
    return (
      <Screen title="Connection lost" tone="rose" backHref="/" backLabel="Back to HQ">
        <p>
          There is no live connection to match <b className="font-mono text-slate-100">{matchId || '—'}</b>. A dropped link
          reconnects on its own while the match page stays open, but after a page reload (or once the grace period has
          passed) the seat cannot be restored.
        </p>
        {stored && (
          <div className="mt-4 rounded-sm border border-slate-700 bg-slate-900/70 p-3 text-left font-mono text-xs text-slate-400">
            <div>Seed {stored.matchSeed}</div>
            <ul className="mt-1 space-y-0.5">
              {stored.config.players.map((p) => (
                <li key={p.id}>
                  Slot {p.slot + 1}: {p.name} — {isCountryId(p.countryId) ? getCountry(p.countryId).name : p.countryId}
                  {p.id === nationOfSeat(stored.config, stored.playerId) ? ' (you)' : ''}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Screen>
    );
  }

  if (seedHint !== null && Number(seedHint) !== live.matchSeed) {
    return (
      <Screen title="Match mismatch" tone="amber">
        <p>The link&apos;s seed does not match the running match. Return to the lobby and use the link it gives you.</p>
      </Screen>
    );
  }

  // Online, the connection is a seat (it sends commands as that seat); the game runs from its
  // nation's point of view. The controller derives the nation from the seat itself.
  const nationId = nationOfSeat(live, playerId);
  if (!live.players.some((p) => p.id === nationId)) {
    return (
      <Screen title="Not in this match" tone="amber">
        <p>This connection is not one of the players in match {live.matchId}.</p>
      </Screen>
    );
  }

  return <GameCanvas key={`${live.matchId}:${live.matchSeed}:${playerId}`} config={live} seatId={playerId} />;
}

function LoadingBriefing() {
  return (
    <div role="status" className="flex h-full items-center justify-center font-mono text-sm uppercase tracking-[0.3em] text-teal-300/70">
      Moving to briefing…
    </div>
  );
}

function Screen({
  title,
  tone,
  children,
  backHref = '/',
  backLabel = 'Back to HQ',
}: {
  title: string;
  tone: 'rose' | 'amber';
  children: ReactNode;
  backHref?: string;
  backLabel?: string;
}) {
  return (
    <div className="flex h-full items-center justify-center p-6">
      <div
        className={`w-[min(32rem,100%)] rounded-sm border bg-[#0d131a]/95 p-8 text-center text-sm text-slate-300 shadow-2xl ${
          tone === 'rose' ? 'border-rose-500/50' : 'border-amber-400/50'
        }`}
      >
        <h1
          className={`font-mono text-2xl font-bold uppercase tracking-[0.3em] ${tone === 'rose' ? 'text-rose-300' : 'text-amber-300'}`}
        >
          {title}
        </h1>
        <div className="mt-4">{children}</div>
        <Link
          href={backHref}
          className="mt-6 inline-block rounded-sm border border-slate-500 bg-slate-800 px-4 py-2 font-mono text-xs uppercase tracking-widest text-slate-100 hover:bg-slate-700"
        >
          {backLabel}
        </Link>
      </div>
    </div>
  );
}
