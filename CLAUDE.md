# Project Overview

A web-based multiplayer Real-Time Strategy (RTS) game inspired by Command & Conquer, featuring a pre-game country selection system that modifies tech trees, passive bonuses, and unique units.

# Tech Stack & Deployment Architecture

- **Frontend & UI:** Next.js (App Router), TypeScript, Tailwind CSS. Hosted on Vercel.
- **Game Rendering:** three.js (WebGL2): a real 3D Earth with command, third-person and first-person views, in `/src/app/play/[matchId]/game3d`. The 2D canvas renderer (`game/renderer.ts`) is the fallback for browsers without WebGL2. Must be dynamically imported with `{ ssr: false }`. Rules for 3D work: `docs/loops/00-contract.md`.
- **Multiplayer Relay Server:** Standalone Node.js WebSocket server (`ws`) in `/server` (deployed separately from Vercel on Fly.io/Railway).
- **Networking Model:** Deterministic Lockstep. Clients only transmit player commands (e.g., `MOVE`, `BUILD`, `ATTACK`) stamped with a simulation tick, never raw unit coordinates.

# Strict Architectural Rules

1. **Decouple Engine from React:** Everything inside `/src/engine` MUST be pure TypeScript. NEVER import `react` or Next.js modules inside `/src/engine`.
2. **No Game Loop in React State:** NEVER store unit positions, health, or tick counters in `useState` or `useReducer`. React is strictly for the pre-game lobby, country selection UI, and throttled HUD overlays (e.g., updating cash/power every 250ms).
3. **Deterministic Math Only:** Inside `/src/engine`, never use `Math.random()` or native floating-point physics that can desync across browsers. Use a seeded PRNG (e.g., Mulberry32) initialized with the match seed, and use integer/fixed-point grid coordinates.
4. **Data-Driven Countries:** Country stats, unique units, and passive modifiers must live in `/src/config/countries.ts`. Never hardcode country names in `if/else` statements inside the simulation loop.

# Directory Structure

- `/src/app` - Next.js pages (`/lobby`, `/play/[matchId]`) and HUD components.
- `/src/app/play/[matchId]/game3d` - 3D world modules (terrain, units, structures, effects, sky, globe, camera). They draw the simulation and never feed values back into it.
- `/src/engine` - Pure TS deterministic simulation, pathfinding, and command queue.
- `/src/config` - Country definitions, unit stats, and building blueprints.
- `/src/shared` - Shared TypeScript interfaces for WebSocket command payloads (used by both frontend and `/server`).
- `/server` - Standalone Node.js WebSocket server for room matchmaking, country locking, and tick synchronization.

# Commands

- `npm run dev` - Starts Next.js frontend
- `npm run server` - Starts standalone WebSocket server (via `tsx watch server/index.ts`)
- `npm run typecheck` - Run `tsc --noEmit` across both frontend and server before finishing any task.
- `npm run check:all` - Typecheck, lint, engine and relay checks in parallel (about a minute). Run before every commit.
- `npm run check:commit` - Typechecks what is staged, by itself. Runs before every commit (`.githooks/pre-commit`, set up by `npm install`).

# How to work here

Work follows pstack. Start with the skill that fits, before the first edit: `fix`, `feature`, `faster`, `balance`, or `work` for everything else. `verify` proves it before each commit, and `break-it` attacks it. Agents: `builder` writes, `playtester` plays, `breaker` attacks. They live in `.claude/`; `npm run check:for` names the tests a change needs.

# Rules and what enforces them

A rule that nothing enforces gets broken. When a mistake comes back, or somebody corrects you: fix it, then make it impossible (architecture, then types, then lint or a check, then a test), prove the new check on the old mistake, and add a line here. Take a line out once its mistake cannot happen.

| Rule | Enforced by |
|---|---|
| A commit compiles by itself: stage exactly your own change | `scripts/checkCommit.ts` before every commit; `.github/workflows/check.yml` on every push |
| No `Co-Authored-By` or other credit to an AI in a commit, pull request or issue, whatever the tool's default says | `.githooks/commit-msg`; `attribution` in `.claude/settings.json`; `scripts/__checks__/commitMessage.ts`. Issues: judge it yourself |
| Every check runs: put it in a `__checks__` folder, keep no list | `scripts/checkList.ts` finds them |
| Nothing the relay knows about a person stays on his seat for the next | `server/seatBook.ts` clears it; types and ESLint refuse a plain Map or Set of seats in `Room` |
| Nothing a client sends is trusted: look at a field before using it | `server/inbound.ts`: every field is `unknown`; junk in every field: `server/__checks__/crisisAbuse.ts`, case 24 |
| Nothing the fog hides is shown, said or aimed at: `ownEntities`, `seenEntities` | ESLint `frontline/known-entities` (`tools/eslintRules.mjs`); old reads are counted in `eslint-suppressions.json` and may only get fewer |
| The simulation is the same everywhere: no `Math.random`, no rounding that differs, no clock, no page, no nation by name | ESLint for `src/engine`, `src/shared`, `src/config` (`eslint.config.mjs`); `src/engine/__checks__/determinism.ts` |
| The real conflict is named only in `src/lib/realCrisis.ts`: each line with its source, the day it was checked, no politicians, no operation names | `src/engine/__checks__/tone.ts`, `scripts/checkDocs.ts`; `npm run preflight` warns after 30 days |
| Crimea, Donbas, Taiwan and Western Sahara wear no nation's colour on the globe | `src/app/home/__checks__/homeGlobe.ts` |
| Every battle is made with the same rules: spread `...NEW_BATTLE` from `src/config/countries.ts` into its config | ESLint `frontline/new-battle` (`tools/eslintRules.mjs`) |
| A 3D module imports three, its own folder and the shared files, never another module | `src/app/play/[matchId]/game3d/__checks__/imports.ts` |
| A change of the simulation or the messages raises `SIM_VERSION` or `PROTOCOL_VERSION` | The golden baseline and the content hash in `determinism.ts`; `scripts/releaseChecks.ts` |
| What a deployed file imports is deployed too: nothing from a folder in `.vercelignore` | `scripts/__checks__/deployFiles.ts` |
| A new page, browser test or report gets its place in the skills, and they name only what exists | `scripts/__checks__/agentKit.ts` |
| No exception to these ESLint rules without a reason, an end date and a person's approval, on the line itself: `-- reason; until 2027-01-31, approved by NAME` | `scripts/__checks__/ruleTable.ts` |
| No unit positions, health or ticks in React state | Nothing yet: judge it yourself |
