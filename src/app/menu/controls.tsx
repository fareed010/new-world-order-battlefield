'use client';

/** The menus' controls: rows over the full width that light up as one, with their value at the right. */
import { useEffect, useEffectEvent, useId, useRef, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { getAudio } from '@/app/audio/engine';
import { reducedMotionNow } from '@/app/shell/motion';

/** One of a few in a row: left and right change it, and so does a press. */
export function Choice<T>({ id, label, note, value, options, onChange }: { id?: string; label: string; note?: ReactNode; value: T; options: readonly { value: T; label: string }[]; onChange: (v: T) => void }) {
  const auto = useId();
  const own = id ?? auto;
  const at = Math.max(0, options.findIndex((o) => o.value === value));
  // Heard here, where every way of changing it comes together: AudioBinder hears clicks on buttons only.
  const take = (i: number) => {
    const next = (i + options.length) % options.length;
    if (next === at) return;
    getAudio().playUi('ui_confirm');
    onChange(options[next].value);
  };
  const onClick = (e: MouseEvent<HTMLElement>) => {
    const by = (e.target as HTMLElement).closest<HTMLElement>('[data-step]')?.dataset.step;
    take(at + Number(by ?? 1));
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    take(at + 1);
  };
  return (
    <div className="menu-option" onClick={onClick}>
      <span className="menu-option-name">
        <label htmlFor={own} onClick={(e) => e.preventDefault()}>
          {label}
        </label>
        {note && <small id={`${own}-note`}>{note}</small>}
      </span>
      <span aria-hidden className="menu-option-value">
        <i data-step="-1" />
        <b>{options[at].label}</b>
        <i data-step="1" />
      </span>
      <input
        id={own}
        type="range"
        min={0}
        max={options.length - 1}
        step={1}
        value={at}
        aria-valuetext={options[at].label}
        aria-describedby={note ? `${own}-note` : undefined}
        onClick={(e) => e.currentTarget.focus()}
        onChange={(e) => take(Number(e.target.value))}
        onKeyDown={onKeyDown}
        className="menu-option-input"
      />
    </div>
  );
}

const ON_OFF = [
  { value: false, label: 'Off' },
  { value: true, label: 'On' },
] as const;

export function Toggle({ id, label, note, value, onChange }: { id?: string; label: string; note?: ReactNode; value: boolean; onChange: (v: boolean) => void }) {
  return <Choice<boolean> id={id} label={label} note={note} value={value} options={ON_OFF} onChange={onChange} />;
}

/** A level from 0 to 100, as a bar of slanted blocks. `off` keeps it, unheard; a press of Enter turns that round. `onSet`: it stays as it is now, let go of or stepped to. */
export function Level({ id, label, note, value, off, onChange, onOff, onSet }: { id?: string; label: string; note?: ReactNode; value: number; off: boolean; onChange: (v: number) => void; onOff: () => void; onSet: () => void }) {
  const auto = useId();
  const own = id ?? auto;
  const says = off ? 'Off' : `${value}%`;
  const before = useRef(value);
  const input = useRef<HTMLInputElement>(null);
  const set = useEffectEvent(onSet);
  useEffect(() => {
    // React's onChange is the browser's `input`, which comes all along the way; `change` comes at its end.
    const slider = input.current;
    const done = () => set();
    slider?.addEventListener('change', done);
    return () => slider?.removeEventListener('change', done);
  }, []);
  const turn = () => {
    onOff();
    onSet();
  };
  return (
    <div className="menu-option">
      <span className="menu-option-name">
        <label htmlFor={own}>{label}</label>
        {note && <small id={`${own}-note`}>{note}</small>}
      </span>
      <span className="menu-option-level" data-off={off || undefined} style={{ ['--fill' as string]: `${value}%` }}>
        <input
          ref={input}
          id={own}
          type="range"
          min={0}
          max={100}
          step={5}
          value={value}
          aria-valuetext={says}
          aria-describedby={note ? `${own}-note` : undefined}
          // The level jumps to where a finger lands. When the finger turns out to scroll the page, it goes back.
          onPointerDown={() => (before.current = value)}
          onPointerCancel={() => onChange(before.current)}
          onChange={(e) => onChange(Number(e.target.value))}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            turn();
          }}
        />
      </span>
      <span aria-hidden onClick={turn} className="menu-option-says">
        {says}
      </span>
    </div>
  );
}

/** A row that does something. */
export function Order({ label, note, says, danger = false, onClick, ...rest }: { label: string; note?: ReactNode; says?: ReactNode; danger?: boolean; onClick: () => void; 'aria-expanded'?: boolean; 'aria-controls'?: string; disabled?: boolean }) {
  return (
    <button type="button" data-sfx="confirm" onClick={onClick} data-danger={danger || undefined} className="menu-option" {...rest}>
      <span className="menu-option-name">
        <span>{label}</span>
        {note && <small>{note}</small>}
      </span>
      <span className="menu-option-value">{says ?? <i data-step="1" />}</span>
    </button>
  );
}

/** A row that opens what belongs to it below itself, and brings that into sight. `phone`: only a phone folds it, elsewhere it always stands open. */
export function Fold({ id, label, note, open, onOpen, phone = false, children }: { id: string; label: string; note?: ReactNode; open: boolean; onOpen: (open: boolean) => void; phone?: boolean; children: ReactNode }) {
  const part = useRef<HTMLElement>(null);
  const press = () => {
    flushSync(() => onOpen(!open));
    // The whole of it, or its beginning when it is higher than the list.
    if (!open) part.current?.scrollIntoView({ block: 'nearest', behavior: reducedMotionNow() ? 'auto' : 'smooth' });
  };
  return (
    <section ref={part} aria-label={label} data-open={open || undefined} className={`menu-fold ${phone ? 'menu-fold-phone' : ''}`}>
      <Order label={label} note={note} says={<i data-step="1" className={open ? 'rotate-90' : ''} />} aria-expanded={open} aria-controls={id} onClick={press} />
      <div id={id} className="menu-fold-in">
        {children}
      </div>
    </section>
  );
}

/** The parts of a page, over its panel. */
export function Tabs<T extends string>({ tabs, open, onOpen, label }: { tabs: readonly { id: T; label: string }[]; open: T; onOpen: (id: T) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="menu-tabs">
      {tabs.map((t) => (
        <button key={t.id} type="button" data-sfx="confirm" aria-pressed={open === t.id} onClick={() => onOpen(t.id)}>
          {t.label}
        </button>
      ))}
    </div>
  );
}
