'use client';

import { usePathname } from 'next/navigation';
import PlayButton from '@/app/components/PlayButton';

/** Compact amber PLAY in the desktop nav on every hub page except those with their own amber button (Home, Play, the skirmish setup). */
export default function NavPlayButton() {
  const pathname = usePathname();
  if (pathname === '/' || pathname === '/play' || pathname === '/skirmish') return null;
  return <PlayButton variant="compact" />;
}
