import PlayHub, { QuickMatch } from '@/app/playhub/PlayHub';
import Panel from './Panel';

/** The same as /play, over the scene of the main menu. */
export default function MultiplayerPanel() {
  return (
    <Panel title="Multiplayer" foot={<QuickMatch />}>
      <PlayHub />
    </Panel>
  );
}
