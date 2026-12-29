import Link from 'next/link';
import { useRouter } from 'next/navigation';
import HubFrame from '@/app/shell/HubFrame';
import { ErrorCard, HqLink, errorBtn } from '@/app/shell/ErrorCard';
import { CAMPAIGN_WON } from '@/lib/campaign';
import { startSkirmish } from '@/lib/quickPlay';
import type { SkirmishSetup, skirmishEndedCard } from '@/lib/skirmish';

const RESULT_TITLE = { win: 'Victory', loss: 'Defeat', draw: 'Draw' } as const;

function clock(s: number): string {
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * A skirmish URL whose setup is gone (left, reloaded after leaving, or a stale history entry).
 * Inside the hub shell like the other dead-end /play screens (playtest 6): nav, the speaker
 * button, and Back to HQ next to New skirmish.
 * Playtest 13: a finished skirmish reloaded shows its result (it restarted at 0:00), with the same
 * setup one tap away. A battle of the campaign goes on with the campaign.
 */
export default function SkirmishEnded({
  left = false,
  finished,
  setupHref = '/skirmish',
  campaign,
}: { left?: boolean } & Partial<ReturnType<typeof skirmishEndedCard>>) {
  const router = useRouter();
  const fight = (setup: SkirmishSetup) => router.replace(startSkirmish(setup));
  return (
    <div className="h-full overflow-y-auto">
      <HubFrame>
        <ErrorCard
          kicker="Against the AI"
          title={campaign?.closing ? CAMPAIGN_WON : finished ? RESULT_TITLE[finished.result] : 'Battle over'}
          tone="warn"
          actions={
            <>
              {campaign ? (
                <>
                  {campaign.next && (
                    <button type="button" onClick={() => fight(campaign.next!.setup)} className={errorBtn.primary}>
                      {campaign.next.forStar ? 'Star' : 'Next'}: {campaign.next.op.codename}
                    </button>
                  )}
                  <button type="button" onClick={() => fight(campaign.again)} className={campaign.next ? errorBtn.outline : errorBtn.primary}>
                    Fight it again
                  </button>
                  <Link href={setupHref} className={errorBtn.outline}>
                    Campaign
                  </Link>
                </>
              ) : (
                <>
                  <Link href={finished ? setupHref : '/skirmish'} className={errorBtn.primary}>
                    {finished ? 'Fight it again' : 'New battle'}
                  </Link>
                  {finished && (
                    <Link href="/skirmish" className={errorBtn.outline}>
                      New battle
                    </Link>
                  )}
                </>
              )}
              <HqLink />
            </>
          }
        >
          {campaign?.closing && <p>{campaign.closing}</p>}
          <p>
            {finished
              ? `${finished.result === 'win' ? 'You won' : finished.result === 'loss' ? 'You were defeated' : 'Nobody won'} after ${clock(finished.durationS)}. It is on your service record.`
              : left
                ? 'You left this battle. Set up a new one whenever you like.'
                : 'This battle is no longer in this tab. Set up a new one whenever you like.'}
          </p>
        </ErrorCard>
      </HubFrame>
    </div>
  );
}
