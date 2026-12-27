'use client';

import { useContext } from 'react';
import AudioSettingsButton from '@/app/audio/AudioSettingsButton';
import type { HudSnapshot } from '../game/controller';
import { MENU_BUTTON } from './BattleMenu';
import { Figure, HudButton, KeyCap, OnGamepad } from './ui';

/** Players, pause or chat, sound, and the button of the menu for the rest (hud/BattleMenu.tsx). */
export default function TopActions({
  hud,
  playersOpen,
  onPlayers,
  onPause,
  onChat,
  onMenu,
  compact = false,
}: {
  hud: HudSnapshot;
  playersOpen: boolean;
  /** Without it the button is left out. */
  onPlayers?: () => void;
  onPause?: () => void;
  onChat?: () => void;
  onMenu: () => void;
  /** Phones: icons with a count; pause, chat and sound live elsewhere. */
  compact?: boolean;
}) {
  const pad = useContext(OnGamepad);
  const crisis = hud.crisis !== null;
  const incoming = hud.diplomacy?.incoming ?? 0;
  const alive = hud.players.filter((p) => !p.defeated).length;
  return (
    <div data-keep className="pointer-events-auto flex shrink-0 gap-0.5">
      {onPlayers && (
        <HudButton icon="players" iconOnly className="h-11" label={crisis ? 'Cabinet' : incoming ? `Players: ${incoming} offer${incoming === 1 ? '' : 's'}` : `Players ${alive}`} title={compact ? undefined : crisis ? 'Cabinet: who sits in which chair (B)' : 'Players and alliances (B)'} on={playersOpen} tone={incoming ? 'main' : 'plain'} aria-expanded={playersOpen} aria-keyshortcuts="B" onClick={onPlayers}>
          <Figure size="s" aria-hidden className="text-inherit">
            {crisis ? hud.crisis!.seals.filter((s) => !s.bot).length : incoming ? `+${incoming}` : alive}
          </Figure>
          {!compact && <KeyCap k="B" />}
        </HudButton>
      )}
      {onPause && hud.canPause && <HudButton icon={hud.paused ? 'play' : 'pause'} iconOnly className="h-11 w-[68px]" label={hud.paused ? 'Resume' : 'Pause'} title={hud.paused ? 'Resume (P)' : 'Pause (P)'} k="P" on={hud.paused} onClick={onPause} />}
      {onChat && <HudButton icon="chat" iconOnly className="h-11" label="Chat" k="Enter" onClick={onChat} title="Chat (Enter)" />}
      {!compact && <AudioSettingsButton variant="hud-icon" placement="below-end" />}
      <HudButton icon="menu" iconOnly={compact} className="h-11" label="Menu" k={pad ? 'Esc' : undefined} on={hud.menuOpen} aria-expanded={hud.menuOpen} {...{ [MENU_BUTTON]: '' }} onClick={onMenu} />
    </div>
  );
}
