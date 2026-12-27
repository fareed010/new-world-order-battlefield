import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/pageMetadata';
import MenuMusic from '@/app/audio/MenuMusic';
import Screen from '@/app/shell/Screen';
import PlayHub, { QuickMatch } from '@/app/playhub/PlayHub';

export const metadata: Metadata = pageMetadata('Multiplayer', 'Quick battle, open rooms, a room of your own, or a friend’s code.');

/** /play: a static segment beside /play/[matchId] (the game); static segments resolve first. The main menu's Multiplayer panel as a page. */
export default function PlayPage() {
  return (
    <Screen title="Multiplayer" foot={<QuickMatch />}>
      <MenuMusic />
      <PlayHub />
    </Screen>
  );
}
