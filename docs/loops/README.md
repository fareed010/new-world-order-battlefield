# Loops 1-362: what was done, how it scored, what is still weak

Written at the end of loop 100, 2026-12-23, and carried on to loop 120, 2026-12-26, to loop 132, 2026-12-27, to loops 162 and 262, both 2026-12-28, and to loop 362, 2026-12-29. A loop is one piece of work with a written task, done by an AI agent and
committed with proof. The tasks are in the numbered files beside this one; the rules they shared are in
[00-contract.md](00-contract.md). What each loop did is taken from its commits.

**No human has play-tested the result.** Every score below was given by AI reviewers who played in a real browser. They
compare one round with the next; they do not measure whether people will enjoy the game.

## Scores over time

Fun / realism, out of 10. Reviewers changed from round to round, so differences of a few tenths mean nothing.

| After loop | Newcomer | Driver | Art director | Engineer |
|---|---|---|---|---|
| 34 | 6.5 / 6.5 | 6.5 / 6.5 | 7 / 5.5 | 7 / 6.5 |
| 66 | 7 / 6.5 | 6.8 / 6.3 | 6 / 5 | no record |
| 82 | 7.5 / 7 | 7.3 / 6.7 | 6.8 / 5.8 | no record |
| 98 (review in loop 99) | 7.4 / 7 | 7 / 7 | 6.7 / 6.3 | 7 / 6.5 |
| 116, first review | 7 / 8.5 | 7 / 7 | 7.5 / 7.8 | 7.5 / 8 |
| 116, second review | 7.5 / 9 | 6 / 8 | 7.8 / 8.3 | 7.5 / 8.3 |
| 116, third review | 8.5 / 9.2 | 7.6 / 8.7 | 8 / 8.8 | 7.6 / 8.4 |
| 130, World Crisis, first review | 6 / 7 | 6 / 6 | 7 / 6.5 | 7 / 7 |
| 131, World Crisis, second review | 7 / 8 | 7 / 8 | 7.5 / 7.5 | 7 / 7.5 |
| 132, World Crisis, third review | 7.5 / 8.5 | 7 / 8 | 7.5 / 8.5 | 7.5 / 8 |

From loop 116 on the second figure is for looks as a whole, and an experienced player who also ran whole matches by script takes the driver's place. No scores are
on record for loops 101-112. Up to loop 100 fun stood still near 7; in the last three reviews both figures rose. The third found no blocker and one
major, the uneven starting places. That and other findings were worked on afterwards, and nobody has scored those battles since.

The last three rows judge World Crisis alone, a new mode, so they do not continue the rows above them. Fun and looks rose in each round. The third found no blocker and five majors;
they were worked on afterwards, and nobody has scored the mode since.

## What each loop did

