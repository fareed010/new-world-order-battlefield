# Loops 121-132: a war like the real world, run by a cabinet

The owner, on 2026-12-26: "improve the graphic of the game and the audio, I want the audio should feel like a real battlefields, intense and also make it as real to the real word geographic as possible, like if USA and
Iran go war it should be air and missle power and drone or make friends with neighboring countries and attack from their. for this we need to have multiplayer on each sides, each side should have present, finance
minster, minster of defense of war, ground force, navy force, spacial force, spy etc. it role should be for a player or bot if player is not availble. users should be able to chat as well, I want the game match real
world scenorios as much as possible."

`00-contract.md`, `105-battle-hud.md` and `109-bigger-fights.md` hold: integers only, one new `MatchConfig` setting (`theatre`) for all rule changes, older configs replay exactly, 60 fps, nothing leaks through fog,
country behaviour is data. The existing battle ("skirmish", campaign) stays playable. The new mode is the headline: **World Crisis**.

## What it must feel like
Two real countries far apart are at war. Nobody drives a tank from Washington to Tehran. Each side fights with what geography gives it: aircraft, ships, missiles, drones, air defence, and land forces only
where a neighbour lets them in or a coast can be taken. A small cabinet of people and bots runs each country, talks, disagrees, and wins together. A newcomer is useful in any chair within a minute.

## Fixed decisions
1. **First theatre: the Gulf, USA against Iran.** Finish it to a high standard before anything else. The data format must make another theatre a matter of data (next: Western Pacific, North Atlantic and Baltic).
   Real coastlines, terrain, straits, seas and borders, true relative positions. A far-away country is present through carrier groups at the map's edge and a homeland panel, never by a false border.
2. **Eight chairs per side**, one bit each: President (diplomacy, war aims, superweapon, assigns chairs), Finance Minister (income, trade, budgets for the others, aid), Defence Minister (bases, air defence,
   production priorities, repairs), Ground Forces, Navy, Air and Missile Forces (aircraft, drones, missiles), Special Forces (raids, sabotage, rescue), Intelligence (spies, satellites, deception, counter-spies). "Spacial" in the request
   may mean special or space: both are covered, satellites sit with Intelligence. One person may hold several chairs. **Every chair without a person is run by a bot**, which hands over at once when a person takes the chair and takes over when they
   leave. Bots follow the President's aim and answer simple requests ("cover my landing"). Up to 8 people a side, 16 a match. Old matches keep their four roles.
3. **Neighbours matter.** States around the theatre are neutral, run by simple rules, each with standing towards both sides. Diplomacy, aid, trade, and how each side behaves change it. A friendly state may grant overflight, then a base, then join
   supply; the other side can court, pressure or spy to undo it. An attack on a neutral state costs standing with everyone. All states follow the same rules with different data from public geography and published alignments; every start
   is symmetrical enough to be fair.
4. **Long-range war.** Ballistic missiles, cruise missiles, one-way drones, reconnaissance drones, strike aircraft with sorties, carriers, submarines or fast boats, mines, layered air defence that can be saturated and runs out of interceptors. Every attack has a visible
   warning and an answer. Launchers move and hide; finding them is Intelligence's work.
5. **Winning**: war aims, chosen by the President from a short list, plus a will-to-fight meter that falls with losses and rises with successes. Matches of 15 to 25 minutes, with a negotiated peace possible.
6. **Tone.** (Changed by the owner on 2027-01-01: real conflicts, causes and dates may be named with sources, see the tone rules in `docs/country-facts.md`. The rest stands.) Real countries; what happens in a match is invented. No real people, no real units' names or insignia, no brands. Both sides equally capable, brave and human; no side is the villain. Only military and infrastructure targets; no attacks on civilians, no nuclear, chemical or
   biological weapons. Keep the existing tone check and extend it to all new text.
7. **Talk.** Chat for all, own side, one chair, and between Presidents; quick phrases and map marks by one key; bots speak briefly in the side channel about what they do. Mute, report-free block, length and rate limits, a word filter, text rendered as text only. Phones included.

## The loops
- **121 Design.** One document, `docs/theatre-design.md`: ids, types, commands, permissions per chair, numbers, hashing, relay limits, screen plan, what each agent owns. Short, exact, buildable. Reviewed by a sceptic before anyone builds.
- **122 Cabinet** (engine, shared, server): eight chairs, a bot per chair, seats, handover, commands, relay for 16 people.
- **123 The Gulf** (map data, scripts, `public/geo`): the theatre from public-domain sources, at the scale the design fixes, with neighbours, bases, seas and straits; credits recorded.
- **124 Sound** (`src/app/audio`, `soundstage.ts`, `matchAudio.ts`, `public/audio`, `scripts/sound`): a battlefield you believe. Real recordings under public-domain or CC0 terms (US government recordings, Wikimedia Commons and similar; check each licence and record it), layered: crack before thump by
  distance and speed of sound, near and far versions, echo from hills and streets, low-frequency weight, debris, supersonic passes, incoming missiles, sirens, interceptors, distant barrages, wind, engines and tracks by load, radio texture. From the seat it is muffled by the hull and
  ears ring briefly after a near hit. Intensity follows the battle, with quiet before and after. Many variants so nothing repeats audibly. Clear mix: warnings always heard, no clipping, a volume limit that protects ears, separate sliders kept. No paid generation. First load stays small.
- **125 Picture** (`game3d`): the largest visible gains, judged against current games: light and exposure, materials, ground detail near the camera, water, smoke, fire, explosions with lasting scars, dust, weather, damage states, animation weight. Within the contract's budgets.
- **126 Long-range war** (engine): decision 4 and 5. **127 Neighbours and spies** (engine): decision 3, Special Forces and Intelligence. One after the other, same owner files.
- **128 Models and effects** (`game3d`): everything 126 and 127 add, plus carriers at sea, missile trails, interceptions, and the wide theatre view on the globe.
- **129 Cabinet room and screens**: choosing a crisis, side and chair in one or two clicks, a screen per chair that shows only that chair's few decisions, the chat, warnings, the neighbours panel, results. Solo play starts at once with bots in all other chairs.
- **130 Join.** Whole matches in every chair, solo and with several browsers. Tune until numbers, pictures and fun agree.
- **131-132 Judge and fix**, repeated until no blocker or major remains, at most three rounds; then documents and final tests.

## Measured goals
Each side wins 45-55% of 200 bot matches; median length 15-25 minutes; every chair changes the result measurably when its bot is switched off; at least three different ways to win occur in bot play; identical hashes for all clients in a 16-seat match with people joining and leaving; the
contract's frame, triangle and draw budgets at the busiest moment; `test:sound` passes and near and far versions differ measurably.
