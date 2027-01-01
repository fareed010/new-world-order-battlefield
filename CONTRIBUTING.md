# Contributing

Thank you for helping. Small changes are welcome at once; for a large one, open an issue first so that nobody builds something twice.

1. Fork the repository, run `npm install` (Node.js 22 or later), and make a branch.
2. Find your way: the [developer guide](docs/developer-guide.md) has a recipe for common changes in section 5, and the table in [CLAUDE.md](CLAUDE.md) lists the rules and what enforces them.
3. Write a check for what you change. A file in a `__checks__` folder runs by itself.
4. Run `npm run check:all`. Then `npm run check:for` names the browser tests your files need; those use Chrome. The two sound tests need files that are not in the repository, so the maintainer runs them.
5. Open a pull request that says what changes for the player and how you proved it. A picture helps. The maintainer reads every pull request, and nothing is merged without their approval.

## Good to know

- **The simulation must be the same in every browser.** No `Math.random`, no clock, no rounding that differs. ESLint tells you.
- **Nations are data.** Change numbers in `src/config`, never by name in the rules.
- **Keep the tone neutral.** Real countries and conflicts, with a source and a date, but no real people, no religion or ethnicity, no villains. The docs check looks for it.
- **No credit to an AI** in a commit, pull request or issue, whatever your tool adds by itself. A hook refuses such a commit.
- **Bring only what may be shared.** New sounds, pictures and fonts need a licence that allows it (CC0, public domain, CC BY, OFL) and a line in [docs/loops/credits.md](docs/loops/credits.md). No files from other games.

Your contribution is published under the project's [MIT licence](LICENSE).
