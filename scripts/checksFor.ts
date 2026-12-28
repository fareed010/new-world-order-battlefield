/**
 * Which checks a change needs beyond `npm run check:all`, which every change needs.
 *
 *   npm run check:for                      for the files that differ from the last commit
 *   npm run check:for -- --since=main      for everything since that commit
 *   npm run check:for -- server/relay.ts   for these files
 *   npm run check:for -- --run             and runs them, one after the other; the long ones are only named
 *
 * A new browser test or report gets a row here: scripts/__checks__/agentKit.ts fails until it has one.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { SOUNDS_MISSING, hasGeneratedSounds } from './sound/generated';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PLAY = String.raw`src/app/play/\[matchId\]`;

interface Need {
  /** The arguments of `npm run`; `{seed}` is a number nobody has tuned on. */
  run: string;
  when: string;
  files: RegExp;
  /** Takes many minutes, or gives numbers to judge instead of a verdict: run it deliberately. */
  long?: true;
  /** Measures sounds that are not in the public repository. */
  sounds?: true;
}
const at = (...paths: string[]) => new RegExp(`^(?:${paths.join('|')})`);

export const NEEDS: readonly Need[] = [
  { run: 'test:online3d', when: 'relay, lockstep, driving or fog', files: at('server/(?!__checks__)', 'src/shared/', 'src/engine/(LockstepLoop|Simulation|drive)', 'src/lib/relayClient', `${PLAY}/game/(known|controller|pilot|fogMemory)`, `${PLAY}/game3d/(camera/|BattleView)`) },
  { run: 'test:crisis', when: 'relay, seats, chat or the World Crisis screens', files: at('server/(?!__checks__)', 'src/shared/', 'src/lib/crisis', 'src/engine/theatre/', `${PLAY}/hud/crisis/`, `${PLAY}/game/theatre/`, `${PLAY}/game3d/crisis`) },
  { run: 'test:friends', when: 'the room, invites, chat in the room, or what follows an online battle', files: at('src/app/lobby/', 'src/app/join/', 'src/app/identity/', 'src/app/toasts/', 'src/lib/(invite|quickPlay|relayClient)', `${PLAY}/(GameCanvas|PlayClient|ResultsOverlay)`) },
  { run: 'test:live', when: 'how the site and the relay are deployed; after the deploy, as it plays on the public site', files: at('vercel\\.json', '\\.vercelignore', 'fly\\.toml', 'Dockerfile', 'scripts/live'), long: true },
  { run: 'test:corners', when: 'how a match starts, ends or falls back to 2D, or where buttons stand', files: at(`${PLAY}/(GameCanvas|PlayClient|ResultsOverlay|Finale|useBattleWorld|useEarthLanding|FieldOrders)`, `${PLAY}/(hud|loading)/`, `${PLAY}/game/(renderer|theatre2d|graphics)`, `${PLAY}/game3d/(World3D|webgl|warmup|pacing)`, 'src/app/arsenal/roles') },
  { run: 'test:menus', when: 'a menu, its buttons, its sounds, the machines in its picture, or the loading screen', files: at('src/app/menu/', 'src/app/.hub./', 'src/app/lobby/', 'src/app/earth/stage', 'src/app/globals', 'src/lib/battleBrief', `${PLAY}/loading/`, `${PLAY}/game3d/units/models/`) },
  { run: 'test:sound', when: 'the sound of a battle', files: at('src/app/audio/', `${PLAY}/game/matchAudio`, `${PLAY}/game3d/soundstage`), sounds: true },
  { run: 'test:war-sound', when: 'the sound of a World Crisis', files: at('src/app/audio/', `${PLAY}/game3d/crisisSound`), sounds: true },
  { run: 'build', when: 'pages, styles or the build', files: at('src/app/', 'src/lib/', 'next\\.config', 'package(-lock)?\\.json', 'tsconfig') },
  { run: 'test:fight', when: 'how a battle looks from above', files: at(`${PLAY}/game3d/(units|terrain|structures|sky|fx)/`, `${PLAY}/game3d/(commandCamera|drawnScale|outputPass|scenePass|sunShade)`), long: true },
  { run: 'test:long', when: 'what is drawn, or the pacing of it', files: at(`${PLAY}/game3d/(units|terrain|structures|sky|fx|globe)/`, `${PLAY}/game3d/(pacing|World3D|scenePass|outputPass|warmup)`), long: true },
  { run: 'test:soak', when: 'the 3D view, the results or anything that lives as long as a match', files: at(`${PLAY}/game3d/(World3D|BattleView|warmup)`, `${PLAY}/(ResultsOverlay|GameCanvas)`), long: true },
  { run: 'test:play', when: 'the rules of a fight, or an AI level', files: at('src/config/(ai|bigFights|finalRules|driving)\\.ts', 'src/engine/drive'), long: true },
  { run: 'balance', when: 'nations, units, or the AI', files: at('src/config/(ai|countries|units|structures|bigFights|finalRules|veterancy|supportPowers)\\.ts', 'src/engine/ai/(?!cabinet/)'), long: true },
  { run: 'fights', when: 'the rules of a fight', files: at('src/config/(bigFights|finalRules|driving)\\.ts'), long: true },
  { run: 'standin', when: 'campaign, or what Field orders say', files: at('src/config/campaign\\.ts', 'src/config/leadUnits\\.ts', `${PLAY}/FieldOrders`, `${PLAY}/game/(armyAdvice|assault|attackPower|hudText|sideAim|wayOut|selfDrive|squad|rideChoice)`), long: true },
  { run: 'crisis -- --matches=200 --seed={seed} --check', when: 'World Crisis rules or its bots', files: at('src/config/theatre/', 'src/engine/theatre/', 'src/engine/ai/cabinet/'), long: true },
];

