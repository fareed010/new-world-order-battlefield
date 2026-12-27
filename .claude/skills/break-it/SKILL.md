---
name: break-it
description: "Attack a change or a part of this game with adversaries who must prove every finding by a run. Use before a release, after a risky change to online play, rules or fog, when asked to review, stress test or find weak spots, and for /break-it."
argument-hint: "[what to attack; default: this branch]"
---

Attack: $ARGUMENTS

**First run `npm run -s pstack -- interrogate arena claude-code` and read all of it.** It prints this project's page and pstack's text; follow them together with what is below.

Send three `breaker` agents in one message, each with one of these angles. Use fewer when the change touches only one.

1. **Cheater and vandal:** a client that lies, floods, leaves and comes back, takes a seat, or reads what fog hides.
2. **Bad luck:** slow and cut lines, reloads, a full room, a player who leaves at the worst moment, two clients that drift apart.
3. **New player:** a phone, no WebGL2, no sound, no idea of the rules; a screen that says the wrong thing or a button that does nothing.

Report the findings. Fix them only when the user says so; then each one goes through the `fix` skill.
