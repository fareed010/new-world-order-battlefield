# pstack in this project

Follow the pstack texts below. Where they differ from this page, this page wins.

| pstack says | Here |
|---|---|
| The control skill, "verify on the matching surface" | `.claude/skills/verify/SKILL.md` |
| Which tests to run | `npm run check:for` names them from the changed files |
| `poteto-agent` for code | agent `builder`, one owner per file |
| A worker that verifies | agent `playtester` |
| Adversaries of `interrogate`, runners of `arena` | agent `breaker`, each in its own worktree |
| Another pstack skill or principle, by name | `npm run -s pstack -- NAME`; `npm run -s pstack` lists them, `claude-code` maps Cursor's names |
| Models and efforts in Cursor's spelling | leave out `model` and `effort`, unless `~/.claude/rules/pstack-models.md` has a line for the role |
| `/deslop`, **Opening a PR**, Shipping, Babysit | end with local commits on the current branch. Pushes, pull requests, merges and deploys only when the user asks |
| Ticket updates, team chat, any message to somebody | only when the user asks |
| Delegate the code | for work across several files or folders; a change of a few lines you make yourself |
| Reply style | plain, short English: what changes for the player first, then the proof |

- A correction from the user, or a mistake for the second time: `npm run -s pstack -- correct`, then a line in the rule table of `CLAUDE.md`.
- One commit per finished step, after `npm run check:all`. Stage only your own files, by name.
- The dev server on port 3100 is shared by everybody who works in the same folder; a worktree has its own, on `DEV_PORT` (see the verify skill). Stop only what you started, by its process id.