export const needsOf = (files: readonly string[]) => NEEDS.filter((n) => files.some((f) => !f.includes('/__checks__/') && n.files.test(f)));

function changed(since: string): string[] {
  const git = (...args: string[]) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).split('\0').filter(Boolean);
  return [...git('diff', '--name-only', '-z', since), ...git('ls-files', '--others', '--exclude-standard', '-z')];
}

function main(args: string[]): void {
  const named = args.filter((a) => !a.startsWith('--')).map((f) => path.relative(ROOT, path.resolve(f)));
  const since = args.find((a) => a.startsWith('--since='))?.slice(8) ?? 'HEAD';
  const files = named.length > 0 ? named : changed(since);
  if (files.length === 0) return console.log('nothing has changed');
  const needs = needsOf(files).map((n) => ({ ...n, run: n.run.replace('{seed}', String(Date.now() % 1_000_000)) }));
  const mute = !hasGeneratedSounds(ROOT);
  console.log(`${files.length} files. Always: npm run check:all`);
  for (const n of needs) console.log(n.sounds && mute ? `not here  npm run ${n.run}: ${SOUNDS_MISSING}` : `${n.long ? 'long  ' : 'needed'}  npm run ${n.run}   (${n.when})`);
  if (files.some((f) => /^src\/app\/.*\.(tsx|css|ts)$/.test(f))) console.log("look    npm run shot -- '<page>' out.png   (a page or the picture may have changed: .claude/skills/verify/SKILL.md)");
  if (!args.includes('--run')) return;
  let failed = 0;
  for (const run of ['check:all', ...needs.filter((n) => !n.long && !(n.sounds && mute)).map((n) => n.run)]) {
    const start = Date.now();
    const { status } = spawnSync('npm', ['run', '-s', ...run.split(' ')], { cwd: ROOT, stdio: 'inherit' });
    console.log(`${status === 0 ? 'PASS' : 'FAIL'} ${run} (${Math.round((Date.now() - start) / 1000)} s)`);
    if (status !== 0) failed++;
  }
  for (const n of needs) if (n.long) console.log(`NOT RUN ${n.run}: long, run it if the change is about ${n.when}`);
  process.exitCode = failed > 0 ? 1 : 0;
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main(process.argv.slice(2));
