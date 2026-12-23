'use client';

import { useState, type CSSProperties } from 'react';
import { stillOf } from './boot';
import MenuEarth from './MenuEarth';
import type { MenuNation } from './scene/posters';

const pictures = (nation: MenuNation) => ({ '--still-wide': stillOf(nation, 'wide'), '--still-tall': stillOf(nation, 'tall') }) as CSSProperties;

/**
 * What stands behind the menu: the picture of the nation's forward base, or the real Earth while a place on it is being
 * chosen. `nation` is null until this device's choice is known; the boot script's picture shows until then.
 */
export default function Backdrop({ nation, earth }: { nation: MenuNation | null; earth: 'battlefield' | 'campaign' | null }) {
  const [stack, setStack] = useState<{ top: MenuNation | null; under: MenuNation | null }>({ top: null, under: null });
  if (nation !== stack.top) setStack({ top: nation, under: stack.top });
  return (
    <div aria-hidden className="menu-backdrop">
      <div className="menu-still" style={stack.under ? pictures(stack.under) : undefined} />
      {stack.top && <div key={stack.top} className={`menu-still ${stack.under ? 'menu-still-in' : ''}`} style={pictures(stack.top)} />}
      {earth && <MenuEarth campaign={earth === 'campaign'} />}
      <div className="menu-shade" />
    </div>
  );
}
