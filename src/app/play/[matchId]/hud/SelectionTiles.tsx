import HardwareIcon from '@/app/components/icons/HardwareIcon';
import { hpCondition } from '../game/colors';
import type { HudSnapshot } from '../game/controller';
import { Figure, HudFact, HudLabel, Meter } from './ui';

type Selection = HudSnapshot['selection'];

const HULL_TONE = { healthy: 'ok', damaged: 'warn', critical: 'err' } as const;
/** Hull colours, as on the bars over the units. */
export const hullTone = (share: number) => HULL_TONE[hpCondition(share)];

/** From this many kinds on the tiles of the wide bar stand in columns, in as many rows as they need. */
const MANY = 7;

/**
 * What is selected, to be read in a fight without reading: a silhouette, how many, and how much hull is left. A tile
 * keeps only its own kind, so every kind has one: in more rows on the wide bar, in a row that a finger pushes on a phone.
 * One kind alone has room for its name.
 */
export default function SelectionTiles({ sel, onKeep, narrow = false }: { sel: Selection; onKeep: (typeId: string) => void; narrow?: boolean }) {
  const { types } = sel;
  const [one] = types;
  if (types.length === 1)
    return (
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <HardwareIcon id={one.icon} className={narrow ? 'h-6 w-11 shrink-0 text-[var(--text-strong)]' : 'h-7 w-14 shrink-0 text-[var(--text-strong)]'} />
        {one.count > 1 && <Figure className="text-[26px]">{one.count}</Figure>}
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-baseline gap-2">
            {one.own ? (
              <>
                <HudLabel className="shrink-0">{one.own.role}</HudLabel>
                <HudFact className="min-w-0 truncate">{one.name}</HudFact>
              </>
            ) : (
              <HudLabel className="truncate">{one.name}</HudLabel>
            )}
            {sel.rank > 0 && sel.rankName && (
              <HudFact tone="main" className="shrink-0">
                {sel.rankName}
              </HudFact>
            )}
          </span>
          <span className="mt-1 flex items-center gap-2">
            <Meter share={one.share} tone={hullTone(one.share)} className="max-w-[150px] flex-1" />
            <Figure size="s" tone={hpCondition(one.share) === 'healthy' ? undefined : hullTone(one.share)}>
              {Math.round(one.share * 100)}%
            </Figure>
          </span>
        </span>
      </div>
    );
  return (
    <div role="group" aria-label={`Selected: ${sel.label}`} className={`min-w-0 flex-1 gap-0.5 ${narrow ? 'flex overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&>button]:shrink-0' : types.length < MANY ? 'flex flex-wrap' : 'grid grid-cols-[repeat(auto-fit,minmax(56px,1fr))]'}`}>
      {types.map((t) => (
        <button key={t.id} type="button" onClick={() => onKeep(t.id)} title={`${t.count} ${t.name}: select only these`} aria-label={`${t.count} ${t.name}, ${Math.round(t.share * 100)}% hull${t.hurt ? `, ${t.hurt} nearly lost` : ''}: select only these`} className="hud-tile">
          <span className="flex items-center justify-center gap-1">
            <HardwareIcon id={t.icon} className="h-[18px] w-9 shrink-0" />
            <Figure className="text-inherit">{t.count}</Figure>
          </span>
          <Meter share={t.share} tone={hullTone(t.share)} className="h-[7px] w-full" />
          {t.hurt > 0 && <span aria-hidden className="absolute right-0 top-0 h-2.5 w-2.5 bg-[var(--err)] [clip-path:polygon(0_0,100%_0,100%_100%)]" />}
        </button>
      ))}
    </div>
  );
}
