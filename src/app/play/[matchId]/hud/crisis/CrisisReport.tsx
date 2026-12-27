import ChairSeal from '@/app/components/icons/ChairSeal';
import NationEmblem from '@/app/components/NationEmblem';
import { getCountry } from '@/config/countries';
import { CHAIR_SHORT } from '@/lib/crisis';
import { causeWords, type CrisisReport as Report } from '../../game/theatre/report';
import { Figure, HudFact, HudLabel, Meter } from '../ui';

/** What the war cost each side's will, and what every chair can be proud of. */
export default function CrisisReport({ report }: { report: Report }) {
  return (
    <>
      {report.lesson && <p className="hud-plate text-[15px] leading-snug text-[var(--text-strong)]">{report.lesson}</p>}
      <div className="hud-plate grid gap-x-8 gap-y-4 sm:grid-cols-2">
        {report.sides.map((s, i) => {
          const most = Math.max(1, ...s.causes.map((c) => c.percent), s.wonBack);
          return (
            <section key={s.country} aria-label={getCountry(s.country).name}>
              <div className="flex items-center gap-2.5">
                <NationEmblem nation={s.country} size={24} />
                <HudLabel className="min-w-0 flex-1 truncate text-[20px]">{getCountry(s.country).name}</HudLabel>
                <Figure size="l" tone={s.will <= 250 ? 'err' : i === 0 ? 'ok' : 'main'}>
                  {s.left}%
                </Figure>
              </div>
              <HudFact className="mt-1 block">{s.causes.length ? 'Will left. It began at 100%:' : 'Will left. Nothing broke it.'}</HudFact>
              <ul className="mt-2 flex flex-col gap-1">
                {[...s.causes.map((c) => ({ text: causeWords(c.cause, i === 0), percent: c.percent, back: false })), ...(s.wonBack > 0 ? [{ text: 'won back', percent: s.wonBack, back: true }] : [])].map((c) => (
                  <li key={c.text} className="flex items-center gap-2.5">
                    <span className="min-w-0 flex-1 truncate text-[14px] text-[var(--text-strong)] first-letter:uppercase">{c.text}</span>
                    <Meter share={c.percent / most} tone={c.back ? 'ok' : i === 0 ? 'err' : 'main'} className="w-20 max-lg:hidden" />
                    <Figure size="s" className="w-11 text-right">
                      {c.back ? '+' : '−'}
                      {c.percent}%
                    </Figure>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
      <ul aria-label="The chairs of your side" className="hud-plate grid grid-cols-1 gap-1 sm:grid-cols-2">
        {report.chairs.map((c) => (
          <li key={c.chair} className="hud-row flex min-w-0 items-center gap-2.5 px-3 py-1.5">
            <ChairSeal chair={c.chair} size={22} className={c.you ? 'text-[var(--cta)]' : 'text-[var(--text-muted)]'} />
            <span className="min-w-0 flex-1">
              <HudLabel className="block truncate text-[17px]">
                <span className="max-lg:hidden">{c.title}</span>
                <span className="lg:hidden">{CHAIR_SHORT[c.chair]}</span>
              </HudLabel>
              <HudFact tone={c.you ? 'main' : undefined}>{c.who}</HudFact>
            </span>
            <span className="shrink-0 text-right">
              <Figure className="block">{c.figure}</Figure>
              <HudFact className="block">{c.fact}</HudFact>
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}
