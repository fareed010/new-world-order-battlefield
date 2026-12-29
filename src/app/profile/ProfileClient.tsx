'use client';

import { use, useRef, useState, useSyncExternalStore, type MouseEvent, type ReactNode } from 'react';
import { browser, flushSync } from 'react-dom';
import { useRouter } from 'next/navigation';
import { getCountry } from '@/config/countries';
import { PLAYABLE_NATION_ORDER } from '@/config/countryFacts';
import { getMapCatalogEntry } from '@/config/maps/catalog';
import { saveProfile } from '@/lib/profile';
import { isPinned, pin, remove, restore, unpin } from '@/lib/contacts';
import { relayStore } from '@/lib/relayClient';
import { createPrivateBriefing } from '@/lib/quickPlay';
import { copyInvite, requestInviteSheet } from '@/lib/invite';
import NationEmblem from '@/app/components/NationEmblem';
import Insignia from '@/app/identity/Insignia';
import InsigniaEditor from '@/app/identity/InsigniaEditor';
import { useCampaignProgress } from '@/app/home/useCampaign';
import { useContacts, useHistory, useProfile } from '@/app/identity/useProfile';
import ConfirmDialog from '@/app/lobby/ui/ConfirmDialog';
import { showToast } from '@/app/toasts/toastStore';
import { Choice } from '@/app/menu/controls';
import { usePart } from '@/app/menu/parts';
import { CAMPAIGN } from '@/config/campaign';
import { starCount, wonCount } from '@/lib/campaign';
import { countsForStats, deriveStats, historyResultLabel } from '@/lib/history';
import type { CountryId } from '@/shared/types';
import { DriverRank, Mastery, MedalCase } from './DrivingRecord';
import { PROFILE_PARTS, type ProfilePart } from './parts';

const RESULT_TONE: Record<ReturnType<typeof historyResultLabel>['tone'], string> = {
  win: 'text-[var(--ok)]',
  loss: 'text-[var(--err)]',
  draw: 'text-[var(--text)]',
  dim: 'text-[var(--text-muted)]',
};

