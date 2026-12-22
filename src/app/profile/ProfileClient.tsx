'use client';

import Link from 'next/link';
import { use, useState, useSyncExternalStore } from 'react';
import { browser } from 'react-dom';
import { useRouter } from 'next/navigation';
import { getCountry } from '@/config/countries';
import { PLAYABLE_NATION_ORDER } from '@/config/countryFacts';
import { getMapCatalogEntry } from '@/config/maps/catalog';
import { saveProfile } from '@/lib/profile';
import { SKIRMISH_FORFEIT_AFTER_S, countsForStats, deriveStats, historyResultLabel } from '@/lib/history';
import { isPinned, pin, remove, restore, unpin } from '@/lib/contacts';
import { relayStore } from '@/lib/relayClient';
import { createPrivateBriefing } from '@/lib/quickPlay';
import { copyInvite, requestInviteSheet } from '@/lib/invite';
import NationEmblem from '@/app/components/NationEmblem';
import Insignia from '@/app/identity/Insignia';
import InsigniaEditor from '@/app/identity/InsigniaEditor';
import CallSignInput from '@/app/identity/CallSignInput';
import { DriverRank, MedalCase } from './DrivingRecord';
import { useContacts, useHistory, useProfile } from '@/app/identity/useProfile';
import Sheet from '@/app/lobby/ui/Sheet';
import ConfirmDialog from '@/app/lobby/ui/ConfirmDialog';
import { showToast } from '@/app/toasts/toastStore';
import Segmented from '@/app/lobby/ui/Segmented';

const RESULT_TONE: Record<ReturnType<typeof historyResultLabel>['tone'], string> = {
  win: 'text-[var(--accent)]',
  loss: 'text-[var(--cta)]',
  draw: 'text-[var(--text-muted)]',
  dim: 'text-[var(--text-dim)]',
};

