import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/pageMetadata';
import Screen from '@/app/shell/Screen';
import PlayHub from '@/app/playhub/PlayHub';

export const metadata: Metadata = pageMetadata('Play', 'Quick play, browse open briefings, create a briefing, join with a code or fight the AI.');

/** /play: a static segment beside /play/[matchId] (the game); static segments resolve first. */
export default function PlayPage() {
  return (
    <Screen title="Play">
      <PlayHub />
    </Screen>
  );
}
