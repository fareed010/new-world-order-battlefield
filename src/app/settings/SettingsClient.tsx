'use client';

import Link from 'next/link';
import { use, useRef, useState, useSyncExternalStore } from 'react';
import { browser } from 'react-dom';
import { FIND_PLAYERS } from '@/config/playNames';
import { resetProfile, saveProfile } from '@/lib/profile';
import { clearHistory, finishedCount, NEWCOMER_MATCHES } from '@/lib/history';
import { SIMPLE_CONTROLS, simpleControls, simpleControlsOn } from '@/lib/simpleControls';
import { relationColours, relationColoursOn } from '@/lib/relationColours';
import { leftHanded } from '@/lib/leftHanded';
import { LOOK_SPEEDS, invertLook, lookSpeed, type LookSpeed } from '@/lib/lookSettings';
import { GA_ID, usageStats } from '@/lib/usageStats';
import { fieldOrders, fieldOrdersOn } from '@/lib/fieldOrders';
import { clearContacts } from '@/lib/contacts';
import { career } from '@/lib/career';
import { RECORD_MAX_BYTES, readRecord, recordSummary, recordText, replaceRecord, type PlayerRecord } from '@/lib/recordFile';
import { getAudio } from '@/app/audio/engine';
import { BUS_IDS, DEFAULT_SETTINGS, resetAudioSettings, setPlayInBackground, updateBus } from '@/app/audio/settings';
import { BUS_LABELS } from '@/app/audio/AudioMixer';
import { useAudioSettings, usePlayInBackground } from '@/app/audio/useAudioSettings';
import { resetCampaign } from '@/app/home/useCampaign';
import CallSignInput from '@/app/identity/CallSignInput';
import Insignia from '@/app/identity/Insignia';
import { useHistory, useProfile } from '@/app/identity/useProfile';
import ConfirmDialog from '@/app/lobby/ui/ConfirmDialog';
import { Choice, Level, Order, Toggle } from '@/app/menu/controls';
import { usePart } from '@/app/menu/parts';
import { fullScreen } from '@/app/shell/fullScreen';
import { showToast } from '@/app/toasts/toastStore';
import { GRAPHICS_CHOICES, damageNumbers, graphics, type GraphicsChoice } from '@/app/play/[matchId]/game/graphics';
import { Column, KEYS, TOUCH, flatRows, mouseRows } from '@/app/play/[matchId]/ControlsCard';
import { useArmyKey } from '@/app/play/[matchId]/useArmyKey';
import { useIsMac } from '@/app/play/[matchId]/useMedia';
import { SETTINGS_PARTS, type SettingsPart } from './parts';

/** Newcomer: fewer than NEWCOMER_MATCHES *finished* operations (abandoned tries do not count), as in-match. */
function useNewcomer(): boolean {
  return finishedCount(useHistory()) < NEWCOMER_MATCHES;
}

/** Desktop "Simple controls" (left-click the ground or an enemy to give orders); newcomers start with it on. */
function useSimpleControlsOn(): boolean {
  const choice = useSyncExternalStore(simpleControls.subscribe, simpleControls.get, () => simpleControls.initial);
  return simpleControlsOn(choice, useNewcomer());
}

function Audio() {
  const s = useAudioSettings();
  const background = usePlayInBackground();
  const silent = s.master.muted || s.master.volume === 0;
  return (
    <div className="menu-options">
      {BUS_IDS.map((id) => {
        const bus = s[id];
        const off = bus.muted || bus.volume === 0;
        return (
          <Level
            key={id}
            id={`audio-${id}`}
            label={BUS_LABELS[id].name}
            note={id === 'master' && silent ? 'All of it is silent' : BUS_LABELS[id].hint}
            value={Math.round(bus.volume * 100)}
            off={off}
            onChange={(v) => updateBus(id, { volume: v / 100, muted: false })}
            onOff={() => updateBus(id, bus.volume === 0 ? { muted: false, volume: DEFAULT_SETTINGS[id].volume } : { muted: !bus.muted })}
            onSet={() => getAudio().playSample(id)}
          />
        );
      })}
      <Toggle id="pref-background" label="Play in background" note="Sound goes on while you use another window" value={background} onChange={setPlayInBackground} />
      <Order label="Default levels" onClick={resetAudioSettings} />
    </div>
  );
}

const GRAPHICS_NAME: Record<GraphicsChoice, string> = { auto: 'Auto', high: 'High', medium: 'Medium', low: 'Low', '2d': 'Flat map' };
const GRAPHICS_NOTE: Record<GraphicsChoice, string> = {
  auto: 'Fits the picture to this device',
  high: 'Every shadow, spark and blade of grass',
  medium: 'Shadows and full effects',
  low: 'Fewer effects, for a steady picture',
  '2d': 'The battlefield as a map, without 3D',
};

