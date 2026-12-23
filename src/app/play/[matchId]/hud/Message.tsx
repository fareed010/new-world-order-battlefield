/** The large parts round the fight (message.css): a question or a dead end in big letters, and a warning as one lit bar. */
import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode, Ref } from 'react';
import { HudLabel, TONE_COLOR, edge, type Tone } from './ui';

export function Message({
  title,
  titleId,
  kicker,
  tone = 'main',
  actions,
  className = '',
  children,
  ref,
  ...rest
}: {
  title: string;
  titleId?: string;
  /** The small line above the title: what it is about. */
  kicker?: string;
  tone?: Tone;
  /** HudButtons; `tone="go"` is the next step. */
  actions?: ReactNode;
  children?: ReactNode;
  ref?: Ref<HTMLElement>;
} & Omit<HTMLAttributes<HTMLElement>, 'title'>) {
  return (
    <section ref={ref} className={`hud-message ${className}`} style={edge(TONE_COLOR[tone])} {...rest}>
      <div>
        {kicker && <HudLabel tone={tone}>{kicker}</HudLabel>}
        <h2 id={titleId} className="hud-title">
          {title}
        </h2>
      </div>
      {children}
      {actions && <div className="hud-acts">{actions}</div>}
    </section>
  );
}

type BarLook = { tone?: Tone; /** The first of its kind, large. */ lead?: boolean; className?: string; children: ReactNode };

export function Bar({ tone = 'dim', lead = false, className = '', children, ...rest }: BarLook & HTMLAttributes<HTMLDivElement>) {
  return (
    <div data-tone={tone} data-lead={lead || undefined} className={`hud-bar ${className}`} style={edge(TONE_COLOR[tone])} {...rest}>
      {children}
    </div>
  );
}

/** A Bar that does something. */
export function BarButton({ tone = 'dim', lead = false, className = '', children, ...rest }: BarLook & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" data-tone={tone} data-lead={lead || undefined} className={`hud-bar ${className}`} style={edge(TONE_COLOR[tone])} {...rest}>
      {children}
    </button>
  );
}
