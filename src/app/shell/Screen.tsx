'use client';

import { useRef, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Hints, Plate } from '@/app/menu/chrome';
import { menuFont } from '@/app/menu/font';
import Logo from '@/app/menu/Logo';
import Panel, { Back } from '@/app/menu/Panel';
import { useSteering } from '@/app/menu/useSteering';

/** What every menu page but the main menu shares: it lies over the scene, keys and gamepad move through it, Esc leads `back`. */
function Overlay({ size, back, earth, children }: { size: string; back: string; earth?: ReactNode; children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const device = useSteering(root, { anyKey: null, back: () => router.push(back) });
  return (
    <div ref={root} data-menu data-screen={size} className={`menu ${menuFont.variable}`}>
      {earth}
      <div className="menu-shade" />
      {children}
      <Plate />
      <Hints device={device} canGoBack />
    </div>
  );
}

interface Props {
  title: string;
  /** Where the arrow, Esc and a gamepad's B lead. */
  back?: string;
  /** `half` leaves the scene in sight beside it. */
  size?: 'half' | 'wide';
  /** The Earth in the place of the scene. */
  earth?: ReactNode;
  tabs?: ReactNode;
  foot?: ReactNode;
  children: ReactNode;
}

/** A menu page: a big title, the way back, and the page itself on a dark panel over the scene. */
export default function Screen({ title, back = '/', size = 'half', earth, tabs, foot, children }: Props) {
  return (
    <Overlay size={earth ? 'earth' : size} back={back} earth={earth}>
      <Panel title={title} level={1} back={back} tabs={tabs} foot={foot}>
        {children}
      </Panel>
    </Overlay>
  );
}

/** The same frame round one card with a heading of its own: an invitation, a dead end, an error. */
export function CardScreen({ children }: { children: ReactNode }) {
  return (
    <Overlay size="card" back="/">
      <div className="menu-card">
        <header className="menu-card-head">
          <Back to="/" />
          <Logo className="menu-card-logo" />
        </header>
        <div data-scroller className="menu-card-body">
          {children}
        </div>
      </div>
    </Overlay>
  );
}
