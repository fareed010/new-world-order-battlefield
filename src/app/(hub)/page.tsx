import Link from 'next/link';
import { COUNTRY_IDS, getCountry, isPlayableCountryId } from '@/config/countries';
import { COUNTRY_FACTS, FACTS_SOURCES, HOME_NATION_ORDER, formatGdp } from '@/config/countryFacts';
import { WarToday } from '../home/HomeLive';
import { partnerSkirmishHref } from '@/lib/skirmish';
import BattlePlan from '../home/BattlePlan';
import CampaignBriefing from '../home/CampaignBriefing';
import ContinueCard from '../home/ContinueCard';
import DailyOperation from '../home/DailyOperation';
import GlobePicker from '../home/GlobePicker';
import MoreWays from '../home/MoreWays';
import NationDossier from '../home/NationDossier';
import NationRow from '../home/NationRow';
import OpenMatchesStrip from '../home/OpenMatchesStrip';
import PlayActions from '../home/PlayActions';
import NationEmblem from '../components/NationEmblem';
import MenuMusic from '../audio/MenuMusic';

export default function Home() {
  // Homepage order (backlog M5.3, HOME_NATION_ORDER): the five superpowers, then the partners, each
  // group in its own grid.
  const nations = HOME_NATION_ORDER.filter((id) => (COUNTRY_IDS as readonly string[]).includes(id));
  const playableNations = nations.filter((id) => isPlayableCountryId(id));
  const partnerNations = nations.filter((id) => !isPlayableCountryId(id));
  return (
    <div className="flex flex-1 flex-col">
      <MenuMusic />
      {/* The first screen (docs/player-flows.md 6.1): pick a nation and a battlefield on the globe or in the row, press one of
          two buttons. Phones stack globe, row and nation, with the buttons docked above the tab bar. */}
      <div className="relative isolate">
      {/* Between the panels the pointer reaches the Earth behind them. */}
      <section className="pointer-events-none mx-auto grid w-full max-w-[1360px] grid-cols-1 gap-x-10 gap-y-4 px-4 pt-3 beside:min-h-[calc(100dvh-56px)] short:beside:min-h-0 beside:grid-cols-2 lg:grid-cols-[440px_minmax(0,1fr)] beside:grid-rows-[minmax(320px,1fr)_auto_auto] beside:px-8 beside:py-6 short:beside:grid-rows-[clamp(110px,calc(100dvh-236px),200px)_auto_1fr] short:beside:gap-x-6 short:beside:gap-y-2 short:beside:px-4 short:beside:py-3">
        <h1 className="sr-only">Frontline Command: choose a nation and play</h1>
        <GlobePicker className="h-[232px] beside:col-start-2 beside:row-start-1 beside:h-auto" />
        <NationRow className="pointer-events-auto beside:col-start-2 beside:row-start-2" />
        <div className="pointer-events-none flex flex-col gap-5 [&>*]:pointer-events-auto beside:col-start-1 beside:row-span-3 beside:row-start-1 lg:pt-[7vh] short:pt-0">
          <ContinueCard />
          <CampaignBriefing>
            <NationDossier />
            <BattlePlan />
            <PlayActions />
          </CampaignBriefing>
          <OpenMatchesStrip />
          <MoreWays />
        </div>
        <DailyOperation className="pointer-events-auto beside:col-start-2 beside:row-start-3 short:self-start" />
      </section>
      </div>
      <WarToday />

      <section id="nations" aria-labelledby="nations-title" className="mx-auto flex w-full max-w-[1360px] flex-col gap-5 px-4 pb-16 pt-6 md:px-8">
        <div className="flex flex-col gap-1.5">
          <h2 id="nations-title" className="text-3xl font-bold text-slate-50">
            Real nations. Real-world strengths.
          </h2>
          <p className="max-w-[760px] text-[15px] leading-relaxed text-slate-300">
            Each nation&apos;s traits come from its real geography, economy and industry. Figures: {FACTS_SOURCES}.
          </p>
        </div>
        {/* Polish loop 59: the five nations you command in one grid, the AI partners in their own below
            (one mixed grid put Iran in a row of partner cards and left Australia alone on a third). */}
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {playableNations.map((id) => (
            <NationCard key={id} id={id} />
          ))}
        </div>
        {partnerNations.length > 0 && (
          <>
            <div className="mt-4 flex flex-col gap-1">
              <h3 className="text-xl font-semibold text-slate-100">AI partners: fight beside you in skirmish</h3>
              {/* Visible, not only in a title tooltip (polish loop 37: touch and keyboard never saw it). */}
              <p className="text-[13px] leading-snug text-slate-400">Fight beside one from its card, or add one with + Partner nation in a skirmish. Not yet nations you command.</p>
            </div>
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
              {partnerNations.map((id) => (
                <NationCard key={id} id={id} />
              ))}
            </div>
          </>
        )}
      </section>

      <footer className="mx-auto flex w-full max-w-[1360px] flex-wrap gap-4 border-t border-[#1F2A36] px-4 pb-10 pt-6 text-xs max-md:pb-32 text-slate-400 md:px-8">
        <span>Frontline Command — an original browser RTS.</span>
        <span className="flex-1" />
        <span>Map data: Natural Earth via world-atlas.</span>
      </footer>
    </div>
  );
}

