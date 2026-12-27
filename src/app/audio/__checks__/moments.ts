/**
 * Sounds and their moment, in the real AudioEngine on a fake sound card (fakeContext.ts): what nobody hears moves nothing,
 * and what is over is silent.
 */
import { emit, net, oscillators, settle, setTime, sources } from './fakeContext';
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
  ofFile('base_under_attack')[0].onended?.();
  await new Promise((done) => setTimeout(done, 250));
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

  // The connection drops while sounds are on their way, and comes back.
  const timers: (() => void)[] = [];
  const timer = globalThis.setTimeout;
  globalThis.setTimeout = ((f: () => void) => timers.push(f)) as unknown as typeof setTimeout;
  const asked = (name: string) => net.asked.filter((f) => f.includes(name)).length;
  const back = { 'some seconds later': () => timers.splice(0).forEach((f) => f()), 'when the browser is online again': () => emit('online') };
  const lost = [['sell', 'power_down', 'down'], ['radar_online', 'money_tick', 503]] as const;
  for (const [i, [how, comeBack]] of Object.entries(back).entries()) {
    const [one, two, answer] = lost[i];
    net.answer = answer;
    await audio.load(one);
    await audio.load(two);
    await audio.load(one);
    check(asked(one) === 1, `${one} is asked for ${asked(one)} times while the connection is gone (${answer})`);
    net.answer = 'ok';
    comeBack();
    await settle();
    check((await audio.load(one)) !== null && (await audio.load(two)) !== null, `sounds lost to an answer of '${answer}' are not back ${how}`);
  }
  net.answer = 404;
  await audio.load('harvester_unload');
  net.answer = 'ok';
  emit('online');
  timers.splice(0).forEach((f) => f());
  await settle();
  check((await audio.load('harvester_unload')) === null && asked('harvester_unload') === 1, 'a file that does not exist is asked for again');
  // Music starts by itself then.
  net.answer = 'down';
  audio.setMusicScene('menu');
  await settle();
  net.answer = 'ok';
  sources.length = 0;
  timers.splice(0).forEach((f) => f());
  await settle();
  check(ofFile('menu_lobby_loop').length === 1, 'the music does not begin once the connection is back');
  globalThis.setTimeout = timer;

  // A copy of the game without the generated files: the made-up tune of a finished building sounds once, not again for the line.
  process.env.NEXT_PUBLIC_GENERATED_AUDIO = '0';
  oscillators.length = 0;
  audio.playSfx('construction_complete');
  audio.say('structure_online');
  await settle();
  check(oscillators.length === 4, `the four notes for a finished building are ${oscillators.length} without the generated files`);
}

void main().then(() => {
  console.log(`moments: ${passed} passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
});
