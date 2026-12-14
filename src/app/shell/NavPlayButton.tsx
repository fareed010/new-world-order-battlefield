'use client';

import { usePathname } from 'next/navigation';
import PlayButton from '@/app/components/PlayButton';

/** Compact amber PLAY in the desktop nav on every hub page except Home and Play (both have the hero). */
export default function NavPlayButton() {
  const pathname = usePathname();
  if (pathname === '/' || pathname === '/play') return null;
  return <PlayButton variant="compact" />;
}
