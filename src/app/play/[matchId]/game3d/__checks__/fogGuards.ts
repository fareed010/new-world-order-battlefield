/**
 * three declares what a scene's fog gives a shader only while the scene has fog: a shader that reads it unasked does not compile in a
 * scene without. Every such use in the render modules has to stand inside `#ifdef USE_FOG`, or in a shader that declares it itself.
 */

import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FOG = /\b(fogColor|fogDensity|fogNear|fogFar|vFogDepth)\b/;
const OWN = /\b(?:uniform|varying)\s+\w+\s+(fogColor|fogDensity|fogNear|fogFar|vFogDepth)\b/g;

/** Lines (from 1) of shader text in a source file that read the fog without asking whether there is any. */
export function unguarded(source: string): number[] {
  const out: number[] = [];
  /** For each open #if: whether what follows is there only with fog. */
  const open: boolean[] = [];
  const own = new Set<string>();
  source.split('\n').forEach((line, i) => {
    const text = line.trim();
    // A new shader begins.
    if (/= *\/\* glsl \*\/ *`/.test(line)) own.clear();
    for (const m of line.matchAll(OWN)) own.add(m[1]);
    if (/^#if/.test(text)) open.push(/^#if(def\s+|\s+defined\s*\(\s*)USE_FOG\b/.test(text));
    else if (/^#el/.test(text) && open.length) open[open.length - 1] = false;
    else if (/^#endif/.test(text)) open.pop();
    else {
      const used = FOG.exec(line);
      // In TypeScript it is a property or a key: `fogColor: {`, `a.fogColor.value`, `'fogColor'`.
      if (used && !own.has(used[1]) && !open.includes(true) && !/\.fog\w+\.value|'fog\w+'|\bfog\w+: *\{|^(\/\/|\*|\/\*)/.test(line.trim())) out.push(i + 1);
    }
  });
  return out;
}

const wrong: string[] = [];
let files = 0;
for (const e of readdirSync(ROOT, { recursive: true, encoding: 'utf8' })) {
  if (!e.endsWith('.ts') || e.includes('__checks__')) continue;
  files++;
  for (const line of unguarded(readFileSync(join(ROOT, e), 'utf8'))) wrong.push(`${e}:${line} reads the fog of a scene that may have none: put it inside #ifdef USE_FOG, as terrain/water.ts does`);
}
if (unguarded('opaque_fragment: `\n outgoingLight = mix(outgoingLight, fogColor, 0.5);\n`').length !== 1) wrong.push('the check no longer catches the shader of the hinterland that did not compile');
if (unguarded('#ifdef USE_FOG\n#ifdef FOG_EXP2\n#else\n f = fogColor;\n#endif\n#endif').length !== 0) wrong.push('the check refuses a use that is guarded');

if (wrong.length) {
  for (const w of wrong) console.error(`FAIL: ${w}`);
  process.exit(1);
}
console.log(`fog guards check passed (${files} files)`);
