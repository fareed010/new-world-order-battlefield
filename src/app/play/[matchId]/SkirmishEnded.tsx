import Link from 'next/link';
import HubFrame from '@/app/shell/HubFrame';
import { ErrorCard, HqLink, errorBtn } from '@/app/shell/ErrorCard';

const RESULT_TITLE = { win: 'Victory', loss: 'Defeat', draw: 'Draw' } as const;

function clock(s: number): string {
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * A skirmish URL whose setup is gone (left, reloaded after leaving, or a stale history entry).
 * Inside the hub shell like the other dead-end /play screens (playtest 6): nav, the speaker
 * button, and Back to HQ next to New skirmish.
 * Playtest 13: a finished skirmish reloaded shows its result (it restarted at 0:00), with the same
 * setup one tap away.
 */
export default function SkirmishEnded({
  left = false,
  finished,
  setupHref = '/skirmish',
}: {
  left?: boolean;
  finished?: { result: 'win' | 'loss' | 'draw'; durationS: number };
  setupHref?: string;
}) {
  return (
    <div className="h-full overflow-y-auto">
      <HubFrame>
        <ErrorCard
          kicker="Skirmish over"
          title={finished ? `${RESULT_TITLE[finished.result]} · Skirmish ended` : 'Skirmish ended'}
          tone="warn"
          actions={
            <>
              <Link href={finished ? setupHref : '/skirmish'} className={errorBtn.primary}>
                {finished ? 'Same setup' : 'New skirmish'}
              </Link>
              {finished && (
                <Link href="/skirmish" className={errorBtn.outline}>
                  New skirmish
                </Link>
              )}
              <HqLink />
            </>
          }
        >
          <p>
            {finished
              ? `This battle is over: ${finished.result === 'win' ? 'you won' : finished.result === 'loss' ? 'you were defeated' : 'it ended in a draw'} after ${clock(finished.durationS)}. It is on your service record. Open the same setup again, or start a new one.`
              : left
                ? 'You left this skirmish. Start a new one from the skirmish setup.'
                : 'This skirmish is no longer available in this tab. Start a new one from the skirmish setup.'}
          </p>
        </ErrorCard>
      </HubFrame>
    </div>
  );
}