function duration(s: number) {
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
function seen(at: number) {
  const d = Math.floor((Date.now() - at) / 86_400_000);
  return d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`;
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

/** Who this is: insignia, call sign and rank, what was won, and the medals. */
function ServiceFile() {
  const profile = useProfile();
  const stats = deriveStats(useHistory());
  const mostPlayed = stats.favouriteNation;
  const campaign = useCampaignProgress();
  return (
    <>
      <div className="flex items-center gap-6 max-sm:gap-4">
        <span className="menu-badge">
          <Insignia callSign={profile.callSign} emblem={profile.emblem} size={128} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="menu-label truncate">{profile.callSign}</p>
          <DriverRank />
        </div>
      </div>
      {stats.matches > 0 && (
        <dl className="menu-stats">
          <Stat label="Battles" value={String(stats.matches)} />
          <Stat label="Wins" value={String(stats.wins)} />
          <Stat label="Win rate" value={`${Math.round(stats.winRate * 100)}%`} />
          <Stat label="Win run" value={String(stats.currentStreak)} />
          <Stat label="Best run" value={String(stats.bestStreak)} />
        </dl>
      )}
      {wonCount(campaign) > 0 && (
        <section aria-labelledby="campaign-title" className="flex flex-col gap-2">
          <h2 id="campaign-title" className="menu-label">
            Campaign
          </h2>
          <dl className="menu-stats">
            <Stat label="Operations won" value={`${wonCount(campaign)} of ${CAMPAIGN.length}`} />
            <Stat label="Stars" value={`${starCount(campaign)} of ${CAMPAIGN.length}`} />
          </dl>
        </section>
      )}
      <MedalCase />
      <Mastery />
      <Choice<CountryId | null>
        label="Favourite nation"
        note={!profile.favouriteNation && mostPlayed ? getCountry(mostPlayed).name : undefined}
        value={profile.favouriteNation}
        onChange={(favouriteNation) => saveProfile({ favouriteNation })}
        options={[{ value: null, label: 'Most played' }, ...PLAYABLE_NATION_ORDER.map((value) => ({ value, label: getCountry(value).name }))]}
      />
    </>
  );
}

function Battles() {
  const history = useHistory();
  if (history.length === 0) return <p className="menu-empty">Your last 20 battles stand here.</p>;
  return (
    <ul className="menu-options">
      {history.slice(0, 20).map((e) => {
        const { label, tone } = historyResultLabel(e);
        const sides = (list: typeof e.opponents) => list.map((o) => (o.ai ? `AI ${getCountry(o.countryId).name}` : o.name)).join(', ');
        return (
          <li key={e.id} className="menu-entry">
            <NationEmblem nation={e.countryId} size={24} />
            <div className="min-w-0 flex-1">
              <p className="menu-entry-name truncate">
                <span className={RESULT_TONE[tone]}>{label}</span> · {getMapCatalogEntry(e.mapId).name}
              </p>
              <p className="truncate text-[13px] text-[var(--text-muted)]">
                {getCountry(e.countryId).name} vs {sides(e.opponents) || 'nobody'}
                {e.allies?.length ? `, with ${sides(e.allies)}` : ''}
                {e.result === 'abandoned' && !countsForStats(e) ? ' · not counted' : ''}
              </p>
            </div>
            <span className="shrink-0 text-right text-[13px] text-[var(--text-muted)]">
              <span className="tabular-nums">{duration(e.durationS)}</span>
              <br />
              {e.mode === 'online' ? 'Online' : 'AI'}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function Contacts() {
  const router = useRouter();
  const contacts = useContacts();
  const relay = useSyncExternalStore(relayStore.subscribe, relayStore.getSnapshot, relayStore.getServerSnapshot);
  const [confirmInvite, setConfirmInvite] = useState<string | null>(null);

  const invite = async (name: string) => {
    const lobby = relay.lobby?.phase === 'waiting' ? relay.lobby : null;
    if (lobby) return void copyInvite(lobby.matchId, name);
    setConfirmInvite(name);
  };

  const list = useRef<HTMLUListElement>(null);
  const focusRemove = (row: Element | null | undefined) => row?.querySelector<HTMLElement>('button:last-of-type')?.focus();
  /**
   * Remove at once, with an Undo (a mis-tap next to Copy invite lost a pinned squadmate for good). The focus goes on to
   * the next contact, to Undo when nobody is left, and with Undo back to who returns.
   */
  const removeContact = (name: string, row: Element | null) => {
    const next = row?.nextElementSibling ?? row?.previousElementSibling;
    const removed = remove(name);
    if (!removed) return;
    focusRemove(next);
    const undo = () => {
      flushSync(() => restore(removed));
      focusRemove([...(list.current?.children ?? [])].find((r) => (r as HTMLElement).dataset.name === name));
    };
    flushSync(() => showToast({ key: 'contact-removed', title: `Removed ${name}`, tone: 'info', actions: [{ label: 'Undo', onClick: undo }] }));
    if (!next) document.querySelector<HTMLElement>('[data-toasts] button')?.focus();
  };

  const people = [
    ...contacts.pinned.map((p) => ({ name: p.name, says: `pinned ${seen(p.pinnedAt)}` })),
    ...contacts.recent.filter((r) => !isPinned(r.name)).map((r) => ({ name: r.name, says: `${r.lastNation ? `${getCountry(r.lastNation).name} · ` : ''}seen ${seen(r.lastSeen)}` })),
  ];
  return (
    <>
      {people.length === 0 && <p className="menu-empty">Commanders you meet online stand here. Pin the good ones.</p>}
      <ul ref={list} className="menu-options">
        {people.map((r) => {
          const pinned = isPinned(r.name);
          return (
            <li key={r.name} data-name={r.name} className="menu-entry flex-wrap">
              <Insignia callSign={r.name} size={48} />
              <div className="min-w-[8rem] flex-1">
                <p className="menu-entry-name truncate">{r.name}</p>
                <p className="text-[13px] text-[var(--text-muted)]">{r.says}</p>
              </div>
              {/* Each button names its contact for screen readers (a list of bare "Remove"s says nothing). */}
              <div className="flex gap-1">
                <ContactAct name={r.name} onClick={() => void invite(r.name)}>
                  Invite
                </ContactAct>
                <ContactAct plain name={r.name} onClick={() => (pinned ? unpin(r.name) : pin(r.name))}>
                  {pinned ? 'Unpin' : 'Pin'}
                </ContactAct>
                <ContactAct plain name={r.name} onClick={(e) => removeContact(r.name, e.currentTarget.closest('li'))}>
                  Remove
                </ContactAct>
              </div>
            </li>
          );
        })}
      </ul>
      <ConfirmDialog
        open={confirmInvite !== null}
        title="Create a private room and copy the link?"
        body="You are not in a room yet. This opens one only people with the link can join."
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
    </>
  );
}

function ContactAct({ name, plain = false, onClick, children }: { name: string; plain?: boolean; onClick: (e: MouseEvent<HTMLButtonElement>) => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className={`menu-act menu-act-small ${plain ? 'menu-act-plain' : ''}`}>
      {children}
      <span className="sr-only"> {name}</span>
    </button>
  );
}

const PART: Record<ProfilePart, () => ReactNode> = { service: ServiceFile, insignia: InsigniaEditor, record: Battles, contacts: Contacts };

/** /profile (docs/player-flows.md 6.4): service file, insignia, battles and contacts, all kept on this device. */
export default function ProfileClient() {
  use(browser('The profile is stored on this device.'));
  const Open = PART[usePart(PROFILE_PARTS)];
  return <Open />;
}