function Graphics() {
  const choice = useSyncExternalStore(graphics.subscribe, graphics.get, () => graphics.initial);
  const { reducedMotion } = useProfile().prefs;
  const whole = useSyncExternalStore(fullScreen.subscribe, fullScreen.get, fullScreen.initial);
  const colours = relationColoursOn(useSyncExternalStore(relationColours.subscribe, relationColours.get, () => relationColours.initial), useNewcomer());
  return (
    <div className="menu-options">
      {whole !== null && <Toggle id="pref-full-screen" label="Full screen" note="Also in the battle's menu" value={whole} onChange={(v) => void fullScreen.set(v)} />}
      <Choice<GraphicsChoice>
        id="pref-graphics"
        label="Picture quality"
        note={GRAPHICS_NOTE[choice]}
        value={choice}
        options={GRAPHICS_CHOICES.map((value) => ({ value, label: GRAPHICS_NAME[value] }))}
        onChange={(v) => graphics.set(v)}
      />
      <Choice<boolean>
        id="pref-map-colours"
        label="Map colours"
        note={colours ? 'You blue, allies teal, enemies red' : 'Every player has a colour of their own'}
        value={colours}
        options={[
          { value: true, label: 'By side' },
          { value: false, label: 'By player' },
        ]}
        onChange={(v) => relationColours.set(v)}
      />
      <Choice<'system' | 'on' | 'off'>
        id="pref-reduced-motion"
        label="Reduced motion"
        note="Stills the camera, the menus and the signs in battle"
        value={reducedMotion}
        options={[
          { value: 'system', label: 'As device' },
          { value: 'on', label: 'On' },
          { value: 'off', label: 'Off' },
        ]}
        onChange={(v) => saveProfile({ prefs: { reducedMotion: v } })}
      />
    </div>
  );
}

function Gameplay() {
  const { prefs } = useProfile();
  const newcomer = useNewcomer();
  const orders = useSyncExternalStore(fieldOrders.subscribe, fieldOrders.get, () => fieldOrders.initial);
  const numbers = useSyncExternalStore(damageNumbers.subscribe, damageNumbers.get, () => damageNumbers.initial);
  return (
    <div className="menu-options">
      <Toggle id="pref-field-orders" label="Field orders" note="What to build first, step by step in battle" value={fieldOrdersOn(orders, newcomer)} onChange={(v) => fieldOrders.set(v)} />
      <Toggle id="pref-damage-numbers" label="Damage numbers" note="They rise from what the unit you drive hits" value={numbers} onChange={(v) => damageNumbers.set(v)} />
      <Toggle id="pref-autoready" label="Ready at once" note={`After you press ${FIND_PLAYERS}`} value={prefs.autoReadyQuickPlay} onChange={(v) => saveProfile({ prefs: { autoReadyQuickPlay: v } })} />
      <Toggle id="pref-autodeploy" label="AI when nobody comes" note={`${FIND_PLAYERS} starts a battle against the AI after 55 seconds`} value={prefs.autoDeployAlone} onChange={(v) => saveProfile({ prefs: { autoDeployAlone: v } })} />
    </div>
  );
}

function Controls() {
  const { prefs } = useProfile();
  // The list follows the Simple controls switch (playtest 4: it always showed classic rows).
  const simple = useSimpleControlsOn();
  // The select-army key by what the keyboard prints (AZERTY: A), as the in-match controls card shows it.
  const armyKey = useArmyKey();
  const mac = useIsMac();
  const left = useSyncExternalStore(leftHanded.subscribe, leftHanded.get, () => leftHanded.initial);
  const picture = useSyncExternalStore(graphics.subscribe, graphics.get, () => graphics.initial);
  const speed = useSyncExternalStore(lookSpeed.subscribe, lookSpeed.get, () => lookSpeed.initial);
  const inverted = useSyncExternalStore(invertLook.subscribe, invertLook.get, () => invertLook.initial);
  const listed = (rows: Parameters<typeof flatRows>[0]) => (picture === '2d' ? flatRows(rows) : rows);
  return (
    <>
      <div className="menu-options">
        <Choice<LookSpeed>
          id="pref-look-speed"
          label="Look speed"
          note="On a unit: mouse, finger and gamepad"
          value={speed}
          options={LOOK_SPEEDS.map((value) => ({ value, label: `${value}%` }))}
          onChange={(v) => lookSpeed.set(v)}
        />
        <Toggle id="pref-invert-look" label="Invert look" note="Push forward to look down, as in an aircraft" value={inverted} onChange={(v) => invertLook.set(v)} />
      </div>
      <div className="hidden any-pointer-coarse:block">
        <div className="menu-options">
          <Toggle id="pref-left-handed" label="Left-handed" note="On a touch screen: fire with the left thumb, drive with the right" value={left} onChange={(v) => leftHanded.set(v)} />
        </div>
      </div>
      {/* Only where there is a mouse or a trackpad, and keys: a tap gives orders already. */}
      <div className="hidden any-pointer-fine:block">
        <div className="menu-options">
        <Toggle id="pref-simple-controls" {...SIMPLE_CONTROLS} value={simple} onChange={(v) => simpleControls.set(v)} />
        <Toggle id="pref-letter-shortcuts" label="Letter keys in menus" note="P plays, M turns the sound on or off" value={prefs.letterShortcuts} onChange={(v) => saveProfile({ prefs: { letterShortcuts: v } })} />
        </div>
      </div>
      {/* The mouse's long key labels need the full width (playtest 3); a touch screen lists its own gestures first (playtest 9). */}
      <div className="menu-keys grid gap-x-8 gap-y-6 md:grid-cols-2">
        <div className="hidden md:col-span-2 any-pointer-fine:block">
          <Column title={simple ? 'Mouse, simple controls' : 'Mouse'} rows={listed(mouseRows(simple, mac))} />
        </div>
        <div className="hidden any-pointer-fine:block">
          <Column title="Keys" rows={listed(KEYS).map(([k, v]) => [k === 'Q' ? armyKey : k, v] as const)} />
        </div>
        <div className="pointer-coarse:order-first">
          <Column title="Touch" rows={listed(TOUCH)} />
        </div>
      </div>
    </>
  );
}

