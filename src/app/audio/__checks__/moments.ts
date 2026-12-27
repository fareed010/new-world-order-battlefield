/**
 * Sounds and their moment, in the real AudioEngine on a fake sound card (fakeContext.ts): what nobody hears moves nothing,
 * and what is over is silent.
 */
import { net, settle, setTime, sources } from './fakeContext';
import { getAudio } from '../engine';
import { updateBus } from '../settings';

let failures = 0;
let passed = 0;
function check(ok: boolean, what: string) {
  if (ok) passed++;
  else {
    failures++;
    console.error(`  FAIL ${what}`);
  }
}
const ofFile = (name: string) => sources.filter((s) => s.buffer?.file.includes(name));

async function main() {
  const audio = getAudio();
  updateBus('master', { muted: false });
  audio.unlock();
  const { duck, sfxDuck, worldDuck } = audio as unknown as Record<string, { gain: { value: number } }>;
  const levels = () => [duck, sfxDuck, worldDuck].map((n) => n.gain.value).join(' ');

  // The announcer.
  const open = levels();
  audio.say('base_under_attack');
  await settle();
  const spoken = levels();
  check(spoken !== open, 'nothing steps back for a line that is heard');
  updateBus('voice', { muted: true });
  check(levels() === open, `the battle stays down after the announcer is muted in the middle of a line (${levels()}, open ${open})`);
  check(ofFile('base_under_attack')[0]?.until < 1, 'a line goes on after the announcer is muted');
  for (const mute of [() => updateBus('voice', { muted: true }), () => updateBus('voice', { muted: false, volume: 0 })]) {
    mute();
    audio.say('unit_ready');
    audio.say('superweapon_ready');
    await settle();
    check(levels() === open, `the battle steps back for a line nobody hears (${levels()}, open ${open})`);
  }
  check(!net.asked.some((f) => f.includes('unit_ready')), 'a line nobody hears is fetched');
  updateBus('voice', { muted: false, volume: 0.9 });

  // The music of the end: over when the player goes to the menu, starts the next battle or just leaves, even while it is on its way.
  const ways = { menu: () => audio.setMusicScene('menu'), 'next battle': () => audio.setMusicScene('battle'), leaving: () => audio.stopAllLoops() };
  let at = 0;
  for (const [way, go] of Object.entries(ways)) {
    for (const arrived of [true, false]) {
      audio.setMusicScene('off');
      sources.length = 0;
      audio.playSting('victory_sting');
      if (arrived) await settle();
      setTime((at += 3));
      go();
      await settle();
      const [sting] = ofFile('victory_sting');
      check(arrived ? sting?.until <= at + 1.5 : !sting, `${way}: the end music ${arrived ? 'plays on' : 'begins after it was left'} (until ${sting?.until}, left at ${at})`);
    }
  }
  audio.setMusicScene('off');
  sources.length = 0;
  audio.playSting('defeat_sting');
  await settle();
  check(ofFile('defeat_sting').length === 1 && ofFile('defeat_sting')[0].until > at + 9, 'the end music is not heard to its end when the player stays');
}

void main().then(() => {
  console.log(`moments: ${passed} passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
});
