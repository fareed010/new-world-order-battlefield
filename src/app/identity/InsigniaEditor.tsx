'use client';

import { CAMO_TONES } from '@/app/components/slotColors';
import { EMBLEM_DEVICES, EMBLEM_FRAMES, saveProfile, type EmblemDevice, type EmblemFrame } from '@/lib/profile';
import { EMBLEM_SPRITES, emblemParts } from '@/lib/emblem';
import Segmented from '@/app/lobby/ui/Segmented';
import Insignia from './Insignia';
import { useProfile } from './useProfile';

function Labeled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">{label}</span>
      {children}
    </div>
  );
}

const FRAME_LABEL: Record<EmblemFrame, string> = { diamond: 'Diamond', shield: 'Shield', roundel: 'Roundel', plate: 'Plate' };
const DEVICE_LABEL: Record<EmblemDevice, string> = {
  chevron1: '1 chevron',
  chevron2: '2 chevrons',
  chevron3: '3 chevrons',
  star: 'Star',
  wings: 'Wings',
  rifles: 'Rifles',
};
const SPRITE_LABEL: Record<string, string> = {
  none: 'None',
  rifleman: 'Rifleman',
  rocket_trooper: 'Rocket',
  light_tank: 'Light tank',
  heavy_tank: 'Heavy tank',
  artillery: 'Artillery',
  recon_buggy: 'Recon',
  attack_helicopter: 'Helicopter',
  destroyer: 'Destroyer',
};

/** Part pickers with a live preview (docs/player-flows.md 6.4). Regenerate re-rolls the unset parts. */
export default function InsigniaEditor() {
  const profile = useProfile();
  const p = emblemParts(profile.callSign, profile.emblem);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-4">
        <span className="bf-ticks flex h-[136px] w-[136px] items-center justify-center rounded-sm border border-[var(--line)] bg-[var(--panel-solid)]">
          <Insignia callSign={profile.callSign} emblem={profile.emblem} size={128} />
        </span>
        <div className="flex flex-col gap-2">
          <p className="font-mono text-[13px] font-semibold uppercase tracking-[0.12em] text-[var(--text-strong)]">{profile.callSign}</p>
          <p className="text-xs text-[var(--text-muted)]">Only you see your custom insignia. Others see the standard mark for your call sign.</p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => saveProfile({ emblem: { seed: profile.emblem.seed + 1, frame: undefined, device: undefined, tone: undefined, sprite: undefined } })}
              className="min-h-[44px] rounded-sm border border-[var(--accent)] px-3 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--accent)] hover:bg-[rgba(45,212,191,0.08)]"
            >
              Regenerate
            </button>
            <button
              type="button"
              onClick={() => saveProfile({ emblem: { seed: 0, frame: undefined, device: undefined, tone: undefined, sprite: undefined } })}
              className="min-h-[44px] rounded-sm px-3 font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--text-muted)] hover:text-[var(--text-strong)]"
            >
              Standard
            </button>
          </div>
        </div>
      </div>
      <Labeled label="Frame">
        <Segmented<EmblemFrame>
          label="Frame"
          size="sm"
          value={p.frame}
          onChange={(frame) => saveProfile({ emblem: { frame } })}
          options={EMBLEM_FRAMES.map((f) => ({ value: f, label: FRAME_LABEL[f] }))}
        />
      </Labeled>
      <Labeled label="Device">
        <Segmented<EmblemDevice>
          label="Device"
          size="sm"
          value={p.device}
          onChange={(device) => saveProfile({ emblem: { device } })}
          options={EMBLEM_DEVICES.map((d) => ({ value: d, label: DEVICE_LABEL[d] }))}
        />
      </Labeled>
      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">Tone</legend>
        {/* One even row of swatches at any width (a wrapped 8th swatch sat alone on its own line). */}
        <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${CAMO_TONES.length}, minmax(0, 2.75rem))` }}>
          {CAMO_TONES.map((c, i) => (
            <button
              key={c}
              type="button"
              aria-pressed={p.tone === i}
              aria-label={`Tone ${i + 1}`}
              onClick={() => saveProfile({ emblem: { tone: i } })}
              className={`h-11 w-full rounded-sm border ${p.tone === i ? 'border-[var(--accent)]' : 'border-[var(--line-strong)]'}`}
            >
              <span aria-hidden className="m-auto block h-5 w-5" style={{ background: c }} />
            </button>
          ))}
        </div>
      </fieldset>
      <Labeled label="Silhouette">
        <Segmented<string>
          label="Silhouette"
          size="sm"
          value={p.sprite ?? 'none'}
          onChange={(v) => saveProfile({ emblem: { sprite: v === 'none' ? null : v } })}
          options={['none', ...EMBLEM_SPRITES].map((s) => ({ value: s, label: SPRITE_LABEL[s] ?? s }))}
        />
      </Labeled>
    </div>
  );
}
