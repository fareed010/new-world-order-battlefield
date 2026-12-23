'use client';

import { CAMO_TONES } from '@/app/components/slotColors';
import { EMBLEM_DEVICES, EMBLEM_FRAMES, saveProfile, type EmblemDevice, type EmblemFrame } from '@/lib/profile';
import { EMBLEM_SPRITES, emblemParts } from '@/lib/emblem';
import { Choice, Order } from '@/app/menu/controls';
import CallSignInput from './CallSignInput';
import Insignia from './Insignia';
import { useProfile } from './useProfile';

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

const NO_PARTS = { frame: undefined, device: undefined, tone: undefined, sprite: undefined };

/** The parts of the insignia (docs/player-flows.md 6.4), each shown at once in the mark above. */
export default function InsigniaEditor() {
  const profile = useProfile();
  const { seed } = profile.emblem;
  const p = emblemParts(profile.callSign, profile.emblem);
  return (
    <>
      <div className="flex items-center gap-5">
        <span className="menu-badge">
          <Insignia callSign={profile.callSign} emblem={profile.emblem} size={128} />
        </span>
        <div className="min-w-0 flex-1">
          <CallSignInput value={profile.callSign} onCommit={(callSign) => saveProfile({ callSign })} />
        </div>
      </div>
      <div className="menu-options">
        <Choice<EmblemFrame> label="Frame" value={p.frame} onChange={(frame) => saveProfile({ emblem: { frame } })} options={EMBLEM_FRAMES.map((value) => ({ value, label: FRAME_LABEL[value] }))} />
        <Choice<EmblemDevice> label="Device" value={p.device} onChange={(device) => saveProfile({ emblem: { device } })} options={EMBLEM_DEVICES.map((value) => ({ value, label: DEVICE_LABEL[value] }))} />
        <Choice<number> label="Colour" value={p.tone} onChange={(tone) => saveProfile({ emblem: { tone } })} options={CAMO_TONES.map((_, value) => ({ value, label: `${value + 1} of ${CAMO_TONES.length}` }))} />
        <Choice<string>
          label="Machine"
          value={p.sprite ?? 'none'}
          onChange={(v) => saveProfile({ emblem: { sprite: v === 'none' ? null : v } })}
          options={['none', ...EMBLEM_SPRITES].map((value) => ({ value, label: SPRITE_LABEL[value] ?? value }))}
        />
        <Order label="Draw another" onClick={() => saveProfile({ emblem: { seed: seed + 1, ...NO_PARTS } })} />
        <Order label="Standard mark" note="The one that other players see beside your call sign" onClick={() => saveProfile({ emblem: { seed: 0, ...NO_PARTS } })} />
      </div>
    </>
  );
}
