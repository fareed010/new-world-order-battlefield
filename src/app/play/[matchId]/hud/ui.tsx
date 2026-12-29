/** The HUD's kit: how each part is meant to be used stands at the top of hud.css. */
import { createContext, useContext, useEffect, useRef, useState, type ButtonHTMLAttributes, type CSSProperties, type HTMLAttributes, type ReactNode } from 'react';
import Glyph from '@/app/components/icons/Glyph';
import { reducedMotionNow } from '@/app/shell/motion';
import { COMMAND_PAD } from '../game/gamepad';

/** A flat dark plate: maps, lists, anything large. */
export const PANEL = 'hud-panel';
/** The same with nothing shining through: popovers and tooltips. */
export const POPOVER = 'hud-panel hud-solid';
/** One slanted dark bar. Not clipped, so a popover may hang on it. */
export const STRIP = 'hud-strip';
/** The left end of a STRIP or HudNote in a colour of its own. */
export const edge = (color: string) => ({ '--edge': color }) as CSSProperties;

export type Tone = 'main' | 'ok' | 'warn' | 'err' | 'dim';
type Text = { tone?: Tone; className?: string; children: ReactNode } & Pick<HTMLAttributes<HTMLSpanElement>, 'title' | 'id' | 'role' | 'aria-hidden'>;

/** A number. Its digits keep their width, so it does not jitter while it changes. */
export function Figure({ size = 'm', tone, className = '', children, ...rest }: Text & { size?: 'l' | 'm' | 's' }) {
  return (
    <span data-size={size} data-tone={tone} className={`hud-figure ${className}`} {...rest}>
      {children}
    </span>
  );
}

/** A heading or a name, in capitals. */
export function HudLabel({ tone, className = '', children, ...rest }: Text) {
  return (
    <span data-tone={tone} className={`hud-label ${className}`} {...rest}>
      {children}
    </span>
  );
}

/** A short line of fact under a figure or a name. */
export function HudFact({ tone, className = '', children, ...rest }: Text) {
  return (
    <span data-tone={tone} className={`hud-fact ${className}`} {...rest}>
      {children}
    </span>
  );
}

export const TONE_COLOR: Record<Tone, string> = { main: 'var(--cta)', ok: 'var(--ok)', warn: 'var(--warn)', err: 'var(--err)', dim: 'var(--text-dim)' };

/** A sentence to the player on a plate; the edge says how much it matters. */
export function HudNote({ tone = 'dim', className = '', children, ...rest }: { tone?: Tone; className?: string; children: ReactNode } & Pick<HTMLAttributes<HTMLDivElement>, 'role' | 'title' | 'id' | 'aria-label'>) {
  return (
    <div className={`hud-note ${className}`} style={edge(TONE_COLOR[tone])} {...rest}>
      {children}
    </div>
  );
}

/** A level from 0 to 1. Decorative: its number stands beside it. */
export function Meter({ share, tone = 'main', className = 'w-16' }: { share: number; tone?: Tone; className?: string }) {
  const style = { '--level': `${Math.round(Math.max(0, Math.min(1, share)) * 100)}%`, '--tone': TONE_COLOR[tone] } as CSSProperties;
  return <span aria-hidden className={`hud-meter ${className}`} style={style} />;
}

const TICK_MS = 350;

/** A whole number that runs to its new value. It writes its own text: React only hears of the value, never of the steps. */
export function Ticker({ value }: { value: number }) {
  const at = useRef<HTMLSpanElement>(null);
  const shown = useRef(value);
  const [first] = useState(value);
  useEffect(() => {
    const el = at.current;
    const from = shown.current;
    if (!el) return;
    const write = (n: number) => {
      shown.current = n;
      el.textContent = n.toLocaleString('en-US');
    };
    if (from === value || reducedMotionNow()) return write(value);
    const t0 = performance.now();
    let id = 0;
    const step = (now: number) => {
      const k = Math.max(0, Math.min(1, (now - t0) / TICK_MS));
      write(Math.round(from + (value - from) * (1 - (1 - k) ** 3)));
      if (k < 1) id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [value]);
  return <span ref={at}>{first.toLocaleString('en-US')}</span>;
}

/** The last input over the battlefield came from a gamepad: caps inside show its buttons (COMMAND_PAD) instead of the keys. */
export const OnGamepad = createContext(false);

/** A key hint: a pale cap with dark letters (a text colour class colours the cap). Touch screens never show one. */
export function KeyCap({ k, className = '' }: { k: string; className?: string }) {
  const cap = useContext(OnGamepad) ? COMMAND_PAD[k] : k;
  return cap === undefined ? null : (
    <kbd aria-hidden className={`hud-key ${className}`}>
      {cap}
    </kbd>
  );
}

/** m:ss from whole seconds. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

type Press = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'>;

/**
 * A HUD button: icon, words, key. A control another seat holds stays visible, dimmed (`off`), and its tooltip says who
 * holds it.
 */
export function HudButton({
  icon,
  label,
  k,
  on,
  tone = 'plain',
  off = false,
  iconOnly = false,
  stack = false,
  wrap = false,
  className = '',
  children,
  ...rest
}: {
  icon?: string;
  label: string;
  k?: string;
  /** Armed, open or switched on. */
  on?: boolean;
  /** `go` is the next step and stands alone on the screen; `main` is a step worth taking; `ready` flashes once. */
  tone?: 'plain' | 'go' | 'main' | 'ready' | 'danger';
  /** Not usable now: dimmed, still answers a click with the reason. */
  off?: boolean;
  /** The label is for screen readers only. */
  iconOnly?: boolean;
  /** The icon and the key stand over the words, which so have the whole width. */
  stack?: boolean;
  /** A sentence: it takes a second line before it is cut. */
  wrap?: boolean;
  children?: ReactNode;
} & Press) {
  return (
    <button type="button" aria-disabled={off || undefined} aria-pressed={rest['aria-expanded'] === undefined && !rest.role ? on : undefined} aria-keyshortcuts={k} data-on={on || undefined} data-tone={tone === 'plain' ? undefined : tone} data-stack={stack || undefined} className={`hud-btn ${className}`} {...rest}>
      {icon && (
        <span className="flex items-center gap-1.5">
          <Glyph id={icon} className="h-[18px] w-[18px]" />
          {stack && k && <KeyCap k={k} />}
        </span>
      )}
      <span className="flex min-w-0 max-w-full items-center gap-1.5">
        <span className={iconOnly ? 'sr-only' : wrap ? 'line-clamp-2 whitespace-normal leading-[1.15]' : 'truncate'}>{label}</span>
        {!(stack && icon) && k && <KeyCap k={k} />}
      </span>
      {children}
    </button>
  );
}

/** One of a few of which one is always chosen. In a `tablist` give it role="tab"; elsewhere it says so by being pressed. */
export function HudTab({ label, k, chosen, className = '', children, ...rest }: { label: string; k?: string; chosen: boolean; children?: ReactNode } & Press) {
  const says = rest.role === 'tab' ? { 'aria-selected': chosen } : { 'aria-pressed': chosen };
  return (
    <button type="button" className={`hud-btn hud-tab ${className}`} {...says} {...rest}>
      <span className="truncate">{label}</span>
      {k && <KeyCap k={k} />}
      {children}
    </button>
  );
}