function Commander() {
  const profile = useProfile();
  return (
    <>
      <div className="flex items-end gap-5">
        <Insignia callSign={profile.callSign} emblem={profile.emblem} size={64} />
        <div className="min-w-0 flex-1">
          <CallSignInput value={profile.callSign} onCommit={(callSign) => saveProfile({ callSign })} />
        </div>
      </div>
      <Link href="/profile#insignia" className="menu-act self-start">
        Change insignia
      </Link>
    </>
  );
}

type Danger = 'history' | 'contacts' | 'all' | null;
const DANGER_COPY: Record<Exclude<Danger, null>, { title: string; body: string; label: string }> = {
  history: { title: 'Clear your battle history?', body: 'Your service record, driver rank and medals start again from zero.', label: 'Clear history' },
  contacts: { title: 'Clear your contacts?', body: 'Recent and pinned call signs are forgotten.', label: 'Clear contacts' },
  all: { title: 'Reset everything?', body: 'History, contacts, the campaign and your profile are removed. You get a new call sign.', label: 'Reset everything' },
};

function backUpRecord() {
  const blob = new Blob([recordText()], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'new-world-order-battlefield-record.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Data() {
  const [danger, setDanger] = useState<Danger>(null);
  const [found, setFound] = useState<PlayerRecord | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const open = async (file: File) => {
    const read = file.size > RECORD_MAX_BYTES ? null : readRecord(await file.text().catch(() => ''));
    if (read) setFound(read);
    else showToast({ title: 'That is not a saved record', body: 'Pick the file that "Back up record" saved. Nothing has changed.', tone: 'error' });
  };
  const counted = useSyncExternalStore(usageStats.subscribe, usageStats.get, () => usageStats.initial);
  return (
    <>
      <p className="text-[14px] text-[var(--text-muted)]">Your record lives in this browser only. Other players see your call sign, nothing else.</p>
      <div className="menu-options">
        {GA_ID && <Toggle id="pref-usage-stats" label="Count my visits" note="Google Analytics: which screens are used, with a cookie" value={counted === true} onChange={(v) => usageStats.set(v)} />}
        <Order label="Back up record" note="Saves a file with your battles, medals and campaign" onClick={backUpRecord} />
        <Order label="Restore record" note="Takes back a file saved here or in another browser" onClick={() => picker.current?.click()} />
        <Order label="Clear contacts" danger onClick={() => setDanger('contacts')} />
        <Order label="Clear battles" note="Rank and medals too" danger onClick={() => setDanger('history')} />
        <Order label="Reset everything" danger onClick={() => setDanger('all')} />
      </div>
      <input
        ref={picker}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          // The same file can be picked again.
          e.target.value = '';
          if (file) void open(file);
        }}
      />
      <ConfirmDialog
        open={found !== null}
        title="Replace your record with this file?"
        body={found ? `The file has ${recordSummary(found)}. What this browser has now is gone: battles, medals, campaign, contacts and profile.` : ''}
        confirmLabel="Replace"
        cancelLabel="Keep mine"
        danger
        onCancel={() => setFound(null)}
        onConfirm={() => {
          if (found) replaceRecord(found);
          setFound(null);
          showToast({ title: 'Record restored', tone: 'ok' });
        }}
      />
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
          if (danger === 'all') resetCampaign();
          if (danger === 'all') resetProfile();
          setDanger(null);
          showToast({ title: 'Done: cleared on this device', tone: 'ok' });
        }}
      />
    </>
  );
}

const PART: Record<SettingsPart, () => React.ReactNode> = { audio: Audio, graphics: Graphics, gameplay: Gameplay, controls: Controls, commander: Commander, data: Data };

/** /settings (docs/player-flows.md 6.5): one part at a time, chosen by the tabs over the panel. */
export default function SettingsClient() {
  use(browser('Settings are stored on this device.'));
  const Open = PART[usePart(SETTINGS_PARTS)];
  return <Open />;
}
