import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { pageMetadata } from '@/lib/pageMetadata';
import SceneWorkbench from './SceneWorkbench';

export const metadata: Metadata = pageMetadata('Menu scene workbench', 'The pictures behind the main menu, one nation at a time.', {
  robots: { index: false, follow: false },
});

/** `/menu/scene?nation=iran` shows one picture (`live=0`: its still). Development only; scripts/menuStills.ts takes the stills here. */
export default function MenuScenePage() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <SceneWorkbench />;
}
