/** Look speed and inverted look (npm run test:relay): what they do to a turn, that junk in storage is not believed, and that every hand that turns the view goes through them. */
import { readFileSync } from 'node:fs';
import path from 'node:path';

const stored = new Map<string, string>();
const g = globalThis as unknown as Record<string, unknown>;
g.window = { localStorage: { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => stored.set(k, v), removeItem: (k: string) => stored.delete(k) }, addEventListener() {} };

let failures = 0;
function eq(got: unknown, want: unknown, what: string): void {
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  failures++;
  console.error(`FAIL: ${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
}

async function main(): Promise<void> {
  stored.set('rts.lookSpeed', '-40000');
  stored.set('rts.invertLook', '"yes"');
  const { invertLook, lookBy, lookSpeed } = await import('../lookSettings');
  eq(lookBy(2, 1), [2, 1], 'junk in storage: the usual look');
  lookSpeed.set(50);
  eq(lookBy(2, 1), [1, 0.5], 'half the speed');
  invertLook.set(true);
  eq(lookBy(2, 1), [1, -0.5], 'inverted: up is down, and left is still left');

  const src = readFileSync(path.join(__dirname, '../../app/play/[matchId]/game/viewControl.ts'), 'utf8');
  // One function turns what is ridden, be it a unit or a drone, and it asks the settings.
  eq([...src.matchAll(/this\.turnLook\(/g)].length, 3, 'mouse, finger and stick turn the view');
  const at = src.indexOf('  private turnLook(');
  const body = src.slice(at, src.indexOf('\n  }\n', at));
  eq(/const by = lookBy\(yaw, pitch\);/.test(body), true, 'turnLook asks the look settings');
  eq([...body.matchAll(/\bturn\((.*?)[,)]/g)].map((m) => m[1]).filter((t) => t !== 'by[0]' && t !== '...by'), [], 'a turn in turnLook without the look settings');
  eq([...src.replace(body, '').matchAll(/\bp\.turn\(.*/g)].map((m) => m[0]), [], 'a hand that turns the view without the look settings');

  if (failures) process.exit(1);
  console.log('lookSettings: ok');
}
void main();