| Loop | Result |
|---|---|
| 1 | The 3D scaffold beside the old 2D renderer, a workbench page (`/dev3d`) and a screenshot tool |
| 2 | Real satellite pictures, elevation and globe textures for all nine maps |
| 3 | The Earth round the battlefield, with one climb from map to globe |
| 4 | Terrain, water, plants, ore and fog of war in 3D |
| 5 | Models of every unit |
| 6 | Buildings with construction, damage, collapse and night lights |
| 7 | Driving one unit, as commands in the deterministic engine |
| 8 | Sky, light, weapons, explosions and superweapon effects |
| 9 | The real match played in 3D, from globe to first person |
| 10 | Review of that foundation, and repairs |
| 11 | Rivers, coasts and borders without tile edges |
| 12 | Ore, plants and ground for close views |
| 13 | Villages, fields, roads and power lines that war can flatten |
| 14 | Units that move and stand properly on slopes |
| 15 | First-person views from the seat |
| 16 | An end of its own for every unit; friend and foe plain to see |
| 17 | Bases at work: crew, machines, traffic |
| 18 | Buildings that break in stages |
| 19 | National architecture; coarser models with distance |
| 20 | Air and fog with depth |
| 21 | Weather and start hour for every match |
| 22 | Fuller explosions, and a build-up, hit and aftermath for superweapons |
| 23 | The feel of driving: camera, crosshair, own hull out of the way |
| 24 | Shooting that reads: hits, kills, sights, leads, incoming fire, gamepads |
| 25 | Command from inside a unit: squad orders, round map, building from the seat |
| 26 | Driving skill counts: flanks, aimed shots, abilities |
| 27 | Terrain counts: cover, solid hulls, crushing |
| 28 | Things to fight over: supply drops, a satellite, a convoy, a corridor |
| 29 | The World War map |
| 30 | The war shown on the globe; click a place to fly there |
| 31 | Nation and battlefield chosen on the Earth, then the fall into the match |
| 32 | Sound with place and distance |
| 33 | A match that starts without freezing the page, in less graphics memory |
| 34 | A whole online 3D match with two browsers, as a test |
| 35 | Crags with beds, breaks and scree instead of cones |
| 36 | Trees up close, and shaped land beyond the map |
| 37 | Aircraft that keep flying while the simulation holds them still |
| 38 | Units that make room for each other |
| 39 | Bases set into the land with terraces, banks and worn ground |
| 40 | Defences and superweapons that look like threats |
| 41 | One colour grade for every hour and weather |
| 42 | Smoke layers, ash, glancing rounds in a large battle |
| 43 | An ending: slow motion, the winner's banner, highlights |
| 44 | Driving by thumb and gamepad |
| 45 | The Airlift: one unit flown to the front |
| 46 | A small raid about three minutes in, on every map |
| 47 | The Earth behind the online briefing |
| 48 | The world as one map that curls into a globe |
| 49 | A soak test of three matches in one tab |
| 50 | Guides brought up to date and followed as a newcomer |
| 51 | Folded, jointed rock, cut while loading |
| 52 | Village streets and houses of many shapes |
| 53 | Soldiers with bodies, gear and a sense of danger |
| 54 | Helicopters that land |
| 55 | A launch of its own for each superweapon |
| 56 | About 45% fewer triangles in buildings and wrecks |
| 57 | Fire from the true muzzle |
| 58 | Less wasted drawing: what stands on the ground is drawn first |
| 59 | A driver's camera that stays out of walls; the same hints in both views |
| 60 | Medals, driver rank and mastery, kept on the device |
| 61 | Nations balanced by played matches (`npm run balance`) |
| 62 | AI fleets and landings on the World, Japan and United Kingdom maps |
| 63 | A campaign of eight linked operations |
| 64 | Phones: cooler, and playable sideways |
| 65 | A sound check that measures instead of listening |
| 66 | Rare cases tested in a browser: 2D fallback, defeat, context loss, leaving mid-ride |
| 67 | Crags as one solid, weathered mass |
| 68 | Trees whole at eye level; ground drawn for two fifths less |
| 69 | Ships of believable size, armies in formation |
| 70 | Friends out of the driver's view |
| 71 | Buildings that hold up at five metres |
| 72 | Base assaults that can be seen through their smoke |
| 73 | Unexplored land as distant hills instead of a wall of mist |
| 74 | Softer sun, dust storms, nights that last |
| 75 | Messages that say what is true |
| 76 | A calmer command view: one notice at a time |
| 77 | Even steps between the four AI levels |
| 78 | Longer reach for guns, most of all by hand |
| 79 | Goals of their own for seven of the eight operations |
| 80 | A shorter first minute |
| 81 | Full frame rate during a march (dashed lines were the cost) |
| 82 | Auto quality that lowers what saves most; a long-battle test |
| 83 | Grass that grows out of its ground |
| 84 | Village houses with real windows, edges and dirt |
| 85 | A clear view for a tank driver while the gun swings |
| 86 | Columns whose hulls stay out of each other |
| 87 | Rubble where a building fell |
| 88 | Scaffolds and crew part for a rider |
| 89 | Smoke and dust that stay where they belong |
| 90 | Nights that read as night, also in snow |
| 91 | Self-driving that waits, stops short and pulls back |
| 92 | A quiet riding HUD |
| 93 | A place of its own for every vehicle, in the rules |
| 94 | Ore that lasts, and AI nations that spend it |
| 95 | The campaign balanced on played battles |
| 96 | One voice for every menu page |
| 97 | A warning before a major attack; smooth play on weak machines |
| 98 | `check:all` under a minute with nothing dropped |
| 99 | Review by newcomer, driver, art director and engineer: no blockers, thirteen majors |
| 100 | Most of those majors, this summary, every suite and the production build |
| 101 | A live scene behind the menu: each nation's forward base, with stills for weaker machines |
| 102 | A main menu instead of a home page, for keys, mouse, touch and gamepad |
| 103 | Every menu page part of the same game, and a camera that climbs from the base into battle |
| 104 | One look for all menu pages: settings, service file, multiplayer, custom battle, the room |
| 105 | The command view in the menu's look, built from one kit |
| 106 | The same for riding and touch |
| 107 | The same for results, players, controls, chat, alerts and lost connections |
| 108 | A battle screen that is easier to read, and a check of its buttons on five small screens |
| 109 | Bigger and longer battles; a careful tank driver survives them (`MatchConfig.bigFights`) |
| 110 | Fights that read from above; a warning in the seat of who aims at you and where cover is |
| 111 | Those fights tuned in whole matches at three levels |
| 112 | The army goes in as one line, hulls mend out of the fight, and a loss says what caused it |
| 113 | Decided matches end sooner, new drivers get time to learn, bonuses evened out (`MatchConfig.finalRules`) |
| 114 | Tanks and infantry of its own for each of the five nations |
| 115 | Space shows the largest fight; a riding screen that grows with the window; a light live menu for phones |
| 116 | Orders that train and defend in goal operations; whole online matches as a test; a third less ground drawn |
| 117-119 | Three rounds of blind review and repair: the three tables "Loop 113" below |
| 120 | The guides, this summary and the final runs |
| 121 | The brief and the design of World Crisis, reviewed against the code before anything was built |
| 122 | Eight chairs a side, one bot seat for all that nobody holds, purses and requests; sixteen people online, joining a running match, talk |
| 123 | The Gulf: a real map from Iraq to Pakistan with ten neighbours, their bases, the strait and the sea lanes |
| 124 | A battlefield of real recordings, near and far, and the sounds of a missile war |
| 125 | Craters that stay, stony roads, a livelier sea, stronger sunlight |
| 126 | Missiles, drones, jets, air defence with magazines, hidden launchers, mines, war aims, peace, and bots that wage it (`npm run crisis`) |
| 127 | Neighbours with goodwill, raids, satellites, spies and false launchers |
| 128 | Models of carriers, launchers, bases and batteries; trails, interceptions, and the theatre from orbit |
| 129 | Side and chair from the main menu; a screen for every chair with the best next step; a report that says why it ended |
| 130 | All of it joined and balanced over whole matches; a test with three browsers |
| 131-132 | Three rounds of blind review and repair: "World Crisis: three reviews" below |
| 133-137 | The relay says goodbye before it restarts and holds 8,000 sockets; security and cache headers; a link preview |
| 138, 147, 148, 158 | World Crisis on a phone: cabinet, choosing a target, orders, eight chairs at 360 px |
| 139-142, 149-151, 156 | Loading: no long freeze at the start, no black battlefield on a slow line, half-size pictures for phones |
| 143 | A battle against bots goes on after a reload |
| 144, 146, 157 | Menu and lobby: scrolling leaves the sound alone, Enter confirms, a word for those without JavaScript |
| 145 | The screenshot tool can be a phone |
| 152, 153, 155 | World Crisis in plain words: a report that adds up, whose aim is what, send before you buy |
| 154 | Pause and menu over the globe, no rings that look like targets |
| 159-162 | Orders in plain words, waits with their time, a first drive that does not end in a brook |
| 163, 164, 183, 184 | One word for each thing: a battle, a base, an objective without abbreviations; a lint rule keeps it so |
| 165-172 | Rules of the simulation: ships that can leave their yard, Shift + click that waits its turn, nobody attacks what he has not seen (`SIM_VERSION` 112) |
| 173-182 | Controls: a menu on Esc, pause, pad and keyboard reach everything |
| 185-193, 235, 242 | Menus and settings: messages that wait, high contrast, a backup that can be loaded, look speed, full screen |
| 194-203, 248 | The war map: names that stay clear of the panels, longer lists, the whole theatre on a phone held sideways |
| 204-213, 246 | World Crisis in talk and advice: answers at once, aims shown whole, more to decide for Finance and Intelligence |
| 214-218 | Online: a limit to the relay's memory, nobody waits for ever for Ready, pings that are measured |
| 219-229 | Orders and riding: true sums, an army's readiness in percent, Pause on a unit, a real choice after a loss |
| 230-234, 236-238, 260, 261 | The picture: shadows at the boots, fog over craters and fields, roads to the fords, weather and water that agree |
| 239-241, 243-245 | Speed: World Crisis on the screen in half the time, no freeze as it opens, 63 MB less on the graphics card |
| 247 | A click before the page listens counts |
| 249, 262 | For contributors: a test tests its own folder, a fresh clone does what the README says |
| 250-254 | Sound: every weapon its own, a pause that is quiet, lost sounds that come back |
| 255-259 | The campaign: three levels, stars that can be earned, an end |
| 263, 265-272, 276 | Every nation fights with its own real weapons, in one table; a card says what a weapon is for, and a check computes what the card claims (`SIM_VERSION` 114, `PROTOCOL_VERSION` 47) |
| 273, 274 | The Abrams stops two rockets; every nation has an air defence vehicle |
| 275 | Fair chances with those weapons, start places for a war of many, and computers that take turns in it |
| 277-280, 283, 284 | Models: every army's own tanks, scouts, rocket trucks, ships, helicopters, rifles, batteries and launch sites |
| 282 | Every nation's weapons sound and fire like themselves |
| 264, 285-290, 294 | FPV drones: sent by order or flown by hand, jammed, shot at, used and feared by the computer; five nations, five drones |
| 291-293 | World Crisis: each side's own weapons and names, four that differ, a drone team, bots that use everything |
| 295-305 | Menus: the size of a large screen, one name for one thing, a loading screen that tells |
| 306-313 | Online: names that can be read, a room where the others and the talk are in sight, a Ready that holds |
| 314-326 | World Crisis: where the lit step is, marks that say their name, a report about one's own chair |
| 327-338 | Riding and phones: thumbs, names, compass, a screen that stays on |
| 339-348 | From above: a factory shows what it makes, a right-click sends the units, alarms that tell good from bad |
| 281, 349-362 | Speed of loading, menu, first ride, first climb and the engine; the last measurement is below |

