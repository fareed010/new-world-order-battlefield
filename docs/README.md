# Documentation index

Every document in this folder, what it is for, and whether it describes the game as it is or a plan.
`npm run docs:check` (also part of `npm run test:relay`) checks that every file here is listed below and that
relative links resolve.

## For players

| Document | Status | Contents |
|---|---|---|
| [player-guide.md](player-guide.md) | Current | How to start a match, the first ten minutes, the four views, World Crisis and its eight chairs, the five nations with a plan for each, partners, roles, diplomacy and alliance modes, AI difficulties, maps, winning and the remnant surrender rule, sound defaults, controls. |

## For developers

| Document | Status | Contents |
|---|---|---|
| [developer-guide.md](developer-guide.md) | Current | Architecture, the 3D battlefield, World Crisis, determinism rules, versioning (SIM_VERSION, content hash, protocol, feed schema), match settings and old matches, Field orders and the driver's seat, the checks and browser tests, common changes, relay environment. |
| [release-checklist.md](release-checklist.md) | Current procedure | Pre-release checks (`npm run preflight`), versions and golden, relay deploy configuration, environment variables, deploy order, content and audio checks, browser smoke tests, the last release record. |
| [loops/00-contract.md](loops/00-contract.md) | Current contract | The 3D battlefield: architecture, world space, drawing budget, fog rule, working rules. The numbered files beside it are the work plans it was built from. |
| [theatre-design.md](theatre-design.md) | Current design, as built by loops 122-132 | World Crisis: eight chairs a side, the Gulf theatre, flights and air defence, neighbours, war aims, commands, hashing, relay, bots, screens, who builds what. |
| [loops/README.md](loops/README.md) | Record, 2026-12-28 | What each of the loops 1-262 did, the reviewers' scores over time, the findings of the reviews of battles and of World Crisis, and what still falls short. |
| [loops/credits.md](loops/credits.md) | Current reference | Sources, licences and attributions of map, terrain and globe data, textures, lettering and recorded sounds. |
| [superpowers-design.md](superpowers-design.md) | Current design | Nations, seats, roles, alliances and diplomacy: data model, commands, permissions, alliance semantics, Iran and partners, blocs, AI, relay, HUD, hashing. |
| [superpowers-backlog.md](superpowers-backlog.md) | Plan with progress | The implementation steps M1-M5 and the playtest fun gaps (F), with acceptance criteria and what was done. |
| [feed-schema.md](feed-schema.md) | Current contract | The public live feed (FEED_SNAPSHOT, FEED_EVENT, FEED_BATTLES): versions, negotiation, compatibility, privacy, field tables. |
| [country-facts.md](country-facts.md) | Current reference | Sourced real-world facts behind each nation, the bloc rationale with sources, the Iran GDP "N/A" note, the tone rules. |
| [audio.md](audio.md) | Current reference | Where the battlefield's recordings come from and how they are built and triggered, how the other audio assets were generated, the measured mix, defaults and background play, how to regenerate an asset. |
| [audio-manifest.json](audio-manifest.json) | Planning spec | Triggers, priorities and integration notes behind the audio assets (the runtime index is `public/audio/manifest.json`). |
| [player-flows.md](player-flows.md) | Implementation spec (done) | Routes, quick play, invites, profile, settings, results and their relay changes. |
| [lobby-redesign.md](lobby-redesign.md) | Implementation spec (done) | The "Briefing Room" lobby: components, view model, layout, accessibility. |
| [claude-design-prompt-pack.md](claude-design-prompt-pack.md) | Design brief (historical) | Visual design prompts for each screen and the art direction the UI follows. Written when eight nations were playable; game facts there are out of date (use the player guide). |

## Elsewhere in the repo

- [README.md](../README.md): what the game is, quick start, commands and environment variables. [CONTRIBUTING.md](../CONTRIBUTING.md) and [SECURITY.md](../SECURITY.md): how to help, how to report a weakness.
- [CHANGELOG.md](../CHANGELOG.md) and [BACKLOG.md](../BACKLOG.md): the early feature log (phases 1-4).
- The history of simulation changes is the `SIM_VERSION` comment in `src/shared/types.ts`; the golden baseline's
  history is in `src/engine/__checks__/golden.ts`.
