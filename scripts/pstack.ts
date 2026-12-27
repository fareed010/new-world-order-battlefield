/**
 * Prints the live text of pstack's skills and playbooks, with this project's own page first: `npm run -s pstack -- bug-fix`.
 *
 *   npm run pstack                              what there is
 *   npm run -s pstack -- poteto-mode bug-fix    those texts, one after the other
 *
 * pstack hides its skills from Claude (only a person may start them), and its folder moves with every version. The project's
 * skills and agents in .claude/ read them through here. A missing plugin is said in the text and is not an error, as an
 * error would keep the skill that asks from loading.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** pstack's folder as Claude Code installed it, or null. */
export function pstackFolder(): string | null {
  const list = path.join(process.env.CLAUDE_CONFIG_DIR ?? path.join(os.homedir(), '.claude'), 'plugins', 'installed_plugins.json');
  if (!existsSync(list)) return null;
  const { plugins } = JSON.parse(readFileSync(list, 'utf8')) as { plugins?: Record<string, { installPath: string }[]> };
  const found = Object.entries(plugins ?? {}).filter(([name]) => name.startsWith('pstack@')).flatMap(([, copies]) => copies);
  return found.map((c) => c.installPath).filter((p) => existsSync(path.join(p, 'skills'))).at(-1) ?? null;
}

/** Every name that can be asked for, and its file. */
export function pstackTexts(folder: string): Map<string, string> {
  const texts = new Map<string, string>();
  const mode = path.join(folder, 'skills', 'poteto-mode');
  for (const f of readdirSync(path.join(mode, 'playbooks'))) texts.set(path.basename(f, '.md'), path.join(mode, 'playbooks', f));
  for (const name of readdirSync(path.join(folder, 'skills'))) {
    const file = path.join(folder, 'skills', name, 'SKILL.md');
    if (existsSync(file)) texts.set(name, file);
  }
  texts.set('worker', path.join(mode, 'worker.md'));
  texts.set('claude-code', path.join(folder, 'docs', 'harness', 'claude-code.md'));
  return texts;
}

function main(names: string[]): void {
  const folder = pstackFolder();
  if (names.length > 0) console.log(readFileSync(path.join(ROOT, '.claude', 'pstack', 'project.md'), 'utf8'));
  if (folder === null) {
    console.log('pstack is not installed here. Go on with the page above, and tell the user: /plugin install pstack@cursor-plugins');
    return;
  }
  const texts = pstackTexts(folder);
  if (names.length === 0) {
    console.log(`${folder}\n${[...texts.keys()].join('\n')}`);
    return;
  }
  for (const name of names) {
    const file = texts.get(name);
    console.log(file ? `\n===== pstack: ${name} (${file}) =====\n${readFileSync(file, 'utf8')}` : `\n===== pstack has no "${name}"; it has: ${[...texts.keys()].join(', ')} =====`);
  }
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main(process.argv.slice(2));