## Loop 100: the majors of the last review

| Finding | State |
|---|---|
| The suggested next match crushes a newcomer | Fixed for the scripted stand-in: the first Regular is fought on a map without a fleet (34 of 42 won), and Regular's fleet is smaller. Britain stays hard: 5 of 9 |
| No word about enemy warships | Fixed: named in the orders, with the answer to them on a button |
| "No income" and no way out; told to buy what cannot be paid | Fixed: cancel the queue, then sell, then attack |
| The camera follows two riflemen | Fixed: it follows the main body |
| B does nothing for training | Fixed: B trains from the seat |
| A driver cannot call the army | Fixed: "Follow me" twice calls every idle unit |
| Money piles up | Eased: the orders say what to spend it on. Against Recruit it still piles up |
| Unseen land is dead grey | Fixed: the satellite's colours, still without anything that stands there |
| Grass in snow looks like torn paper | Fixed: a few dry stalks |
| Steep earth mounds between buildings | Eased: neighbouring yards share a level; on a very steep site banks remain |
| Driven tanks die within seconds | Partly: friends arrive sooner and pulling back is offered earlier. Their armour is unchanged |
| Fights are tiny in the command view | Not fixed in loop 100; larger armies and a clearer picture came with loops 109 and 110 |

## Loop 113: first review

| Finding | State |
|---|---|
| Field orders send an army to its death against Regular | Eased: they ask for a larger army, and "Pull back" is offered in every attack that is being lost. The stand-in still loses two thirds or more of the army in about half its first attacks |
| Regular is too hard, then too easy | **Not on target.** The scripted stand-in won 42% before the review and 88% after the new orders; with more enemy artillery 81% of the same 180 battles. Wanted: 45-65% |
| Nations differ in difficulty against Regular | **Not on target.** The stand-in wins 61% with China, 64% with Russia, 81% with the United States and every battle with Iran and Britain. Between AIs the five are within 44-56% |
| "Forming a line out of range" while shells fall | Fixed: the order says that the line is under fire |
| Broke, with an army at hand | Fixed: the orders offer a last attack beside selling and giving up |
| The American airfield never gets built | Fixed: the orders save for it from about a third of the advised army on |
| On an upright phone buttons hide the driven tank | Fixed: the camera stands farther back and lower there |
| The guides' numbers lag behind the nations | Fixed: `docs:check` compares them with `countries.ts` |

## Loop 113: second review

The stand-in presses only what Field orders show. 120 battles, seeds 6201-6203, before and after the closing step of this review.

| Finding | State |
|---|---|
| Regular is too easy | **Not on target.** The stand-in wins 97% (90% before the closing step). Wanted: 45-65%. More harvesters or larger waves for Regular brought it to 77% at best, and then Regular was as strong as Seasoned |
| Field orders send an army to its death | Eased: the army goes from line to line. First attacks at Regular and Seasoned that lose two thirds or more: 68% before, 50% after |
| The first big attack comes late | Eased: it is advised for a smaller army. Regular 9.5 to 8.4 minutes, Seasoned 11.0 to 9.9 |
| Seasoned | The stand-in wins 63% (53% before); China wins 2 of 12 battles, Iran 11 of 12 |
| Endless battles | None of these 120 is undecided, nor any of 80 in the campaign. An AI finishes a rival without income |
| The army order names what cannot be bought, or shows a button twice | Fixed |
| A party sent to a map event is ordered at trucks in the fog | Fixed |
| On a phone the objective covers the danger warning | Fixed |
| Friends, wrecks and trees hide the driven tank | Fixed: they fade out |
| A large squad drives through itself | Eased: about 5 of 69 overlap on the move, more on a narrow shore |
| The followed fight sits at the edge of the picture | Not reproduced: the army is in the middle, on two maps |

