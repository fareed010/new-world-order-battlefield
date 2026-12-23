'use client';

import type { ReactNode } from 'react';
import { MAP_CATALOG } from '@/config/maps/catalog';
import { MAX_SEATS_PER_NATION } from '@/shared/roles';
import type { LobbyState, RoomDiplomacy, RoomSettings } from '@/shared/types';
import { aiCandidates, canLock, countryName, joinedNations, largestNation, nationCount, slotOrder, spawnsOf } from '../model';
import { SETTINGS_DEBOUNCE_MS, lobbyActions, useLobbySession } from '../useLobbyActions';
import Sheet from '../ui/Sheet';
import Segmented from '../ui/Segmented';
import Stepper from '../ui/Stepper';
import Switch from '../ui/Switch';
import Stencil from '../ui/Stencil';
import AnchoredError from '../ui/AnchoredError';
import AiNationsEditor from './AiNationsEditor';
import CommanderList from './CommanderList';
import NationLockSwitch from './NationLockSwitch';
import SlotOrder from './SlotOrder';

function Row({ field, title, children, applied }: { field: string; title: string; children: ReactNode; applied: boolean }) {
  return (
    <section aria-labelledby={`row-${field}`} className="flex flex-col gap-2 border-b border-[var(--line)] pb-4">
      <div className="flex items-center justify-between">
        <Stencil as="h3" id={`row-${field}`}>
          {title}
        </Stencil>
        {applied && (
          <span role="status" className="font-mono text-[11px] font-semibold text-[var(--ok)]">
            ✓ Applied
          </span>
        )}
      </div>
      {children}
      <AnchoredError anchor={`host-${field}`} />
    </section>
  );
}

/** Host settings: each control sends at once (steppers / difficulty debounced). No Save button. */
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
  const applied = (f: string) => session.applied === f;
  const host = lobby.players.find((p) => p.id === lobby.hostId) ?? null;
  const pending = session.pending !== null;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Room settings"
      titleId="host-sheet-title"
      footer="A change to the match asks everyone it affects to ready up again."
    >
      <div className="flex flex-col gap-4">
        <Row field="map" title="Map" applied={applied('map')}>
          <Segmented<string>
            id="host-map"
            labelledBy="row-map"
            layout="card"
            value={s.mapId}
            onChange={(v) => send({ mapId: v })}
            options={MAP_CATALOG.map((m) => ({
              value: m.id,
              label: m.name,
              description: (
                <>
                  {m.blurb} <span className="whitespace-nowrap tabular-nums">Up to {m.maxPlayers} nations.</span>
                </>
              ),
              disabled: m.maxPlayers < nations,
              disabledReason: m.maxPlayers < nations ? `Too small for ${nations} nations` : undefined,
            }))}
          />
        </Row>

        <Row field="diplomacy" title="Alliances" applied={applied('diplomacy')}>
          <Segmented<RoomDiplomacy>
            id="host-diplomacy"
            labelledBy="row-diplomacy"
            layout="card"
            value={s.diplomacy}
            onChange={(v) => send({ diplomacy: v })}
            options={[
              { value: 'off', label: 'Free-for-all', description: 'Every nation for itself. No alliances.' },
              { value: 'open', label: 'Open diplomacy', description: 'Everyone starts alone; alliances can form.' },
              { value: 'blocs', label: 'Starting blocs', description: 'Nations start with their bloc; alliances can change.' },
              { value: 'locked', label: 'Locked blocs', description: 'Nations start with their bloc; alliances never change.' },
            ]}
          />
        </Row>

        <Row field="seats" title="Seats per nation" applied={applied('seats')}>
          <Stepper
            id="host-seats"
            label="Seats per nation"
            value={s.maxSeatsPerNation}
            min={seatsMin}
            max={MAX_SEATS_PER_NATION}
            describedBy="seats-help"
            onChange={(v) => send({ maxSeatsPerNation: v }, true)}
          />
          <p id="seats-help" className="text-xs text-[var(--text-muted)]">
            Up to {s.maxSeatsPerNation} commanders share a nation and split its roles.
            {biggest.countryId && seatsMin > 1 && ` Cannot go below ${seatsMin}: ${countryName(biggest.countryId)} already has ${seatsMin} seats.`}
          </p>
        </Row>

        <Row field="players" title="Max commanders" applied={applied('players')}>
          <Stepper
            id="host-players"
            label="Max commanders"
            value={Math.min(s.maxPlayers, playersMax)}
            min={playersMin}
            max={playersMax}
            describedBy="players-help"
            onChange={(v) => send({ maxPlayers: v }, true)}
          />
          <p id="players-help" className="text-xs text-[var(--text-muted)]">
            {s.maxPlayers} human seats in this room.
            {lobby.players.length > 1 && ` Cannot go below the ${lobby.players.length} commanders already here.`}
          </p>
        </Row>

        <Row field="partners" title="Partners" applied={applied('partners')}>
          <Switch
            id="host-partners"
            label="Partner grants"
            checked={s.partnerMode === 'bonus'}
            describedBy="partners-help"
            onChange={(v) => send({ partnerMode: v ? 'bonus' : 'off' })}
          />
          <p id="partners-help" className="text-xs text-[var(--text-muted)]">
            Presidents pick a partner grant; unpicked nations get Domestic Supply Chains.
          </p>
        </Row>

        <Row field="events" title="Map events" applied={applied('events')}>
          <Switch
            id="host-events"
            label="Supply drops, satellites and convoys"
            checked={s.mapEvents}
            describedBy="events-help"
            onChange={(v) => send({ mapEvents: v })}
          />
          <p id="events-help" className="text-xs text-[var(--text-muted)]">
            Prizes appear between the nations during the match. Whoever gets there first is paid.
          </p>
        </Row>

        <Row field="ai" title="AI nations" applied={applied('ai')}>
          <AiNationsEditor
            ai={s.aiNations}
            candidates={aiCandidates({ ...lobby, settings: s })}
            spawnsLeft={spawns - nationCount({ ...lobby, settings: s })}
            onChange={(next, debounce) => send({ aiNations: next }, debounce)}
          />
        </Row>

        <Row field="kick" title="Commanders" applied={false}>
          <CommanderList lobby={lobby} />
        </Row>

        <Row field="slots" title="Start positions" applied={false}>
          <SlotOrder nations={slotOrder(lobby)} onReorder={(o) => lobbyActions.reorder(o)} disabled={pending} />
        </Row>

        {host?.countryId && (
          <Row field="close" title="Your nation" applied={false}>
            {canLock(host) ? (
              <NationLockSwitch locked={!!lobby.nationLocked[host.countryId]} onChange={(v) => lobbyActions.lockNation(v)} disabled={pending} />
            ) : (
              <p className="text-[13px] text-[var(--text-muted)]">
                {host.ready ? 'Stand down to open or close your nation to new teammates.' : 'Only the first commander of a nation can close it.'}
              </p>
            )}
          </Row>
        )}
      </div>
    </Sheet>
  );
}
