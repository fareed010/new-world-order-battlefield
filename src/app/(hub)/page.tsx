import Link from 'next/link';
import { COUNTRY_IDS, getCountry, isPlayableCountryId } from '@/config/countries';
import { COUNTRY_FACTS, FACTS_SOURCES, formatGdp } from '@/config/countryFacts';
import { FrontStats, HomeLive, NationTally } from '../home/HomeLive';
import HomeBackdrop from '../home/HomeBackdrop';
import Launcher from '../home/Launcher';
import MenuMusic from '../audio/MenuMusic';

// Homepage order: biggest economies first (Iran, GDP not yet sourced, sits by its land-area peers).
const ORDER = ['usa', 'china', 'germany', 'japan', 'united_kingdom', 'brazil', 'russia', 'iran', 'australia'] as const;

export default function Home() {
  // Playable nations first (stable within each group); the rest are marked "In development".
  const nations = ORDER.filter((id) => (COUNTRY_IDS as readonly string[]).includes(id)).sort(
    (a, b) => Number(isPlayableCountryId(b)) - Number(isPlayableCountryId(a)),
  );
  return (
    <div className="flex flex-1 flex-col">
      <MenuMusic />
      {/* Launcher (docs/player-flows.md 6.1): the globe behind, PLAY in the left column, the live front on the right. */}
      <section className="relative overflow-hidden">
        <HomeBackdrop />
        <div className="relative mx-auto flex w-full max-w-[1360px] flex-col gap-8 px-4 pb-10 pt-4 md:min-h-[calc(100dvh-56px)] md:flex-row md:items-start md:justify-between md:px-8 md:pt-10">
          <div className="flex w-full max-w-[520px] flex-col gap-6">
            <Launcher />
            {/* Pick a nation first: the playable nations, above the fold, each straight into a skirmish. */}
            <nav aria-labelledby="pick-nation-title" className="flex flex-col gap-2">
              <div className="flex items-baseline justify-between gap-3">
                <h2 id="pick-nation-title" className="font-mono text-[12px] font-semibold uppercase tracking-[0.2em] text-slate-300">
                  Or pick your nation
                </h2>
                <a href="#nations" className="inline-flex items-center pointer-coarse:min-h-10 font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--accent)] hover:underline">
                  Compare nations ↓
                </a>
              </div>
              <div className="flex flex-wrap gap-2">
                {nations.filter(isPlayableCountryId).map((id) => {
                  const c = getCountry(id);
                  return (
                    <Link
                      key={id}
                      href={`/skirmish?country=${id}`}
                      aria-label={`Play ${c.name} in a skirmish`}
                      className="flex min-h-[44px] items-center gap-2 rounded-sm border border-[#1F2A36] bg-[#0D131A]/85 px-3 text-[13px] font-semibold text-slate-100 transition-colors hover:border-[var(--accent)] focus-visible:border-[var(--accent)]"
                    >
                      <span aria-hidden className="h-2.5 w-2.5 shrink-0 rotate-45" style={{ background: c.color }} />
                      {c.name}
                    </Link>
                  );
                })}
              </div>
            </nav>
          </div>
          <div className="flex w-full max-w-[460px] flex-col gap-4 md:mt-24">
            <FrontStats />
            <NationTally />
            <HomeLive />
          </div>
        </div>
      </section>

      <section id="nations" aria-labelledby="nations-title" className="mx-auto flex w-full max-w-[1360px] flex-col gap-5 px-4 pb-16 pt-6 md:px-8">
        <div className="flex flex-col gap-1.5">
          <h2 id="nations-title" className="text-3xl font-bold text-slate-50">
            Real nations. Real-world strengths.
          </h2>
          <p className="max-w-[760px] text-[15px] leading-relaxed text-slate-300">
            Each nation&apos;s traits come from its real geography, economy and industry. Figures: {FACTS_SOURCES}.
          </p>
        </div>
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
          {nations.map((id) => {
            const c = getCountry(id);
            const f = COUNTRY_FACTS[id];
            const unique = c.exclusiveUnits[0]?.name;
            const playable = isPlayableCountryId(id);
            const body = (
              <>
                <div className="flex items-center gap-2.5">
                  <span className="h-3.5 w-3.5 shrink-0 rotate-45" style={{ background: c.color }} />
                  <h3 id={`nation-${id}`} className="text-lg font-semibold text-slate-50">
                    {c.name}
                  </h3>
                  {playable ? (
                    // Stretched link: the whole card stays clickable, and the facts below stay readable to screen readers.
                    <Link
                      href={`/skirmish?country=${id}`}
                      className="ml-auto font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--accent)] outline-none after:absolute after:inset-0 after:content-['']"
                    >
                      Play<span className="sr-only"> {c.name}</span> →
                    </Link>
                  ) : (
                    <span className="ml-auto rounded-sm border border-slate-600 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-slate-400">
                      In development
                    </span>
                  )}
                </div>
                <dl className="grid grid-cols-2 gap-x-2.5 gap-y-1.5 text-xs">
                  <Fact label="Capital" value={f.capital} />
                  <Fact label="Population" value={f.population} mono />
                  {/* Not yet sourced (Iran): leave the row out rather than show "pending" (playtest 3). */}
                  {f.gdp !== null && <Fact label="GDP" value={formatGdp(f.gdp)} mono />}
                  <Fact label="Land" value={f.landArea} mono />
                </dl>
                <p className="text-xs leading-relaxed text-slate-300">{f.terrain}</p>
                <div className="mt-auto flex flex-col gap-1.5 border-t border-[#1F2A36] pt-2">
                  <span className="text-[10px] uppercase tracking-[0.14em] text-slate-400">In game</span>
                  <span className="text-[13px] font-semibold text-slate-100">
                    {c.passives.map((p) => p.name).join(' · ')}
                    {unique ? ` · ${unique}` : ''}
                  </span>
                  <span className="text-xs leading-snug text-slate-400">Grounded in: {f.groundedIn}</span>
                </div>
              </>
            );
            const card = 'relative flex flex-col gap-2.5 rounded-sm border border-[#1F2A36] bg-[#0D131A]/80 p-4';
            return (
              <article
                key={id}
                aria-labelledby={`nation-${id}`}
                className={
                  playable
                    ? `${card} transition-colors hover:border-[var(--accent)] has-[a:focus-visible]:border-[var(--accent)] has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-[var(--accent)]`
                    : // Dashed frame, not opacity: dimming the whole card took its small text below 4.5:1 (playtest 3).
                      `${card} border-dashed`
                }
              >
                {body}
              </article>
            );
          })}
        </div>
      </section>

      <footer className="mx-auto flex w-full max-w-[1360px] flex-wrap gap-4 border-t border-[#1F2A36] px-4 pb-10 pt-6 text-xs text-slate-400 md:px-8">
        <span>Frontline Command — an original browser RTS.</span>
        <span className="flex-1" />
        <span>Map data: Natural Earth via world-atlas.</span>
      </footer>
    </div>
  );
}

function Fact({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <dt className="text-slate-400">{label}</dt>
      <dd className={mono ? 'font-mono text-slate-100' : 'text-slate-100'}>{value}</dd>
    </div>
  );
}