After it, on 2026-12-26 with simulation 97: `check:all` 128 of 128 parts, `build`, `test:online3d` and `test:corners` pass. A squad of 71
in third person holds 60 fps on this Mac. `test:soak`, `test:long` and `test:sound` were not run again.

## Loop 113: third review

The same stand-in in 80 battles at Regular and Seasoned, seeds 7501-7502 on Germany, Britain, Iran and Russia, before and after this review.

| Finding | State |
|---|---|
| Regular is too easy | **Not on target.** The stand-in wins 35 of 40 (36 before). It is described as the gentle level it is |
| Seasoned | The stand-in wins 29 of 40 (21 before) |
| Field orders send an army to its death | Eased: first attacks that lose two thirds or more went from 61% to 34%. Attacks that are being won are no longer called off |
| Equal nations win by starting place | Eased: the first two nations start at places measured in mirror duels, 40-62% for the first over all levels together. Single levels go as low as 25% (Britain) and 30% (Japan) |
| Units trained during an attack arrive one by one | Fixed: they join the ends of the line while it gathers |
| Support powers lie unused | Fixed: one that helps the attack now gets a button. The stand-in used 86 in the 80 battles |
| A badly hit driver drives home, or takes the army with him | Fixed: he falls back behind it, it fights on, and R leads back |
| Saving orders are cut on an upright phone | Fixed: 20 of 228 pairs of name and button were cut at 390 px, now none |
| On a phone the open map hides a warning while riding, or a warning pushes the buttons off a low screen | Fixed, found by `test:corners`, which now always shows a notice there |
| Nothing says that a match is lost | Fixed: after two minutes without income, army or money |
| Trees, smoke and buildings hide the driven tank | Eased: crowns near the camera shrink, and fire close to the eye is thinned. First-person woods look much as before |
| Nations' armies look alike | Partly: Russia and Iran bring more rocket batteries. The lists of Britain and the United States are as before |

## World Crisis: three reviews

Four reviewers a round: a newcomer, a player who knows strategy games, an art director and an engineer. "Now" is the state after the third round's repairs. Numbers are from bot matches or scripts, by those who made the repair.

**First review** (after loop 130): eleven majors, some found by two reviewers.

| Finding | Now |
|---|---|
| Whoever follows the President's lit step loses slowly and is not told why | Fixed as far as is known: it changes an aim that is stuck and answers the enemy's. The newcomer won with it in the third review. Over 48 matches it won 44%, the bot in the same seat 31%, within luck |
| Your own strikes report nothing; Watch shows bare ground | Fixed: every strike has a result, the base that is known stands there, and the camera follows the weapon in |
| A war aim does not say why it stands still, nor who reached it | Fixed: what it waits for, a banner, and why a neighbour closes its bases |
| Iran shells the neighbours' docks, the carrier is never touched | Fixed: no base takes more than about 9% of a side's weapons; a carrier is hit in nine matches of ten |
| Most chairs have nothing to decide most of the time | Eased, see the third review |
| At the limit of 60 units the lit step orders tanks that never come | Fixed: "Army full" |
| Riding a unit brings back the old battle's screen and a false goal | Fixed: both wills, the clock, the aim and the next strike stay |
| An enemy cannot be muted; a muted friend floods the map with marks | Fixed: anybody can be muted, with marks and requests |

**Second review:** six majors.

| Finding | Now |
|---|---|
| The will falls and nothing says why | Fixed: each loss with its name and price |
| The President's lit step gives up an aim that is nearly reached | Fixed: it keeps what is well under way and holds on to hosts first |
| The strait falls to Iran by the clock | Eased: ships hold it, mines only close it. It fell at the first possible minute in 93% of matches, now in about 20%, but then always to Iran |
| The Defence Minister has no money from minute three | Fixed: repairs and interceptors have money of their own; a battery can be paid for nearly always |
| Upright phone: panels cover the strike that is watched | Fixed |
| One page that freezes stops the war for all, again and again | Fixed: 20.9 of 120 seconds were played before, 112 after |

**Third review:** five majors.

| Finding | Now |
|---|---|
| The war at sea is over by minute three | Fixed: warships come with the reserves. Two or more at minute 12 in 91% (USA) and 68% (Iran) of matches, before 66% and 29% |
| Iran's aim stands still while another would count | Fixed: 92 seconds at most, before over 20 minutes |
| Five chairs mostly wait; the lit step counts savings | Eased: every chair has decisions that cost nothing and come again. A decision of its own is lit 34 to 74% of the time; the wish of 40% is missed by Intelligence on both sides and by Iran's Special Forces |
| Phone held sideways: choosing a target pushes the buttons off the screen | Fixed for the sizes that were tried |
| A page that answers slowly, but never freezes, slows everybody | Fixed: bots take its chairs until it keeps pace. A page at a quarter of a second a tick cost 144 of 180 seconds, now 6 of 100 |

## What still falls short

**World Crisis**

