'use client';

import Link from 'next/link';
import { use, useState, useSyncExternalStore } from 'react';
import { browser } from 'react-dom';
import { resetProfile, saveProfile, PROFILE_KEY } from '@/lib/profile';
import { clearHistory, finishedCount, HISTORY_KEY, NEWCOMER_MATCHES } from '@/lib/history';
import { simpleControls, simpleControlsOn } from '@/lib/simpleControls';
import { fieldOrders, fieldOrdersOn } from '@/lib/fieldOrders';
import { clearContacts, CONTACTS_KEY } from '@/lib/contacts';
import { CAREER_KEY, career } from '@/lib/career';
import { CAMPAIGN_KEY, campaignProgress } from '@/lib/campaign';
import AudioMixer from '@/app/audio/AudioMixer';
import CallSignInput from '@/app/identity/CallSignInput';
import Insignia from '@/app/identity/Insignia';
import { useHistory, useProfile } from '@/app/identity/useProfile';
import ConfirmDialog from '@/app/lobby/ui/ConfirmDialog';
import Segmented from '@/app/lobby/ui/Segmented';
import Switch from '@/app/lobby/ui/Switch';
import { showToast } from '@/app/toasts/toastStore';
import { Column, KEYS, TOUCH, mouseRows } from '@/app/play/[matchId]/ControlsCard';
import { useArmyKey } from '@/app/play/[matchId]/useArmyKey';
import { useIsMac } from '@/app/play/[matchId]/useMedia';

/** Newcomer: fewer than NEWCOMER_MATCHES *finished* operations (abandoned tries do not count), as in-match. */
function useNewcomer(): boolean {
  return finishedCount(useHistory()) < NEWCOMER_MATCHES;
}

/** Desktop "Simple controls" (left-click the ground or an enemy to give orders); newcomers start with it on. */
function useSimpleControlsOn(): boolean {
  const choice = useSyncExternalStore(simpleControls.subscribe, simpleControls.get, () => simpleControls.initial);
  return simpleControlsOn(choice, useNewcomer());
}

/** In-match Field orders (the opening build checklist); newcomers start with it on. */
function FieldOrdersSwitch() {
  const choice = useSyncExternalStore(fieldOrders.subscribe, fieldOrders.get, () => fieldOrders.initial);
  const on = fieldOrdersOn(choice, useNewcomer());
  return (
    <Switch
      id="pref-field-orders"
      checked={on}
      onChange={(v) => fieldOrders.set(v)}
      label="Show field orders (the opening build checklist in battle)"
    />
  );
}

/**
 * A mouse-only setting: shown only where a mouse or trackpad exists (CSS any-pointer, so no hydration
 * flip). Touch-only devices get a one-line note instead, since a tap already gives orders there.
 */
function SimpleControlsSwitch() {
  const on = useSimpleControlsOn();
  return (
    <>
      <div className="hidden any-pointer-fine:block">
        <Switch
          id="pref-simple-controls"
          checked={on}
          onChange={(v) => simpleControls.set(v)}
          label="Simple controls: left-click the ground or an enemy to give orders"
        />
      </div>
      <p className="text-[13px] text-[var(--text-muted)] any-pointer-fine:hidden">
        On touch, tap the ground or an enemy to give orders.
      </p>
    </>
  );
}

function Panel({ title, id, children }: { title: string; id: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="bf-ticks flex scroll-mt-20 flex-col gap-3 rounded-sm border border-[var(--line)] bg-[var(--panel)] p-4">
      <h2 id={`${id}-title`} className="text-[16px] font-semibold text-[var(--text-strong)]">
        {title}
      </h2>
      {children}
    </section>
  );
}

type Danger = 'history' | 'contacts' | 'all' | null;
const DANGER_COPY: Record<Exclude<Danger, null>, { title: string; body: string; label: string }> = {
  history: { title: 'Clear your match history?', body: 'Your service record, driver rank and medals start again from zero.', label: 'Clear history' },
  contacts: { title: 'Clear your contacts?', body: 'Recent and pinned call signs are forgotten.', label: 'Clear contacts' },
  all: { title: 'Reset everything?', body: 'History, contacts, the campaign and your profile are removed. You get a new call sign.', label: 'Reset everything' },
};

