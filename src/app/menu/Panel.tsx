import type { ReactNode } from 'react';
import { closePanel } from './panels';

/** A panel over the scene: a big title with the way back beside it, what it is about, and its main action at the foot. */
export default function Panel({ title, tabs, foot, children }: { title: string; tabs?: ReactNode; foot?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby="panel-title" className="menu-panel">
      <header className="menu-panel-head">
        <button type="button" onClick={closePanel} className="menu-back">
          <svg aria-hidden viewBox="0 0 24 24" width="26" height="26">
            <path d="M15 4 7 12l8 8" fill="none" stroke="currentColor" strokeWidth="3" />
          </svg>
          <span className="sr-only">Back to the menu</span>
        </button>
        <h2 id="panel-title" tabIndex={-1} className="menu-panel-title">
          {title}
        </h2>
      </header>
      {tabs}
      <div className="menu-panel-body">{children}</div>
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

/** The panel's main action. */
export function BigButton({ label, note, onClick, disabled, plain = false }: { label: string; note?: string; onClick: () => void; disabled?: boolean; plain?: boolean }) {
  return (
    <button type="button" data-sfx={plain ? 'confirm' : 'deploy'} disabled={disabled} onClick={onClick} className={`menu-big ${plain ? 'menu-big-plain' : ''}`}>
      <span className="menu-big-label">{label}</span>
      {note && <span className="menu-big-note">{note}</span>}
    </button>
  );
}