- **Nobody has played it.** No person has judged whether it is fun, whether a chair is clear, or how a war among sixteen people feels.
- **Nobody has listened to it.** Loudness and timing are measured; whether sirens, missiles and blows sound right is not known. Real quiet between fights is rare.
- The balance is delicate: one missile boat more moved wins by about 20 points. When the strait falls at the first possible minute it always falls to Iran.
- Iran's Special Forces have a decision of their own for about 40% of the time; Finance and Intelligence have one for over half of it since loop 213. In every chair much of the rest is saving, waiting or asking others.
- Whoever only follows the lit step as Intelligence or Special Forces probably does worse than the bot in that chair: see the final runs.
- Breaking the enemy's forces is seldom reached: by the USA in 14 of the 222 matches in which it was chosen, by Iran in 29 of 150. A foothold and pushing the enemy out are reached in about a third.
- About half of the USA's drones and six in ten of Iran's are shot down, and the forecast on the button does not foresee it well. In more than a quarter of matches Iran ends with 15 or more ballistic missiles unfired.
- Iran's raids work about four times in ten.
- Ships and launchers that share one badge on the war map part only when you zoom in. Names there can still lie behind the bars at the top.
- Sideways on a phone the lit step and the talk cover the lower part of a watched base. While riding, rows of notices can hide missiles overhead.
- Online, a page that never keeps pace only watches and is dropped after about five minutes. Ordinary battles still wait for a slow page. In a public room the host can remove a single team-mate alone.
- A texture of size zero was reported once on three pages at the same moment and never again; the cause is unknown.
- Seen only in checks, never in a live match: the waiting line with a person's name and its Remove button, the answer to a neighbour's quarrel, listening for submarines.
- One theatre. A second one is a matter of data and a map, but nobody has made one.

**Battles: difficulty and fairness**

- **Nobody has played them either.** Difficulty was tuned with scripts that stand in for a newcomer.
- Regular is far too easy for whoever follows Field orders: about nine in ten battles won, wanted 45-65%. More harvesters, larger waves
  or earlier artillery either did too little, made Regular as strong as Seasoned, or left China without a chance. It is now described as gentle.
- Seasoned became easier with every improvement of the orders: from about half to nearly three quarters won by the stand-in. Nations differ there; China did worst in the second and third
  reviews, before the last changes to its orders.
- About a third of first attacks still lose two thirds or more of the army. An army shot at on its way does not close up, and artillery does not open the attack.
- Starting places are even over all levels together, not at each level. `npm run balance -- --mirror` reports it; no check guards it.
- With FPV drones Russia wins 7.5 points less at Regular and the United Kingdom 5 more; at Seasoned Iran 4.5 less and the USA 4 more (noise 4 to 5).
- Duels on the world map stay uneven: of 200 at Ruthless the USA wins 71%, Iran 64, the United Kingdom 46, China 41, Russia 28. Other starting places only moved the trouble to another nation (see "The world map, evened out" below).
- The computer reckons the total strength of a rival it has not scouted. That is accepted: strength is one sum per nation.
- Until loop 262: between AIs, China won a little too much on fresh seeds (57% at Regular, 58% at Seasoned); after loop 120 it was Iran at Regular (41%) and Russia at Seasoned (59%) that stood out. Differences of this size are close to luck.
- On the maps of the USA and Iran the first starting place won 70% and 67% of 160 duels between different nations; wanted 35-65%. Between equal nations it is 64% and 52% of 120 duels, so the USA map leans to its first place.
- The step from Recruit to Regular is very large between AIs: Regular won all 100 duels.
- Money still piles up in some campaign missions.

**Commanding and driving**

- The five nations have their own weapons now, but Field orders still leads them much alike.
- Two of three FPV drone teams die in a battle. No person has judged how flying a drone feels, and it was not tried on a real phone.
- The five drones differ by their flight and warhead, not by their model.
- **Defend** does not call back an attack that is under way. The nation's plan is not shown in the online room.
- A tank driven straight in, or left standing in the open among several enemies, still dies fast. That is meant, but a newcomer learns it the hard way.
- In a large squad some hulls still overlap, most on a narrow shore.
- Woods in first person are dense, and vehicles that make way for the view fade through dots for a moment.
- The retreat behind the army and the message that a battle is lost were proven only in checks without a browser.

**Picture and speed**

- Closed cabs are crude. Distant crags are flat, some hulls overlap slightly, and snow falls on Iran if you choose it.
- Seen from the ground, a battle of five nations on the World War map draws about 220 calls and 1.26 M triangles in a match. With the
  whole map in sight, as during a satellite view, it is up to 318 calls and 1.53 M triangles: just over the contract's 1.5 M, so more
  detail there needs savings first.
- The riding HUD can cover part of a fight.
- The ground budget is nearly used up: about 950,000 of 980,000 triangles on the World War map, so more detail there needs savings first.
- The code for windows exists twice (`glazing.ts` for houses, `structures/material.ts` for bases) and should become one.
- Since loop 275 no nation is wiped out in the first minutes of a five-nation war on the world map, so it holds about 75% more units at minute 9 (223 for 128 at Hard).
  A processor eight times slower draws that war at 26 frames a second with everything saved that can be; before it was 43. With equal units on the map the cost is about the same as before.
- An invitation over 1.6 Mbit/s takes 4.5 s (wanted 3), and the longest tick of a world war is about 10 ms (wanted 8).
- Speed was measured on one Mac. No weak laptop and no real phone was tried.
- The live site runs loop 162, its relay the same with the memory limit of loop 214. Protocol and simulation have both changed since, so relay and site must go out together
  ([release checklist](../release-checklist.md)).
- High contrast was seen only in Chrome's imitation of it, and gamepads were simulated.
- Attacks on the relay from many addresses at once were not tried.

## The final runs

### The world map, evened out

On 2026-12-30, protocol 47, simulation 115. Wars of five computer players on the world map, 60 at each level, on seeds nobody had used for tuning (5001-5060), the version before and this one alike. Share won by each nation; an even share is 20%, noise 5:

| | USA | China | United Kingdom | Russia | Iran | No winner by minute 30 | Median |
|---|---|---|---|---|---|---|---|
| Ruthless, before | **60** | **2** | 22 | **5** | 12 | 5 of 60 | 21.9 min |
| Ruthless, after | 31 | 25 | 20 | 13 | 11 | 19 of 60 | 26.4 min |
| Regular, before | 20 | **7** | 35 | 19 | 19 | 11 of 60 | 27.0 min |
| Regular, after | 17 | 29 | 12 | 25 | 17 | 16 of 60 | 27.1 min |

A war without a winner counts for everybody still in it, in equal parts. Seeds 701-760, where this version was chosen among four, gave 32, 19, 17, 10, 22 at Ruthless and 14, 27, 14, 22, 24 at Regular.

