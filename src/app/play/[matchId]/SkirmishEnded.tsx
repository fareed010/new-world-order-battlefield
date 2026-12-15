import Link from 'next/link';
import HubFrame from '@/app/shell/HubFrame';
import { ErrorCard, HqLink, errorBtn } from '@/app/shell/ErrorCard';

/**
 * A skirmish URL whose setup is gone (left, reloaded after leaving, or a stale history entry).
 * Inside the hub shell like the other dead-end /play screens (playtest 6): nav, the speaker
 * button, and Back to HQ next to New skirmish.
 */
export default function SkirmishEnded({ left = false }: { left?: boolean }) {
  return (
    <div className="h-full overflow-y-auto">
      <HubFrame>
        <ErrorCard
          kicker="Skirmish over"
          title="Skirmish ended"
          tone="warn"
          actions={
            <>
              <Link href="/skirmish" className={errorBtn.primary}>
                New skirmish
              </Link>
              <HqLink />
            </>
          }
        >
          <p>
            {left
              ? 'You left this skirmish. Start a new one from the skirmish setup.'
              : 'This skirmish is no longer available in this tab. Start a new one from the skirmish setup.'}
          </p>
        </ErrorCard>
      </HubFrame>
    </div>
  );
}
