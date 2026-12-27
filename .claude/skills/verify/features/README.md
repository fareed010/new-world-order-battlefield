# What there is to play, and how to prove it

One file for each part of the game a player can reach. `scripts/__checks__/agentKit.ts` fails when a page of the app is in none of them.

| Part | Pages |
|---|---|
| [Menu and pages](menu.md) | `/`, `/play`, `/matches`, `/profile`, `/settings`, `/menu/scene` |
| [Skirmish and campaign](skirmish.md) | `/skirmish`, `/play/[matchId]` |
| [World Crisis](world-crisis.md) | `/#crisis`, `/play/[matchId]` |
| [Online rooms](online.md) | `/lobby`, `/join/[code]`, `/play/[matchId]` |
| [The 3D picture](picture.md) | `/dev3d` |

Each file has the same four parts: sub-features, how to get to it, driving it, gotchas. A new way to play gets a row and a file, in the same commit. Correct a recipe that led you wrong.
