import Medal from '@/app/identity/Medal';
import { MEDALS, type BattleAwards } from '@/lib/career';
import { HudFact, HudLabel, Meter } from './hud/ui';

const kills = (n: number) => `${n} driven ${n === 1 ? 'kill' : 'kills'}`;

function New() {
  return (
    <HudLabel tone="ok" className="ml-2">
      New
    </HudLabel>
  );
}

/** What this battle added to the driving record: medals, driver rank and the units driven to a kill. */
export default function ServiceAwards({ awards }: { awards: BattleAwards | null }) {
  if (!awards) return null;
  const { rank, total, units } = awards;
  const medals = MEDALS.filter((m) => awards.medals.includes(m.id));
  return (
    <section aria-label="Medals and driver rank" className="flex shrink-0 flex-col gap-1">
      {medals.length > 0 && (
        <ul className="hud-plate flex flex-wrap gap-x-8 gap-y-4">
          {medals.map((m) => (
            <li key={m.id} className="flex items-center gap-3.5">
              <Medal id={m.id} size={56} />
              <span>
                <HudLabel tone="main">Medal</HudLabel>
                <HudLabel className="block text-[26px]">{m.name}</HudLabel>
                <span className="mt-0.5 block text-[13px] text-[var(--text-muted)]">{m.how}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {awards.driven > 0 && (
        <dl className="hud-facts">
          <div>
            <dt>
              <HudLabel tone="main">Driver rank</HudLabel>
            </dt>
            <dd className="mt-1">
              <HudLabel className="text-[26px]">{rank.name}</HudLabel>
              {awards.promoted && <New />}
              {rank.next && <Meter share={total / rank.next.kills} className="my-1.5 w-full max-w-60" />}
              <HudFact className="block">{rank.next ? `${total} of ${kills(rank.next.kills)} to ${rank.next.name}` : `${kills(total)} in all`}</HudFact>
            </dd>
          </div>
          {units.slice(0, 3).map((u) => (
            <div key={u.id}>
              <dt>
                <HudLabel tone="main">{u.level.name ?? 'Unit mastery'}</HudLabel>
              </dt>
              <dd className="mt-1">
                <HudLabel className="text-[26px]">{u.name}</HudLabel>
                {u.raised && <New />}
                {u.level.next && <Meter share={u.total / u.level.next.kills} className="my-1.5 w-full max-w-60" />}
                <HudFact className="block">{u.level.next ? `${u.total} of ${kills(u.level.next.kills)} to ${u.level.next.name}` : kills(u.total)}</HudFact>
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