- **The cause.** Waves attack-moved across the map and fought every nation on their road, so whoever lives in the middle was wrecked by armies sent against somebody else. They now march past, aircraft too.
- Ruthless buys two extra harvesters in such a war, not four: the USA, far from everybody, gained most from them.
- China starts at 96,48 in such a war, and the ore field at 37,47 holds half: no rival starts near it, and the United Kingdom had it to itself.
- **What it costs.** Even wars take longer: at Ruthless 19 of 60 had no winner after 30 minutes, 5 before.
- **Duels are untouched**, on this map and every other: 100 of 100 replayed the same. On the world map they stay uneven, see "What still falls short". Eleven other places for four nations were tried; over both levels together, none of those measured on 200 duels a level was better.
- Tried without effect: more money for China, guarding harvesters, one attacker at a time, a later end for the weak. Two harvesters in duels as well moved the USA to 59% and China to 42% of 400 duels on the other five maps, so they stay at four there.
- 20 wars or 80 duels are too few to choose by: one setting gave the USA 59% of 80 duels, and 84% of the next 80.
- Not measured: Recruit, Seasoned, and wars of three or four nations.

### After loop 362

On 2026-12-29. Protocol 47, simulation 114. "Before" is the last commit of loop 262, "after" is this branch, built alike and measured in turns on one quiet Mac.

| Measured | Before | After |
|---|---|---|
| Late frames in the menu, USA / Iran | 24% / 24% | none: it draws 30 even frames a second |
| Opening a battle: picture, first / second time | 3.1 s / 3.0 s | 2.2 s / 2.2 s |
| The same: the first command counts | 6.1 s / 6.0 s | 5.2 s / 3.4 s |
| The same on a processor 4 times slower: picture | 5.5 s / 5.1 s | 4.5 s / 4.1 s |
| First visit at 1.6 Mbit/s: press to picture; bytes in all | 41.4 s; 8.6 MB | 23.6 s; 5.0 MB |
| First visit at 8 Mbit/s, World Crisis: press to picture | 13.4 s | 11.7 s |
| Draw calls a second in a paused battle | 8,500 | 2,400 |
| Longest gap at the first ride, helicopter / rifleman, processor 4 times slower | 100 ms / 83 ms | 17 ms / 17 ms |
| Longest gap at the first climb to the globe, this Mac / 4 times slower | 67 ms / 150 ms | 17 ms / 17 ms |
| Computing time of 14 minutes of World Crisis | 5.3 s | 4.2 s |
| A war of five on the world map at minute 9, processor 8 times slower, everything saved | 43 frames a second, 132 units | **26, 232 units** |

The last row is the price of loop 275: no nation is wiped out in the first minutes any more. At the start of a battle, with equal units on the map, a frame costs 10.1 ms instead of 8.6 at that speed.

| Run | Result |
|---|---|
| `npm run check:all`, `npm run build` | 248 of 248 parts pass; the build succeeds |
| `npm run test:online3d`, `test:menus`, `test:crisis`, `test:fight`, `test:friends`, `test:corners` | Pass |
| `npm run test:long` | Pass: 15 minutes with up to 234 units, never under 60 frames a second |
| `npm run test:soak` | Pass, three matches in 331 s, 341 MB on the graphics card at the end |
| `npm run test:play` | Pass: an AI helper won both on Recruit, one of two on Regular, neither on Seasoned |
| `npm run test:sound`, `npm run test:war-sound` | Pass: the war map is 13.3 dB quieter than the target (median of five wars) |
| `npm run standin`, 20 battles a level | Won on Recruit 20, on Regular 20, on Seasoned 8 |
| `npm run crisis`, 800 wars on three seeds | USA 55%, Iran 42%, draws 3%; median about 19 min |

On a Mac whose battery is nearly empty Chrome draws 30 frames a second, and `test:long` and `test:soak` fail: plug it in.

**Not evened out.** Iran misses the goal of 45% by a little. A reached aim that costs its people less (`aimTaken` 90, 84, 78) gave it 43, 43 and 44%; more drones at the start (40, 48, 58%) 43, 43 and 40%: all within the error of 3, on the same 300 wars.

**Attacked on purpose.** Three agents went for the screens, online play with its security, and the rules with the fog. Of 16 findings 15 are fixed: the faults of the rules and of online play with checks that fail on the code before, those of the screens replayed in a browser, two in the tests themselves. One is accepted: the computer reckons strength it has not scouted.
Not played by people yet, and nobody has listened to the new sounds.

### After loop 262

On 2026-12-28. Protocol 46, simulation 112. Twelve builders worked side by side; every one of their commits was compared with what arrived on the branch, after one had lost its code on the way.

| Measured | Before | After |
|---|---|---|
| First picture of World Crisis, desktop / slowed phone | 5.9 s / 8.8 s | 2.7 s / 6.2 s |
| Long tasks as World Crisis opens, desktop / slowed phone | 0.8-1.0 s / 4.3 s | none / 0.3-0.5 s |
| Graphics memory in a quick battle | 376 MB | 313 MB |
| Requests at the start of a quick battle | 110 | 37 |
| Relay under the worst attack from one address, on a machine of 512 MB | 481 MB | 254 MB |
| `balance`, 100 matches: median length; share won by each nation, noise 8 | 15.6 min; 43-65% | 15.6 min; 45-53% |
| Stand-in at Regular, 80 battles | 61 won | 61 won |

| Run | Result |
|---|---|
| `npm run check:all`, `npm run build` | 188 of 188 parts pass in 93 s; the build succeeds |
| `npm run test:online3d` | Pass in 75 s: 20.0 ticks a second after a line got worse, 10 state hashes compared |
| `npm run test:crisis` | Pass in 57 s, 11 state hashes compared |
| `npm run test:corners` | Pass in 234 s |
| `npm run test:long` | Pass: 15 minutes, never under 60 frames a second |
| `npm run test:soak` | Pass, three matches in 296 s: 339, 332 and 341 MB on the graphics card between them |
| `npm run test:fight` | Pass |
| `npm run test:sound`, `npm run test:war-sound` | Pass: the war map is 11 dB quieter than the target (median of five wars) |
| `npm run crisis -- --matches=200`, seed 9120001 | USA 51%, Iran 47%, draws 3%; median 18.3 min; before the last change to the simulation, which only spreads a search over several ticks |

