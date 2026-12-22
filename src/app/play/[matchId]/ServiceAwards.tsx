import Medal from '@/app/identity/Medal';
import { MEDALS, type BattleAwards } from '@/lib/career';

const kills = (n: number) => `${n} driven ${n === 1 ? 'kill' : 'kills'}`;

function New() {
  return <span className="ml-2 border border-[#f2b544]/60 px-1 text-[11px] font-normal text-[#f2b544]">New</span>;
}

/** What this battle added to the driving record: medals, driver rank and the units driven to a kill. */
export default function ServiceAwards({ awards }: { awards: BattleAwards | null }) {
  if (!awards) return null;
  const { rank, total, units } = awards;
  const medals = MEDALS.filter((m) => awards.medals.includes(m.id));
  return (
    <section aria-label="Medals and driver rank" className="mt-4 border border-[#1f2a36] bg-[#0f171f]">
      {medals.length > 0 && (
        <ul className="flex flex-wrap gap-x-6 gap-y-3 px-3.5 py-3">
          {medals.map((m) => (
            <li key={m.id} className="flex items-center gap-3">
              <Medal id={m.id} size={32} />
              <span>
                <span className="block text-sm font-bold text-[#f4f7fb]">{m.name}</span>
                <span className="block text-xs text-[#9fb0c0]">{m.how}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {awards.driven > 0 && (
        <dl className={`grid gap-x-6 gap-y-2 px-3.5 py-3 text-xs sm:grid-cols-2 ${medals.length ? 'border-t border-[#1f2a36]' : ''}`}>
          <div>
            <dt className="text-[#8c9baa]">Driver rank</dt>
            <dd className="mt-0.5 text-sm font-bold text-[#f4f7fb]">
              {rank.name}
              {awards.promoted && <New />}
            </dd>
            <dd className="mt-0.5 text-[#9fb0c0]">{rank.next ? `${total} of ${kills(rank.next.kills)} to ${rank.next.name}` : `${kills(total)} in all`}</dd>
          </div>
          <div>
            <dt className="text-[#8c9baa]">Unit mastery</dt>
            {units.slice(0, 3).map((u) => (
              <dd key={u.id} className="mt-0.5 text-[#9fb0c0]">
                <span className="text-sm font-bold text-[#f4f7fb]">{u.name}</span>
                {u.level.name && ` · ${u.level.name}`}
                {u.raised && <New />}
                <span className="block">{u.level.next ? `${u.total} of ${kills(u.level.next.kills)} to ${u.level.next.name}` : kills(u.total)}</span>
              </dd>
            ))}
          </div>
        </dl>
      )}
    </section>
  );
}
