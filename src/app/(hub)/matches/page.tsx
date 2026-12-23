import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/pageMetadata';
import Screen from '@/app/shell/Screen';
import { QuickMatch } from '@/app/playhub/PlayHub';
import MatchesClient from '@/app/matches/MatchesClient';

export const metadata: Metadata = pageMetadata('Matches', 'Open rooms you can join right now, and the battles being fought.');

export default function MatchesPage() {
  return (
    <Screen title="Matches" back="/#multiplayer" foot={<QuickMatch />}>
      <MatchesClient />
    </Screen>
  );
}
