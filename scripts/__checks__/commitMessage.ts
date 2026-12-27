/** `.githooks/commit-msg` refuses the lines Claude Code adds to a commit message, lets everything else through, the settings leave them out, and no document asks for them. */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dir = mkdtempSync(path.join(os.tmpdir(), 'commit-msg-'));
function refused(message: string): boolean {
  const file = path.join(dir, 'message');
  writeFileSync(file, message);
  return spawnSync('sh', [path.join(ROOT, '.githooks/commit-msg'), file]).status !== 0;
}
try {
  const subject = 'Skills and agents for this game that follow pstack\n\nA body.\n\n';
  assert.ok(refused(`${subject}Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>\n`), 'the line that stood in every commit until 27 December 2026');
  assert.ok(refused(`${subject}Claude-Session: https://claude.ai/code/session_x\n`));
  assert.ok(refused(`${subject}🤖 Generated with [Claude Code](https://claude.com/claude-code)\n`));
  assert.ok(!refused(subject));
  assert.ok(!refused(`${subject}Co-Authored-By: A Person <person@example.com>\n`), 'people are credited');
  assert.ok(!refused('The skills in .claude/ for Claude Code name only what exists\n'), 'the tool may be spoken of');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
const asking = execFileSync('git', ['ls-files', '-z', '--', '*.md'], { cwd: ROOT, encoding: 'utf8' })
  .split('\0')
  .filter((f) => f && existsSync(path.join(ROOT, f)) && /co-authored-by:.*(claude|anthropic)|noreply@anthropic\.com/i.test(readFileSync(path.join(ROOT, f), 'utf8')));
assert.deepEqual(asking, [], 'these documents ask for a credit line that the hook refuses');
const { attribution } = JSON.parse(readFileSync(path.join(ROOT, '.claude/settings.json'), 'utf8')) as { attribution?: { commit?: string; pr?: string } };
assert.deepEqual([attribution?.commit, attribution?.pr], ['', ''], '.claude/settings.json: "attribution" must be empty for commits and pull requests');
console.log('commit message: ok');
