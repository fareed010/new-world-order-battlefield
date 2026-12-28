'use client';

import NationEmblem from '@/app/components/NationEmblem';
import { nationAccent } from '@/app/theme/nations';
import { getCountry } from '@/config/countries';
import { foeAimLine, ownAimLine } from '../../game/theatre/aimNow';
import type { CrisisHud } from '../../game/theatre/desk';
import { Figure, HudButton, HudFact, HudLabel, KeyCap, Meter, STRIP, clock, edge } from '../ui';

type Aim = NonNullable<CrisisHud['aim'] | CrisisHud['foeAim']>;
/** Whose aim it is, what it is and how far; on a phone whose and how far, and a press tells the rest. */
function AimLine({ aim, compact }: { aim: Aim; compact: boolean }) {
  const own = 'now' in aim;
  const line = compact ? { what: own ? 'Our aim ' : 'Their aim ', state: `${Math.round(aim.share * 100)}%` } : own ? ownAimLine(aim) : foeAimLine(aim);
  const tone = !own ? (aim.share > 0.5 ? 'text-[var(--err)]' : undefined) : aim.now.met ? 'text-[var(--ok)]' : 'text-[var(--warn)]';
  return (
    <>
      {line.what}
      <span className={tone}>{line.state}</span>
    </>
  );
}

function Will({ countryId, will, aim, own, compact, onOpen }: { countryId: string; will: number; aim: Aim | null; own: boolean; compact: boolean; onOpen?: () => void }) {
  const percent = Math.ceil(will / 10);
  const tone = percent <= 25 ? 'err' : percent <= 50 ? 'warn' : own ? 'ok' : 'main';
  const name = getCountry(countryId).name;
  const Box = onOpen ? 'button' : 'div';
  return (
    <Box {...(onOpen ? { type: 'button' as const, onClick: onOpen } : {})} className={`flex shrink-0 flex-col gap-[5px] whitespace-nowrap text-left ${onOpen ? 'pointer-events-auto self-stretch justify-center hover:bg-[var(--wash-hover)]' : ''} ${compact ? 'min-w-[52px]' : own ? 'min-w-[130px]' : 'min-w-[110px]'}`} title={`${name}: ${percent}% of the will to fight is left. At zero the war is lost.${onOpen ? ' Press to see what it was lost by.' : ''}${aim ? ` War aim: ${aim.name}, ${Math.round(aim.share * 100)}%.${'now' in aim ? ` ${aim.how}. ${aim.now.full}.` : ''}` : ''}`}>
      <div className={`flex items-center ${compact ? 'gap-1' : 'gap-1.5'}`}>
        <NationEmblem nation={countryId} size={compact ? 14 : 18} />
        <Figure size={compact ? 's' : undefined} className={compact ? '' : 'text-[24px]'} tone={percent <= 25 ? 'err' : compact && percent <= 50 ? 'warn' : undefined}>
          {percent}%
        </Figure>
        {!compact && <Meter share={will / 1000} tone={tone} className="ml-auto w-10" />}
      </div>
      <HudFact>{aim ? <AimLine aim={aim} compact={compact} /> : own ? 'Your will' : compact ? 'Their will' : `Will of ${name}`}</HudFact>
    </Box>
  );
}

const TIME_UP = 'when it is up, the side with more will wins';
/** What decides the war, always on the screen (with its longest words it ends where the buttons of the views begin, at 1440 px, and the menu, at 360 px): both wills, the time that is left and the money of this chair. On a phone the time stands under the money. */
export default function CrisisTop({ crisis, compact = false, onWill }: { crisis: CrisisHud; compact?: boolean; /** Opens what both sides lost their will by. */ onWill?: () => void }) {
  const [own, foe] = crisis.countries;
  return (
    <div className={`${STRIP} flex items-center ${compact ? 'h-11 min-w-0 gap-[5px] pl-[18px] pr-4' : 'h-[56px] gap-2 pl-[22px] pr-2.5'}`} style={edge(nationAccent(own))}>
      <Will countryId={own} will={crisis.will[0]} aim={crisis.aim} own compact={compact} onOpen={onWill} />
      <Will countryId={foe} will={crisis.will[1]} aim={crisis.foeAim} own={false} compact={compact} onOpen={onWill} />
      <div className={`flex shrink-0 flex-col gap-[5px] whitespace-nowrap ${compact ? 'min-w-[46px]' : 'min-w-[76px]'}`} title={`The money this chair can spend${compact ? `, and the time that is left: ${TIME_UP}` : ''}`}>
        <Figure size={compact ? 's' : undefined} className={compact ? '' : 'text-[24px]'}>{crisis.purse}</Figure>
        <HudFact>{compact ? `${clock(crisis.secondsLeft)} left` : crisis.treasury ? `Treasury ${crisis.treasury}` : 'Treasury'}</HudFact>
      </div>
      {!compact && (
        <div className="flex w-[46px] shrink-0 flex-col gap-[5px]" title={`The time that is left: ${TIME_UP}`}>
          <Figure className="text-[24px]">{clock(crisis.secondsLeft)}</Figure>
          <HudFact>Left</HudFact>
        </div>
      )}
    </div>
  );
}

/** A war aim was reached, by the own side or by the enemy: it changes the war, so it stands in the middle for a moment. */
export function WarBanner({ banner }: { banner: NonNullable<CrisisHud['banner']> }) {
  return (
    <div role="status" className={`${STRIP} flex max-w-full flex-col items-center gap-1 px-8 py-3 text-center short:px-5 short:py-1.5`} style={edge(banner.good ? 'var(--ok)' : 'var(--err)')}>
      <p className="hud-label text-balance text-[28px] leading-tight text-[var(--text-strong)] max-[699px]:text-[20px] short:text-[20px]">{banner.title}</p>
      <HudLabel tone={banner.good ? 'ok' : 'err'} className="text-[18px]">
        {banner.text}
      </HudLabel>
    </div>
  );
}