The long tests ran one at a time. Beside other heavy programs `test:online3d`, `test:long` and `test:soak` fail for want of computing time.

**Security.** On the same day four agents looked for ways in: the relay, the site, the code with all it is built from, and the live setup. One fault was real: ws 8.23.2 needs six times the computing time of 8.23.4 for messages that arrive byte by byte; the
branch has the newer one. Markup in names, talk, links and backup files did nothing, and no secret is in the files or their history. Not done: an attack of its own on a running relay; there the existing checks (`crisisAbuse.ts`, `relay.ts`) and a reading of most of the code stand alone.
Not played by people yet. Nobody has listened to the new sounds.

### After loop 162

On 2026-12-28. Protocol 46, simulation 110 and the content hash are those of loop 132: these loops changed no rule of the game.

| Measured | Before | After |
|---|---|---|
| Longest freeze at the start of World Crisis | 1,364 and 1,408 ms | 315 and 308 ms |
| Ground pictures on a phone | 3.5 MB | 910 KB |
| Pictures of buildings on a phone | 1.4 MB | 324 KB |
| A phone at 1.6 Mbit/s: what the cover lifts on | after 25 s, at least 12 s of black | after 31 s, the globe and the battlefield |
| Warning of water ahead of the buggy | 0.7 s after it stood | 1.1 to 2.1 s before |

| Run | Result |
|---|---|
| `npm run check:all` | 159 of 159 parts pass |
| `npm run test:corners`, `npm run test:crisis` | Pass: small screens in 143 s, World Crisis with three browsers in 59 s, 11 state hashes compared |
| `npm run test:online3d` | Pass, 10 state hashes compared (waited for its browser slot, so its 424 s say nothing about speed) |
| `npm run test:long` | Pass: 15 minutes, never under 59 frames a second |
| `npm run build` | Succeeds |

Not played by people yet: scripts and agents looked at all of this. The owner's browser is the next judge.

### After loop 132

On 2026-12-27, on one Mac, protocol 45 and simulation 110. The browser tests ran one at a time.

| Run | Result |
|---|---|
| `npm run check:all` and `npm run build`, together | 142 of 142 parts pass in 82 s; the build succeeds |
| `npm run test:online3d` | Pass in 74 s, 10 state hashes compared |
| `npm run test:corners` | Pass in 138 s |
| `npm run test:crisis` | Pass in 62 s: World Crisis with three browsers, 11 state hashes compared |
| `npm run test:long` | Pass, fifteen minutes of a battle of four nations with up to 140 units: lowest 59 fps, at most 291 draw calls and 1.27 M triangles |
| `npm run test:soak` | Pass, three matches in 284 s, no growth of memory beyond its limits |
| `npm run test:play` | Pass: six matches as the USA against Russia on Germany. An AI helper won both on Recruit (10.8 and 10.9 min), won one (13.4) and lost one (17.5) on Regular, and lost both on Seasoned (13.8 each). It won both on Regular after loop 120. Of 70 fights gone to with `Space`, in one the view went to a fight of 9 units instead of 8 |
| `npm run test:sound` | Pass: -16.8 LUFS, no clipped sample |
| `npm run test:war-sound` | **Failed at first:** the war map was 7.6 dB quieter than the target, wanted 8. The last changes to the rules had made that minute at the target quieter. The war over the map now keeps 14% of its loudness instead of 17%: pass, 9.2 dB, and 11 to 15 dB in three other matches |

The suites with a browser ran before that one change of loudness; the checks, the build and both sound tests ran again after it.

**World Crisis**, bots against bots, 400 matches on seeds not used before (200 from 8140001, 200 from 8260001). One standard error of a share is 2.5 points.

| Measured | Goal | Result |
|---|---|---|
| Won by the USA / Iran, draws | 45-55% each | 46% / 51%, 3%. By sample: 44 / 53 and 49 / 49 |
| Median length | 15-25 min | 17.8 and 18.4 min |
| Ended by will / peace | at least three ways | 52% / 48%, by time under 1%. The third way hardly occurs |
| Largest share of a side's weapons on one base | about 10% | 8% on each side |
| A carrier hit / lost | | 95% / 44% of matches |
| Two warships besides the carrier at minute 12, USA / Iran | most matches | 91% / 68% |
| The strait falls at the first possible minute | under half | 20%, always to Iran |
| Longest time an aim stood still while another would have counted | 120 s | 92 s |
| Iran ends with 15 or more ballistic missiles unfired | | 28% |
| Raids that work, USA / Iran | 40% for Iran | 60% / 42% |

Each chair played by the lit step alone, 24 matches a chair from seed 8300001, half on each side. In the same 24 matches the bots alone gave the USA 67% and Iran 29%: a small sample.

| Chair | A decision of its own is lit, USA / Iran | What the lit step costs in will at the end, of 1,000, against the bot |
|---|---|---|
| President | 43% / 42% | -36 (error 232) |
| Finance | 45% / 49% | 162 (183) |
| Defence | 46% / 43% | 44 (176) |
| Ground Forces | 45% / 41% | -217 (189) |
| Navy | 50% / 47% | -114 (199) |
| Air | 61% / 74% | 31 (170) |
| Special Forces | 53% / **38%** | **382** (199) |
| Intelligence | **34% / 35%** | **345** (170) |

Below zero the lit step did better than the bot. Only the last two are about twice their error.

**Battles**, on seeds not used before; "noise" is one standard error.

| Measured | Goal | Regular | Seasoned |
|---|---|---|---|
| `balance`, seeds 412701-412704, five maps, 400 duels a level: share won by each nation, noise 4 | 45-55% | **China 57**, USA 55, Iran 46, Britain 46, Russia 46 | **China 58**, USA 52, Iran 48, Russia 48, Britain 45 |
| Duels longer than 20 minutes; undecided at 30 | under 15%; almost none | 5%; 1 of 400 | 8%; 1 of 400 |
| Won against the level below, seeds 412711-412712, 100 duels, noise 5 | 65-75% | not run | 68% over Regular |
| First starting place, both levels together, 160 duels a map, noise 4 | 35-65% | Germany 45, Britain 55, random 61, **Iran 67, USA 70** | |