function exportLocalData() {
  const data: Record<string, unknown> = {};
  for (const key of [PROFILE_KEY, HISTORY_KEY, CAREER_KEY, CONTACTS_KEY, CAMPAIGN_KEY]) {
    try {
      data[key] = JSON.parse(localStorage.getItem(key) ?? 'null');
    } catch {
      data[key] = null;
    }
  }
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'frontline-command-local-data.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** /settings (docs/player-flows.md 6.5): identity, audio, gameplay and local data. */
export default function SettingsClient() {
  use(browser('Settings are stored on this device.'));
  const profile = useProfile();
  // The Controls reference follows the Simple controls switch (playtest 4: it always showed classic rows).
  const simpleOn = useSimpleControlsOn();
  const [danger, setDanger] = useState<Danger>(null);
  // The select-army key by what the keyboard prints (AZERTY: A), as the in-match controls card shows it.
  const armyKey = useArmyKey();
  const mac = useIsMac();
  const dangerBtn =
    'min-h-[44px] rounded-sm border border-[var(--line-strong)] px-3 text-[14px] font-semibold text-[var(--text-muted)] hover:border-[var(--err)] hover:text-[var(--err)]';
  return (
    <div className="mx-auto flex w-full max-w-[760px] flex-col gap-4 px-4 py-6 md:px-8 md:py-10">
      <h1 className="text-3xl font-bold tracking-tight text-[var(--text-strong)]">Settings</h1>

      <Panel title="Identity" id="identity">
        <div className="flex items-center gap-3">
          <Insignia callSign={profile.callSign} emblem={profile.emblem} size={48} />
          <div className="min-w-0 flex-1">
            <CallSignInput value={profile.callSign} onCommit={(callSign) => saveProfile({ callSign })} />
          </div>
        </div>
        <Link href="/profile" className="inline-flex min-h-10 items-center self-start text-[14px] text-[var(--accent)] hover:underline">
          Edit insignia →
        </Link>
      </Panel>

      <Panel title="Audio" id="audio">
        <div className="border border-[var(--line)] bg-[var(--panel-solid)]">
          <AudioMixer idPrefix="settings-audio" label="Volume" />
        </div>
      </Panel>

      <Panel title="Gameplay" id="gameplay">
        <Switch
          id="pref-autoready"
          checked={profile.prefs.autoReadyQuickPlay}
          onChange={(v) => saveProfile({ prefs: { autoReadyQuickPlay: v } })}
          label="Auto-ready in quick play"
        />
        <Switch
          id="pref-autodeploy"
          checked={profile.prefs.autoDeployAlone}
          onChange={(v) => saveProfile({ prefs: { autoDeployAlone: v } })}
          label="Auto-deploy vs AI when alone (55 s)"
        />
        <SimpleControlsSwitch />
        <FieldOrdersSwitch />
        {/* Keyboard-only: touch-only devices skip it (playtest 12), as Simple controls above. */}
        <div className="hidden any-pointer-fine:block">
          <Switch
            id="pref-letter-shortcuts"
            checked={profile.prefs.letterShortcuts}
            onChange={(v) => saveProfile({ prefs: { letterShortcuts: v } })}
            label="Single-key shortcuts outside battle (P to play, M for sound)"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-semibold text-[var(--text-strong)]">Reduced motion</span>
          <Segmented<'system' | 'on' | 'off'>
            label="Reduced motion"
            size="sm"
            value={profile.prefs.reducedMotion}
            onChange={(reducedMotion) => saveProfile({ prefs: { reducedMotion } })}
            options={[
              { value: 'system', label: 'System' },
              { value: 'on', label: 'On' },
              { value: 'off', label: 'Off' },
            ]}
          />
        </div>
      </Panel>

      <Panel title="Controls" id="controls">
        <p className="hidden text-[13px] text-[var(--text-muted)] any-pointer-fine:block">In battle, press ? or F1 (or open Menu, then All controls) to see the list.</p>
        <p className="text-[13px] text-[var(--text-muted)] any-pointer-fine:hidden">In battle, open Menu, then All controls, to see the list.</p>
        <details className="group">
          <summary className="flex min-h-11 cursor-pointer list-none items-center text-[14px] font-semibold text-[var(--accent)] hover:underline [&::-webkit-details-marker]:hidden">
            <span className="group-open:hidden">Show all controls +</span>
            <span className="hidden group-open:inline">Hide controls −</span>
          </summary>
          {/* Two columns at most: three squeezed every description onto one word per line (playtest 3). The
              mouse column spans the full width: its long key labels left its descriptions 2-3 lines each.
              Touch-only devices list only their gestures (playtest 12: the mouse and key tables made the
              phone page very long). */}
          <div className="grid gap-x-6 gap-y-5 md:grid-cols-2">
            <div className="hidden md:col-span-2 any-pointer-fine:block">
              <Column title={simpleOn ? 'Mouse (Simple controls)' : 'Mouse'} rows={mouseRows(simpleOn, mac)} />
            </div>
            <div className="hidden any-pointer-fine:block">
              <Column title="Keys" rows={KEYS.map(([k, v]) => [k === 'Q' ? armyKey : k, v] as const)} />
            </div>
            {/* Touch devices list their own gestures first, not after about 40 mouse and key rows (playtest 9). */}
            <div className="pointer-coarse:order-first">
              <Column title="Touch" rows={TOUCH} />
            </div>
          </div>
        </details>
      </Panel>

      <Panel title="Local data" id="local-data">
        <p className="text-sm text-[var(--text-muted)]">
          Your profile, match history and contacts live in this browser only. Nothing is uploaded; only your call sign is shown to
          players in a briefing.
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={exportLocalData}
            className="min-h-[44px] rounded-sm border border-[var(--accent)] px-3 text-[14px] font-semibold text-[var(--accent)] hover:bg-[rgba(45,212,191,0.08)]"
          >
            Export JSON
          </button>
          <button type="button" className={dangerBtn} onClick={() => setDanger('history')}>
            Clear history
          </button>
          <button type="button" className={dangerBtn} onClick={() => setDanger('contacts')}>
            Clear contacts
          </button>
          <button type="button" className={dangerBtn} onClick={() => setDanger('all')}>
            Reset everything
          </button>
        </div>
      </Panel>

      <ConfirmDialog
        open={danger !== null}
        title={danger ? DANGER_COPY[danger].title : ''}
        body={danger ? DANGER_COPY[danger].body : ''}
        confirmLabel={danger ? DANGER_COPY[danger].label : 'Confirm'}
        cancelLabel="Keep"
        danger
        onCancel={() => setDanger(null)}
        onConfirm={() => {
          if (danger === 'history' || danger === 'all') clearHistory();
          if (danger === 'history' || danger === 'all') career.reset();
          if (danger === 'contacts' || danger === 'all') clearContacts();
          if (danger === 'all') campaignProgress.reset();
          if (danger === 'all') resetProfile();
          setDanger(null);
          showToast({ title: 'Local data cleared', tone: 'ok' });
        }}
      />
    </div>
  );
}
