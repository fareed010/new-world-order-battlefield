# Working on this game

Read [CLAUDE.md](CLAUDE.md) first, whatever tool you are: it holds the rules of this project and what enforces each. [CONTRIBUTING.md](CONTRIBUTING.md) says how a change gets in. The three rules that cost most when broken:

- **The simulation (`src/engine`, `src/config`, `src/shared`) computes the same in every browser:** whole numbers, no `Math.random`, no clock. A change of it raises `SIM_VERSION`; a change of the messages raises `PROTOCOL_VERSION`.
- **Nothing the fog of war hides is shown, said or aimed at.**
- **Prove it:** write the check that fails without your change, and run `npm run check:all` before each commit. No credit to an AI in commits, pull requests or issues.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