function duration(s: number) {
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
function seen(at: number) {
  const d = Math.floor((Date.now() - at) / 86_400_000);
  return d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`;
}

function Panel({ title, id, children, className = '' }: { title: string; id: string; children: React.ReactNode; className?: string }) {
  return (
    <section aria-labelledby={id} className={`bf-ticks flex flex-col gap-3 rounded-sm border border-[var(--line)] bg-[var(--panel)] p-4 ${className}`}>
      <h2 id={id} className="font-mono text-[12px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col-reverse gap-0.5 border border-[var(--line)] px-3 py-2">
      <dt className="font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--text-muted)]">{label}</dt>
      <dd className="font-mono text-xl font-semibold tabular-nums text-[var(--text-strong)]">{value}</dd>
    </div>
  );
}

/** /profile (docs/player-flows.md 6.4): dog tag, service record, history and contacts. Device-local. */
export default function ProfileClient() {
  use(browser('The profile is stored on this device.'));
  const router = useRouter();
  const profile = useProfile();
  const history = useHistory();
  const contacts = useContacts();
  const relay = useSyncExternalStore(relayStore.subscribe, relayStore.getSnapshot, relayStore.getServerSnapshot);
  const stats = deriveStats(history);
  /** Skirmishes left early stay in Recent operations but are not counted as matches (countsForStats). */
  const uncounted = history.filter((e) => !countsForStats(e)).length;
  const fav = profile.favouriteNation ?? stats.favouriteNation;
  const [editor, setEditor] = useState(false);
  const [tab, setTab] = useState<'recent' | 'pinned'>(contacts.pinned.length ? 'pinned' : 'recent');
  const [confirmInvite, setConfirmInvite] = useState<string | null>(null);

  const invite = async (name: string) => {
    const lobby = relay.lobby?.phase === 'waiting' ? relay.lobby : null;
    if (lobby) return void copyInvite(lobby.matchId, name);
    setConfirmInvite(name);
  };

  /** Remove at once, with an Undo (a mis-tap next to Copy invite lost a pinned squadmate for good). */
  const removeContact = (name: string) => {
    const removed = remove(name);
    if (!removed) return;
    showToast({ key: 'contact-removed', title: `Removed ${name}`, tone: 'info', actions: [{ label: 'Undo', onClick: () => restore(removed) }] });
  };

  const rows = tab === 'pinned' ? contacts.pinned.map((p) => ({ name: p.name, nation: null as string | null, at: p.pinnedAt })) : contacts.recent.map((r) => ({ name: r.name, nation: r.lastNation, at: r.lastSeen }));

  return (
    <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-4 px-4 py-6 md:px-8 md:py-10">
      <h1 className="text-3xl font-bold tracking-tight text-[var(--text-strong)]">Profile</h1>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,360px)_minmax(0,1fr)]">
        <Panel title="Dog tag" id="dogtag">
          <div className="flex items-center gap-4">
            <span className="flex h-[136px] w-[136px] shrink-0 items-center justify-center border border-[var(--line)] bg-[var(--panel-solid)]">
              <Insignia callSign={profile.callSign} emblem={profile.emblem} size={128} />
            </span>
            <div className="flex min-w-0 flex-col gap-2">
              <p className="truncate font-mono text-lg font-semibold uppercase tracking-[0.1em] text-[var(--text-strong)]">{profile.callSign}</p>
              <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--text-muted)]">
                Commissioned {profile.createdAt ? new Date(profile.createdAt).toLocaleDateString() : 'today'}
              </p>
              <button
                type="button"
                onClick={() => setEditor(true)}
                className="min-h-[44px] self-start rounded-sm border border-[var(--accent)] px-3 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--accent)] hover:bg-[rgba(45,212,191,0.08)]"
              >
                Edit insignia
              </button>
            </div>
          </div>
          <CallSignInput value={profile.callSign} onCommit={(callSign) => saveProfile({ callSign })} />
        </Panel>

        <Panel title="Service record" id="record">
          {stats.matches === 0 ? (
            <p className="text-sm text-[var(--text-muted)]">
              No service record yet.{' '}
              <Link href="/play" className="text-[var(--accent)] hover:underline">
                PLAY
              </Link>{' '}
              to start one.
            </p>
          ) : (
            <dl className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              <Stat label="Matches" value={String(stats.matches)} />
              <Stat label="Wins" value={String(stats.wins)} />
              <Stat label="Win rate" value={`${Math.round(stats.winRate * 100)}%`} />
              <Stat label="Streak" value={String(stats.currentStreak)} />
              <Stat label="Best" value={String(stats.bestStreak)} />
            </dl>
          )}
          {stats.matches > 0 && uncounted > 0 && (
            <p className="text-xs text-[var(--text-muted)]">
              {uncounted} skirmish{uncounted === 1 ? '' : 'es'} left in the first {SKIRMISH_FORFEIT_AFTER_S / 60} minutes not counted (LEFT EARLY). Leaving later counts as a loss (FORFEIT).
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3 border-t border-[var(--line)] pt-3">
            <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--text-muted)]">Favourite nation</span>
            {fav ? (
              <span className="flex items-center gap-2 text-sm font-semibold text-[var(--text-strong)]">
                <NationEmblem nation={fav} size={22} />
                {getCountry(fav).name}
                {profile.favouriteNation && <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--text-dim)]">(pinned)</span>}
              </span>
            ) : (
              <span className="text-sm text-[var(--text-muted)]">Not yet: play a few matches.</span>
            )}
            <label className="ml-auto flex items-center gap-2 text-xs text-[var(--text-muted)]">
              Pin favourite
              <select
                value={profile.favouriteNation ?? ''}
                onChange={(e) => saveProfile({ favouriteNation: e.target.value || null })}
                className="min-h-[40px] rounded-sm border border-[var(--line-strong)] bg-[var(--panel-solid)] px-2 text-sm text-[var(--text-strong)]"
              >
                {/* Playtest 7: 'From history' next to 'No service record yet' read as a contradiction. */}
                <option value="">Auto (most played)</option>
                {PLAYABLE_NATION_ORDER.map((c) => (
                  <option key={c} value={c}>
                    {getCountry(c).name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,360px)_minmax(0,1fr)]">
        <Panel title="Driver rank" id="driver">
          <DriverRank />
        </Panel>
        <Panel title="Medals" id="medals">
          <MedalCase />
        </Panel>
      </div>

      <Panel title="Recent operations" id="history">
        {history.length === 0 ? (
          <p className="text-sm text-[var(--text-muted)]">Your last 20 matches show up here.</p>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="max-md:sr-only">
              <tr className="font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--text-dim)]">
                <th className="py-1.5 font-normal">Result</th>
                <th className="py-1.5 font-normal">Nation</th>
                <th className="py-1.5 font-normal">Map</th>
                <th className="py-1.5 font-normal">Mode</th>
                <th className="py-1.5 font-normal">Time</th>
                <th className="py-1.5 font-normal">Opponents</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)]">
              {history.slice(0, 20).map((e) => (
                // Phone: result · nation · time / mode · Map: name / opponents, in fixed columns so rows line up.
                <tr key={e.id} className="max-md:grid max-md:grid-cols-[6.5rem_minmax(0,1fr)_auto] max-md:gap-x-3 max-md:py-2">
                  <td
                    className={`py-2 font-mono text-[11px] font-semibold tracking-[0.14em] ${RESULT_TONE[historyResultLabel(e).tone]}`}
                    title={e.result === 'abandoned' ? (countsForStats(e) ? 'Left the battle: counted as a loss' : 'Left in the first minutes: not counted') : undefined}
                  >
                    {historyResultLabel(e).label}
                  </td>
                  <td className="py-2 text-[var(--text-strong)]">
                    <span className="flex items-center gap-1.5">
                      <NationEmblem nation={e.countryId} size={16} />
                      {getCountry(e.countryId).name}
                    </span>
                  </td>
                  <td className="py-2 text-[var(--text-muted)] max-md:col-span-2 max-md:col-start-2 max-md:row-start-2">
                    <span className="md:hidden">Map: </span>
                    {getMapCatalogEntry(e.mapId).name}
                  </td>
                  <td className="py-2 font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--text-muted)] max-md:col-start-1 max-md:row-start-2">{e.mode === 'online' ? 'Online' : 'Skirmish'}</td>
                  <td className="py-2 font-mono tabular-nums text-[var(--text-muted)] max-md:col-start-3 max-md:row-start-1 max-md:text-right">{duration(e.durationS)}</td>
                  <td className="truncate py-2 text-[var(--text-muted)] max-md:col-span-3 max-md:row-start-3">
                    {e.opponents.map((o) => (o.ai ? `AI (${getCountry(o.countryId).name})` : o.name)).join(', ') || '–'}
                    {e.allies?.length ? (
                      <span className="text-[var(--text-dim)]">
                        {' · with '}
                        {e.allies.map((o) => (o.ai ? `AI (${getCountry(o.countryId).name})` : o.name)).join(', ')}
                      </span>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>

      <Panel title="Contacts" id="contacts">
        <Segmented<'recent' | 'pinned'>
          label="Contacts list"
          size="sm"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'recent', label: `Recent (${contacts.recent.length})` },
            { value: 'pinned', label: `Pinned (${contacts.pinned.length})` },
          ]}
        />
        {rows.length === 0 ? (
          <p className="text-sm text-[var(--text-muted)]">
            {tab === 'pinned' ? 'Pin squadmates from the results screen or the Recent list.' : 'Commanders you play with online show up here.'}
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-[var(--line)] border border-[var(--line)]">
            {rows.map((r) => {
              const pinned = isPinned(r.name);
              return (
                <li key={r.name} className="flex flex-wrap items-center gap-3 px-3 py-2">
                  <Insignia callSign={r.name} size={32} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-mono text-[13px] font-semibold uppercase tracking-[0.08em] text-[var(--text-strong)]">{r.name}</p>
                    <p className="text-xs text-[var(--text-muted)]">
                      {r.nation ? `${getCountry(r.nation).name} · ` : ''}
                      {tab === 'pinned' ? `pinned ${seen(r.at)}` : `seen ${seen(r.at)}`}
                    </p>
                  </div>
                  <div className="flex gap-1">
                    {/* Each button names its contact for screen readers (a list of bare "Remove"s says nothing). */}
                    <button type="button" onClick={() => (pinned ? unpin(r.name) : pin(r.name))} className="min-h-[40px] px-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--text-muted)] hover:text-[var(--text-strong)]">
                      {pinned ? 'Unpin' : 'Pin'}
                      <span className="sr-only"> {r.name}</span>
                    </button>
                    <button type="button" onClick={() => void invite(r.name)} className="min-h-[40px] px-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--accent)] hover:underline">
                      Copy invite
                      <span className="sr-only"> for {r.name}</span>
                    </button>
                    <button type="button" onClick={() => removeContact(r.name)} className="min-h-[40px] px-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--text-dim)] hover:text-[var(--err)]">
                      Remove
                      <span className="sr-only"> {r.name}</span>
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <p className="text-xs text-[var(--text-dim)]">
          Stored on this device only.{' '}
          <Link href="/settings#local-data" className="text-[var(--accent)] hover:underline">
            Settings → Local data
          </Link>
        </p>
      </Panel>

      <Sheet open={editor} onClose={() => setEditor(false)} title="Insignia" titleId="insignia-title">
        <InsigniaEditor />
      </Sheet>
      <ConfirmDialog
        open={confirmInvite !== null}
        title="Create a private briefing and copy the link?"
        body="You are not in a briefing yet. This opens one only people with the link can join."
        confirmLabel="Create and copy"
        cancelLabel="Not now"
        onCancel={() => setConfirmInvite(null)}
        onConfirm={async () => {
          const name = confirmInvite!;
          setConfirmInvite(null);
          const code = await createPrivateBriefing(undefined, (url) => router.push(url));
          if (!code) return;
          await copyInvite(code, name, { quietFail: true });
          requestInviteSheet(code, 'versus'); // the link just copied
          router.push('/lobby');
        }}
      />
    </div>
  );
}