`npm run fights -- --seeds=24`, twice the sample of before; its first half repeats the old seeds and gave the same numbers. Twelve against twelve is over in 43 s, at 5.7 tiles. In a lasting battle of that size a
careful driver lives 616 s, a careless one 23 s and one who leaves everything to the tank 22 s (96 rides each). In whole matches at Regular the middle life from the first shot is 141 s, 17 s and 20 s (205, 721
and 590 rides); 21% of the careless rides and 32% of the automatic ones end within 10 s.

`npm run balance -- --mirror --duels=60 --maps=irn,usa`, half of it the duels the places were chosen with: the first place wins 58% at Regular and 47% at Seasoned on Iran, 63% and 65% on the USA (60 duels each, noise 6). `standin` was not run again.

### After loop 120

On 2026-12-26, on one Mac, protocol 43 and simulation 100. The browser tests ran one at a time.

| Run | Result |
|---|---|
| `npm run check:all` and `npm run build`, together | 130 of 130 parts pass; the build succeeds |
| `npm run test:online3d` | Pass in 79 s: a reload, a cut line and a worse line, 10 state hashes compared |
| `npm run test:corners` | Pass in 125 s |
| `npm run test:long` | First run failed, not for speed: seed 1's match is now over after 12.7 minutes. Which match was played also hung on the tick at which the AI took over. The test now starts it at a fixed tick and plays seed 7, which lasts 17 minutes: pass, lowest 60 fps. With seed 6 and up to 196 units, one run had a single frame of 700 ms and read 49 fps at minute 7; a repeat of its first nine minutes held 60 throughout |
| `npm run test:soak` | Pass, three matches in 298 s, no growth of memory beyond its limits |
| `npm run test:play` | Pass: six matches as the USA against Russia on Germany. An AI helper won both on Recruit (10.4 and 10.8 min) and both on Regular (13.4 and 15.1), and lost both on Seasoned (13.8 and 23.1). Of about 70 fights gone to with `Space`, one, of 8 units, was out of the picture: the view went to another of 9 |
| `npm run test:sound` | Pass: -17.0 LUFS, no clipped sample |

Numbers on seeds not used before. "Noise" is one standard error.

| Measured | Goal | Regular | Seasoned |
|---|---|---|---|
| `balance`, seeds 97001-97004, five maps, 400 duels a level: share won by each nation, noise 4 | 45-55% | Russia 55, USA 53, China 51, Britain 49, **Iran 41** | **Russia 59**, USA 52, Britain 50, China 45, Iran 45 |
| Duels longer than 20 minutes; undecided at 30 | under 15%; almost none | 5%; 2 of 400 | 6%; 2 of 400 |
| Won against the level below (200 duels for Seasoned, 100 for Regular) | 65-75% | **100%** over Recruit | **61%** over Regular, noise 4 |
| `balance --mirror`, 60 duels a map: first starting place, both levels together | 35-65% | Germany 45, Britain 35, Iran 55, random 49, USA 58 | Britain at Seasoned alone: 20% of 30 |
| `standin`, seeds 9701-9702, four maps, 40 battles a level | 45-65% at Regular, clearly less at Seasoned | **95%** (Recruit 100%) | **73%**: Britain 8 of 8, China and Iran 6, Russia 5, USA 4 |

Ruthless beats Seasoned in 68% of 100 duels. The mirror duels use the seeds the starting places were chosen with. Of the stand-in's 80 first attacks at Regular and Seasoned, 34% lose two thirds or more of the army; of
its 54 later ones, 54%.

`npm run fights -- --seeds=12`: twelve against twelve is over in 43 s, at 5.7 tiles. In a lasting battle of that size a careful driver lives 687 s, a careless one 23 s and one who
leaves everything to the tank 20 s (48 rides each). In whole matches at Regular the middle life from the first shot is 145 s, 17 s and 22 s (100, 360 and 293 rides); 21% of the
careless rides and 31% of the automatic ones end within 10 s.

### After loop 100

On 2026-12-23, on one Mac, protocol 41 and simulation 92:

| Run | Result |
|---|---|
| `npm run check:all` | 119 of 119 parts pass, about 40 s |
| `npm run test:online3d` | Failed once waiting for the match to plan further ahead, then passed 4 of 4 unchanged. The likely cause, not caught in the act: a slow answer after the reload had already raised the delay to its limit, so it could not rise. The test now asks for the delay the line needs, and passed 3 of 3 |
| `npm run test:soak` | Pass, three matches in 295 s |
| `npm run test:long` | Pass, fifteen minutes of battle, lowest 60 fps |
| `npm run test:corners` | Pass |
| `npm run test:sound` | Pass |
| `npm run balance` | 100 matches: Russia 59%, China 53%, Iran 50%, United Kingdom 49%, USA 40%, each give or take 8 |
| `npm run build` | Succeeds; a skirmish opens and is driven in the built game |

### Online play: attacked on purpose

On 2026-12-27, protocol 46. Three agents tried to spoil a World Crisis for the others. 22 ways worked; all are closed, and each has a case in `server/__checks__/crisisAbuse.ts` that fails on the code before.

| What one person could do | Before | After |
|---|---|---|
| Jam every match of the relay with one chat line of 16 KB, sent again and again | 3 ticks in 20 s | 404 |
| Freeze the war with a reconnect that never catches up | 300 s | 5 s |
| Go silent, leave and join again, for 300 s | 214 s waited | 11 s |
| Stop just short of the limit, for 600 s | 108 s waited | 12 s |
| Vote everybody out with extra tabs | 3 of 3 | nobody |

Still open: the limits count by address. Somebody with several addresses has the patience of the others once for each, and as many voices. Two people in one house share theirs. With one person on each side, nobody can tell whose state hash is false.