/** Where the strike falls that the camera is with. */
type Spot = { readonly x: number; readonly y: number } | null;
type Strike = CrisisHud['incoming'][number] & { watch?: boolean };
type Line = { kind: 'report'; report: CrisisHud['reports'][number] } | { kind: 'in' | 'out'; strike: Strike };
/** The lines of the list, what counts most first, and how many more there are. With a result up, fewer of the strikes: the map stays free. */
function linesOf(c: CrisisHud, most: number | undefined, watching: Spot): { lines: Line[]; more: number } {
  const reports = [...c.reports].reverse().map((report) => ({ kind: 'report' as const, report }));
  const outgoing = c.outgoing.map((strike) => ({ kind: 'out' as const, strike }));
  const incoming = c.incoming.map((strike) => ({ kind: 'in' as const, strike }));
  if (most === undefined) return { lines: [...reports, ...incoming.slice(0, reports.length ? 2 : 3), ...outgoing.slice(0, reports.length ? 1 : 2)], more: 0 };
  // While the camera is with a strike, that one is what the list is about, and then what came of it.
  const here = (at: { x: number; y: number } | null) => !!at && !!watching && Math.abs(at.x + 0.5 - watching.x) <= 1.5 && Math.abs(at.y + 0.5 - watching.y) <= 1.5;
  const strikes = [...outgoing.filter((l) => here(l.strike.at)), ...reports.filter((l) => l.report.ofStrike && here(l.report.at))];
  const all: Line[] = [...strikes, ...[...reports, ...incoming, ...outgoing].filter((l) => !strikes.some((q) => q === l))];
  return { lines: all.slice(0, most), more: Math.max(0, all.length - most) };
}

const ROW = 'hud-note flex w-full items-center gap-2 text-left pointer-coarse:min-h-11 short:pointer-coarse:min-h-10';

/**
 * What is on its way, to the own side and from it: what, how many, where and how soon; and what became of the last own strikes. A
 * press goes there. `most`: a phone has room for so many, the last of them with how many more there are.
 */
export function Incoming({ crisis, most, watching = null, onGo, onAim }: { crisis: CrisisHud; most?: number; watching?: Spot; /** What a scout found becomes the target. */ onAim: (report: number) => void; onGo: (at: { x: number; y: number }) => void }) {
  const { lines, more } = linesOf(crisis, most, watching);
  if (!lines.length) return null;
  return (
    <ul aria-label="Strikes" className="flex w-full flex-col gap-0.5 short:[&>li:nth-child(n+2)]:hidden">
      {lines.map((l, i) => {
        const rest = more > 0 && i === lines.length - 1 && <HudFact className="shrink-0">+{more} more</HudFact>;
        if (l.kind === 'report') {
          const { id, text, tone, at, aim, loss } = l.report;
          const body = (
            <>
              <span className="min-w-0 flex-1 text-balance text-[var(--text-strong)]">{text}</span>
              {aim && <HudLabel className="shrink-0 text-[var(--cta)]">{aim}</HudLabel>}
              {loss && at && <HudLabel className="shrink-0 short:hidden">Go there</HudLabel>}
              {rest}
            </>
          );
          return (
            <li key={`r${id}`}>
              {at ? (
                <button type="button" onClick={() => (aim ? onAim(id) : onGo(at))} className={ROW} style={edge(`var(--${tone})`)}>
                  {body}
                </button>
              ) : (
                <p className={ROW} style={edge(`var(--${tone})`)}>{body}</p>
              )}
            </li>
          );
        }
        const f = l.strike;
        const tone = l.kind === 'in' ? 'err' : 'ok';
        return (
          <li key={`f${f.id}`}>
            <button type="button" onClick={() => onGo(f.at)} aria-keyshortcuts={f.watch ? 'Space' : undefined} className={ROW} style={edge(`var(--${tone})`)}>
              <span className="min-w-0 flex-1 truncate short:line-clamp-2 short:whitespace-normal max-sm:line-clamp-2 max-sm:whitespace-normal">
                <HudLabel tone={tone} className="mr-2">
                  {f.what}
                </HudLabel>
                to {f.place}
              </span>
              {f.watch && !watching && (
                <span className="flex shrink-0 items-center gap-1.5 short:hidden">
                  <HudLabel>Watch</HudLabel>
                  <KeyCap k="Space" />
                </span>
              )}
              {rest}
              <Figure tone={tone}>{f.seconds} s</Figure>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** What another chair or a friend asks of this player. */
export function Asked({ crisis, most = 2, onGo, onChair }: { crisis: CrisisHud; most?: number; onGo: (at: { x: number; y: number }) => void; onChair: (chair: number) => void }) {
  if (!crisis.asked.length) return null;
  return (
    <ul aria-label="Requests" className="flex w-full flex-col gap-0.5">
      {crisis.asked.slice(0, most).map((r) => (
        <li key={r.id} className="hud-note flex items-center gap-2" style={edge('var(--cta)')}>
          <span className="min-w-0 flex-1">{r.text}</span>
          {r.at ? (
            <HudButton label="Look" className="h-8 shrink-0 pointer-coarse:h-11" onClick={() => onGo(r.at!)} />
          ) : (
            r.chair !== crisis.chair && <HudButton label="Open" className="h-8 shrink-0 pointer-coarse:h-11" onClick={() => onChair(r.chair)} />
          )}
        </li>
      ))}
    </ul>
  );
}