function NationCard({ id }: { id: (typeof HOME_NATION_ORDER)[number] }) {
  const c = getCountry(id);
  const f = COUNTRY_FACTS[id];
  const unique = c.exclusiveUnits[0]?.name;
  const playable = isPlayableCountryId(id);
  const body = (
    <>
      <div className="flex items-center gap-2.5">
        <NationEmblem nation={id} size={22} />
        <h3 id={`nation-${id}`} className="text-lg font-semibold leading-tight text-slate-50">
          {c.name}
        </h3>
      </div>
      <dl className="grid grid-cols-2 gap-x-2.5 gap-y-1.5 text-xs">
        <Fact label="Capital" value={f.capital} />
        <Fact label="Population" value={f.population} mono />
        {/* Every card has a GDP cell (playtest 6: an empty slot looked broken). A nation without a
            sourced figure would show "N/A" (formatGdp), as docs/country-facts.md specifies. */}
        <Fact label="GDP" value={formatGdp(f.gdp)} mono />
        <Fact label="Land" value={f.landArea} mono />
      </dl>
      <p className="text-xs leading-relaxed text-slate-300">{f.terrain}</p>
      <div className="flex flex-col gap-1.5 border-t border-[#1F2A36] pt-2">
        <span className="text-[10px] uppercase tracking-[0.14em] text-slate-400">In game</span>
        <span className="text-[13px] font-semibold text-slate-100">
          {c.passives.map((p) => p.name).join(' · ')}
          {unique ? ` · ${unique}` : ''}
        </span>
        <span className="text-xs leading-snug text-slate-400">Grounded in: {f.groundedIn}</span>
      </div>
      {/* Polish loop 67: the chip sat beside the title, so 'United States' and 'United Kingdom' wrapped and
          their rows started lower than the other cards'. In the footer row the title keeps one line. */}
      <div className="flex items-end justify-end">
        {playable ? (
          // Stretched link: the whole card stays clickable, and the facts below stay readable to screen readers.
          <Link
            href={`/skirmish?country=${id}`}
            // The whole card is the tap target (::after); the chip itself is also 40px tall so it reads
            // as a button and passes a touch-size audit on its own (playtest 8: 52x15).
            className="ml-auto inline-flex min-h-10 items-center rounded-sm border border-[var(--accent)]/50 px-3 font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--accent)] outline-none after:absolute after:inset-0 after:content-['']"
          >
            Play<span className="sr-only"> {c.name}</span> →
          </Link>
        ) : (
          // Polish loop 68: a partner card was a dead end ('AI partner' chip); it now opens a skirmish
          // with that partner beside you (stretched link, like the playable cards). The dashed frame
          // still sets partners apart.
          <Link
            href={partnerSkirmishHref(id)}
            className="ml-auto inline-flex min-h-10 items-center rounded-sm border border-slate-500 px-3 font-mono text-[10px] uppercase tracking-[0.14em] text-slate-200 outline-none after:absolute after:inset-0 after:content-['']"
          >
            Fight beside<span className="sr-only"> {c.name}</span> →
          </Link>
        )}
      </div>
    </>
  );
  // Polish loop 67: subgrid rows (header / facts / terrain / in game / footer) line up across a grid
  // row, so every card's facts and IN GAME divider sit at the same height.
  const card = 'relative row-span-5 grid grid-rows-subgrid gap-2.5 rounded-sm border border-[#1F2A36] bg-[#0D131A]/80 p-4';
  return (
    <article
      key={id}
      aria-labelledby={`nation-${id}`}
      className={
        playable
          ? `${card} transition-colors hover:border-[var(--accent)] has-[a:focus-visible]:border-[var(--accent)] has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-[var(--accent)]`
          : // Dashed frame, not opacity: dimming the whole card took its small text below 4.5:1 (playtest 3).
            `${card} border-dashed transition-colors hover:border-slate-400 has-[a:focus-visible]:border-slate-300 has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-slate-300`
      }
    >
      {body}
    </article>
  );
}

function Fact({ label, value, mono, className }: { label: string; value: string; mono?: boolean; className?: string }) {
  return (
    <div className={className}>
      <dt className="text-slate-400">{label}</dt>
      <dd className={mono ? 'font-mono text-slate-100' : 'text-slate-100'}>{value}</dd>
    </div>
  );
}
