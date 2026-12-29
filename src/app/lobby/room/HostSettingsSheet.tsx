'use client';

import type { ReactNode } from 'react';
import { MAP_CATALOG, getMapCatalogEntry } from '@/config/maps/catalog';
import { MAX_SEATS_PER_NATION } from '@/shared/roles';
import type { LobbyState, RoomDiplomacy, RoomSettings } from '@/shared/types';
import { aiCandidates, canLock, countryName, joinedNations, largestNation, nationCount, slotOrder, spawnsOf } from '../model';
import { SETTINGS_DEBOUNCE_MS, lobbyActions, useLobbySession } from '../useLobbyActions';
import MapThumb from '@/app/components/MapThumb';
import { Choice, Toggle } from '@/app/menu/controls';
import Sheet from '../ui/Sheet';
import Stencil from '../ui/Stencil';
import AnchoredError from '../ui/AnchoredError';
import AiNationsEditor from './AiNationsEditor';
import CommanderList from './CommanderList';
import NationLockSwitch from './NationLockSwitch';
import SlotOrder from './SlotOrder';

/** Rows that say themselves when the relay has taken a change. */
function Setting({ field, children }: { field: string; children: ReactNode }) {
  return (
    <div>
      {children}
      <AnchoredError anchor={`host-${field}`} />
    </div>
  );
}

function Group({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={`group-${id}`} className="flex flex-col gap-2">
      <Stencil as="h3" id={`group-${id}`}>
        {title}
      </Stencil>
      {children}
    </section>
  );
}

const ALLIANCES: readonly { value: RoomDiplomacy; label: string; note: string }[] = [
  { value: 'off', label: 'Free-for-all', note: 'Every nation for itself' },
  { value: 'open', label: 'Open diplomacy', note: 'Everyone starts alone; alliances can form' },
  { value: 'blocs', label: 'Starting blocs', note: 'Nations start with their bloc' },
  { value: 'locked', label: 'Locked blocs', note: 'Blocs that never change' },
];
const upTo = (min: number, max: number) => Array.from({ length: max - min + 1 }, (_, i) => ({ value: min + i, label: String(min + i) }));

/** Host settings: each control sends at once (what is stepped through is debounced). No Save button. */
export default function HostSettingsSheet({ open, onClose, lobby }: { open: boolean; onClose: () => void; lobby: LobbyState }) {
  const session = useLobbySession();
  const s: RoomSettings = { ...lobby.settings, ...(session.draft ?? {}) };
  const humanNations = joinedNations(lobby).size;
  const nations = humanNations + s.aiNations.length;
  const spawns = spawnsOf(s);
  const biggest = largestNation(lobby);
  const seatsMin = Math.max(1, biggest.seats);
  const playersMax = Math.min(8, spawns * s.maxSeatsPerNation);
  const playersMin = Math.min(playersMax, Math.max(1, lobby.players.length));
  const send = (patch: Partial<RoomSettings>, debounce = false) =>
    lobbyActions.updateSettings(patch, debounce ? { debounceMs: SETTINGS_DEBOUNCE_MS } : undefined);
  const map = getMapCatalogEntry(s.mapId);
  const says = (field: string, note: ReactNode) => (session.applied === field ? <span className="text-[var(--ok)]">✓ Applied</span> : note);
  const host = lobby.players.find((p) => p.id === lobby.hostId) ?? null;
  const pending = session.pending !== null;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Room settings"
      titleId="host-sheet-title"
      footer="After a change, everyone it affects has to ready up again."
    >
      <div className="flex flex-col gap-6">
        <p role="status" className="sr-only">
          {session.applied ? 'Applied' : ''}
        </p>
        <div className="menu-options">
          <Setting field="map">
            <div className="menu-ground mb-[5px]">
              <MapThumb mapId={s.mapId} nations={nations} />
              <p>
                <b className="menu-entry-name block">{map.name}</b>
                {map.blurb} Up to {map.maxPlayers} nations.
              </p>
            </div>
            <Choice<string>
              id="host-map"
              label="Battlefield"
              note={says('map', nations > 2 ? `Those with room for ${nations} nations` : null)}
              value={s.mapId}
              onChange={(v) => send({ mapId: v }, true)}
              options={MAP_CATALOG.filter((m) => m.id === s.mapId || m.maxPlayers >= nations).map((m) => ({ value: m.id, label: m.id === 'random' ? 'Random' : m.name }))}
            />
          </Setting>
          <Setting field="diplomacy">
            <Choice<RoomDiplomacy> id="host-diplomacy" label="Alliances" note={says('diplomacy', ALLIANCES.find((a) => a.value === s.diplomacy)?.note)} value={s.diplomacy} onChange={(v) => send({ diplomacy: v }, true)} options={ALLIANCES} />
          </Setting>
          <Setting field="seats">
            <Choice<number>
              id="host-seats"
              label="Commanders per nation"
              note={says('seats', seatsMin > 1 && biggest.countryId ? `${countryName(biggest.countryId)} already has ${seatsMin}` : 'They share its roles')}
              value={s.maxSeatsPerNation}
              onChange={(v) => send({ maxSeatsPerNation: v }, true)}
              options={upTo(seatsMin, MAX_SEATS_PER_NATION)}
            />
          </Setting>
          <Setting field="players">
            <Choice<number> id="host-players" label="Commanders in all" note={says('players', null)} value={Math.min(s.maxPlayers, playersMax)} onChange={(v) => send({ maxPlayers: v }, true)} options={upTo(playersMin, playersMax)} />
          </Setting>
          <Setting field="partners">
            <Toggle id="host-partners" label="Partner grants" note={says('partners', 'Each president picks a partner nation’s gift')} value={s.partnerMode === 'bonus'} onChange={(v) => send({ partnerMode: v ? 'bonus' : 'off' })} />
          </Setting>
          <Setting field="events">
            <Toggle id="host-events" label="Map events" note={says('events', 'Supply drops, satellites and convoys: first there, first paid')} value={s.mapEvents} onChange={(v) => send({ mapEvents: v })} />
          </Setting>
        </div>

        <Group id="ai" title="AI nations">
          <AiNationsEditor
            ai={s.aiNations}
            candidates={aiCandidates({ ...lobby, settings: s })}
            spawnsLeft={spawns - nationCount({ ...lobby, settings: s })}
            onChange={(next, debounce) => send({ aiNations: next }, debounce)}
          />
          <AnchoredError anchor="host-ai" />
        </Group>

        <Group id="kick" title="Commanders">
          <CommanderList lobby={lobby} />
        </Group>

        <Group id="slots" title="Start positions">
          <SlotOrder nations={slotOrder(lobby)} onReorder={(o) => lobbyActions.reorder(o)} disabled={pending} />
        </Group>

        {host?.countryId && (
          <Group id="close" title="Your nation">
            {canLock(host) ? (
              <NationLockSwitch locked={!!lobby.nationLocked[host.countryId]} onChange={(v) => lobbyActions.lockNation(v)} disabled={pending} />
            ) : (
              <p className="text-[13px] text-[var(--text-muted)]">
                {host.ready ? 'Stand down to open or close your nation to new teammates.' : 'Only the first commander of a nation can close it.'}
              </p>
            )}
          </Group>
        )}
      </div>
    </Sheet>
  );
}
