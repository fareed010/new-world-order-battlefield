import { SITE_NAME } from '@/lib/pageMetadata';
import type { HudSnapshot } from './controller';

/** What the browser tab says of a battle, and always of which game: a tab in the background is found by it. `alert`: the danger to tell. */
export function battleTitle(
  hud: Pick<HudSnapshot, 'phase' | 'isWinner' | 'winnerName' | 'localDefeated' | 'waitingFor' | 'paused'>,
  { left, alert }: { /** Given up, with the results on the screen. */ left: { counted: boolean } | null; alert: string | null },
): string {
  const says = () => {
    if (hud.phase === 'finished') return hud.isWinner ? 'Victory' : hud.winnerName ? 'Defeat' : 'Draw';
    if (left) return left.counted ? 'Defeat' : 'Battle left';
    if (hud.localDefeated) return 'Defeated';
    if (alert) return `(!) ${alert}`;
    if (hud.waitingFor.length > 0) return `Waiting for ${hud.waitingFor.join(', ')}`;
    return hud.paused ? 'Paused' : 'Battle';
  };
  return `${says()} · ${SITE_NAME}`;
}
