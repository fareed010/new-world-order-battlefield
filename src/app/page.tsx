import Link from 'next/link';
import { COUNTRY_IDS, getCountry } from '@/config/countries';
import { COUNTRY_FACTS, FACTS_SOURCES } from '@/config/countryFacts';
import { HomeLive } from './home/HomeLive';
import AudioSettingsButton from './audio/AudioSettingsButton';
import MenuMusic from './audio/MenuMusic';

// Homepage order: biggest economies first.
const ORDER = ['usa', 'china', 'germany', 'japan', 'united_kingdom', 'brazil', 'russia', 'australia'] as const;

export default function Home() {
  const nations = ORDER.filter((id) => (COUNTRY_IDS as readonly string[]).includes(id));
  return (
    <main className="flex flex-1 flex-col bg-[#04070B] bg-[radial-gradient(ellipse_80%_60%_at_70%_20%,#0E2233_0%,#04070B_70%)] font-sans text-slate-200">
      <nav className="mx-auto flex w-full max-w-[1360px] flex-wrap items-center gap-6 px-8 py-5">
        <span className="text-lg font-bold tracking-[0.1em] text-slate-50">FRONTLINE COMMAND</span>
        <span className="flex-1" />
        <Link href="/lobby" className="text-sm text-slate-300 hover:text-white">
          Play online
        </Link>
        <Link href="/skirmish" className="text-sm text-slate-300 hover:text-white">
          Skirmish vs AI
        </Link>
        <a href="#nations" className="text-sm text-slate-300 hover:text-white">
          Nations
        </a>
        <AudioSettingsButton />
      </nav>
      <MenuMusic />

      <HomeLive />

      <section id="nations" aria-labelledby="nations-title" className="mx-auto flex w-full max-w-[1360px] flex-col gap-5 px-8 pb-16 pt-6">
        <div className="flex flex-col gap-1.5">
          <h2 id="nations-title" className="text-4xl font-bold text-slate-50">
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
            return (
              <article key={id} className="flex flex-col gap-2.5 rounded-xl border border-[#1F2A36] bg-[#0D131A]/80 p-4">
                <div className="flex items-center gap-2.5">
                  <span className="h-3.5 w-3.5 shrink-0 rotate-45" style={{ background: c.color }} />
                  <h3 className="text-lg font-semibold text-slate-50">{c.name}</h3>
                </div>
                <dl className="grid grid-cols-2 gap-x-2.5 gap-y-1.5 text-xs">
                  <Fact label="Capital" value={f.capital} />
                  <Fact label="Population" value={f.population} mono />
                  <Fact label="GDP" value={f.gdp} mono />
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
              </article>
            );
          })}
        </div>
      </section>

      <footer className="mx-auto flex w-full max-w-[1360px] flex-wrap gap-4 border-t border-[#1F2A36] px-8 pb-10 pt-6 text-xs text-slate-400">
        <span>Frontline Command — an original browser RTS.</span>
        <span className="flex-1" />
        <span>Map data: Natural Earth via world-atlas.</span>
      </footer>
    </main>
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
