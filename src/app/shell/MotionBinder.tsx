'use client';

import { useEffect } from 'react';
import { useProfile } from '@/app/identity/useProfile';

/**
 * Settings > Reduced motion (System / On / Off) as the root attribute briefing.css reads
 * (html[data-motion]). Mounted once in the root layout, so it holds on every route: polish loop 41
 * found it only in the hub nav, so /lobby, /join/[code] and /play opened from an invite link ignored
 * the setting. The root layout's MOTION_BOOT_SCRIPT sets the same attribute before first paint.
 */
export default function MotionBinder() {
  const motion = useProfile().prefs.reducedMotion;
  useEffect(() => {
    if (motion === 'system') delete document.documentElement.dataset.motion;
    else document.documentElement.dataset.motion = motion === 'on' ? 'reduce' : 'full';
  }, [motion]);
  return null;
}
