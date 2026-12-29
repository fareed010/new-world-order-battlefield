import Link from 'next/link';
import type { CSSProperties, ReactNode } from 'react';
import MoreBelow from './MoreBelow';
import { closePanel } from './panels';

const chevron = (
  <svg aria-hidden viewBox="0 0 24 24" width="26" height="26">
    <path d="M15 4 7 12l8 8" fill="none" stroke="currentColor" strokeWidth="3" />
  </svg>
);

/** The way back, at the upper left of everything that lies over the scene: an address, or what closes it. */
export function Back({ to, label = 'Back to the menu' }: { to: string | (() => void); label?: string }) {
  const inside = (
    <>
      {chevron}
      <span className="sr-only">{label}</span>
    </>
  );
  return typeof to === 'string' ? (
    <Link href={to} data-back className="menu-back">
      {inside}
    </Link>
  ) : (
    <button type="button" onClick={to} data-back className="menu-back">
      {inside}
    </button>
  );
}

interface Props {
  title: string;
  /** 1 on a page of its own, 2 over the main menu. */
  level?: 1 | 2;
  back?: string | (() => void);
  tabs?: ReactNode;
  foot?: ReactNode;
  className?: string;
  children: ReactNode;
}

/** A panel over the scene: a big title with the way back beside it, what it is about, and its main action at the foot. */
export default function Panel({ title, level = 2, back = closePanel, tabs, foot, className = '', children }: Props) {
  const Title = level === 1 ? 'h1' : 'h2';
  return (
    <section aria-labelledby="panel-title" className={`menu-panel ${className}`}>
      <header className="menu-panel-head" style={{ '--letters': title.length } as CSSProperties}>
        <Back to={back} />
        <Title id="panel-title" tabIndex={-1} className="menu-panel-title">
          {title}
        </Title>
      </header>
      {tabs}
      <div data-scroller className="menu-panel-body">
        {children}
      </div>
      <MoreBelow />
      {foot && <div className="menu-panel-foot">{foot}</div>}
    </section>
  );
}

/** A fact: what it is, then what it says. */
export function Fact({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="menu-fact">
      <dt>{term}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** The panel's main action: Enter presses it while the focus is on nothing else (useSteering). */
export function BigButton({ label, note, onClick, disabled, plain = false }: { label: string; note?: ReactNode; onClick: () => void; disabled?: boolean; plain?: boolean }) {
  return (
    <button type="button" data-main data-sfx={plain ? 'confirm' : 'deploy'} disabled={disabled} onClick={onClick} className={`menu-big ${plain ? 'menu-big-plain' : ''}`}>
      <span className="menu-big-label">{label}</span>
      {note && <span className="menu-big-note">{note}</span>}
    </button>
  );
}
