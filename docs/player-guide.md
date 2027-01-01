# New World Order Battlefield: player guide

New World Order Battlefield is a real-time strategy game in the browser, fought on a 3D Earth. You build a base, mine ore, train
an army and defeat the other nations, alone, with friends sharing one nation, or in alliances. You command from above, and
can take the wheel of any of your units. This guide describes the game
as it plays today. Numbers come from the game's data (`src/config`, `src/engine/constants.ts`), and
`npm run test:relay` checks that this guide still matches them (`scripts/checkDocs.ts`).

## 1. Getting into a battle

- **The main menu** opens on your nation's forward base. **Quick battle** starts a battle at once, and the words beside it say
  against whom. Every other page lies over the same scene. Mouse, touch, arrow keys with Enter and Esc, or a gamepad all work.
- **World Crisis** (the first entry): the United States against Iran over the Gulf, a real conflict, fought here by a small cabinet. Pick a
  side and one of eight chairs; bots sit in all the others. **Play** starts at once, **Play with people** joins a crisis that runs or opens one,
  **Friends** makes a room with a code. It has rules of its own: see [section 8](#8-world-crisis).
- **Choose your nation** (**Nation**): it is remembered, the base behind the menu becomes its own, and every way to play uses it.
- **Choose a battlefield** (**Nation**, **Battlefield** tab): the camera lifts to the Earth. Click a country there or its name
  in the panel. Until you pick another it is your nation's homeland. The panel shows terrain, climate and rivals.
- **Quick battle** (or press P): one press into an offline battle there, your nation against one AI nation of the other starting bloc, a different one after each
  battle. On World War you face the other four. The AI starts at Recruit and
  gets harder as you win; under **Level** in the **Battlefield** tab you can choose one level for every quick battle.
- **Find players** (**Multiplayer**): online. It finds an open room or starts one and takes you to the
  room with your nation. If another commander already leads that nation you get the next free one.
- **Custom battle**: pick the nation, the map, the weather and how strong the
  opponents are. **Enemies and allies** opens alliances, more AI nations and partner nations. It remembers your last setup.
- **Daily operation** (the card at the lower right): a one-click battle that changes every UTC day: a superpower against an AI
  superpower from the other starting bloc. After a battle the card also offers a rematch.
- **Campaign**: eight linked operations around the Earth, from a first landing in Australia to a
  world war, led by whichever nation you have chosen. Each has its own map, weather, hour, start and objective. Under
  **Level** you choose how strong the rivals are: Recruit to begin with, Regular or Seasoned. Winning at any level opens the next
  operation, and the campaign shows your best time and the hardest level you won. After a defeat above Recruit the report offers the
  same operation one level easier. A quick
  win earns a star; where the goal is to survive, that takes defeating every rival. The operation panel shows how long the star can still be earned. The globe shows the route and how far you are. Once the last operation is won, the
  report leads to the first star still open. Your profile counts operations and stars. Progress is kept on this device.
- **Play with friends / Join with a code** (**Multiplayer**): a private room. When you
  invite, choose **Same team** (friends join your nation and share its roles; an AI opponent joins with them if
  there is no other nation yet) or **Versus** (they lead their own nation). Friends who type the code lead their own nation.
  The code stands large at the top of the room. The host can open the room to everyone in Multiplayer.
- In a room you see your nation with its four roles, the other nations and the chat. Press **Ready up**; the battle
  starts when everyone is ready and enough nations have joined (AI nations count). If something changes after you
  were ready, the room says what and the button reads **Ready again**.
- Reloading the page or losing the connection is not fatal: you can rejoin your seat for about 15 s
  ("Reconnecting to your battle…"). If a teammate is still playing, the battle then goes on without you
  but your seat is kept for another 45 s, so a sleeping laptop can still come back. Choosing **Leave** in
  a battle surrenders your seat. (In World Crisis bots take over instead: section 8.)
- If another commander stops responding, the battle waits for them. After 10 s a **Continue without them**
  button appears on the waiting banner: the battle goes on at once, and they can still rejoin their seat for a while.

### Your first ten minutes

1. **Start.** Press **Quick battle**. The camera comes down from space to your base. The line at the top says what wins the
   battle and where the enemy headquarters is.
2. **Follow Field orders** (bottom left). It names one building at a time: Power Plant, Ore Refinery, Barracks, Gun Turret,
   War Factory. Press its **Build** button and it goes up on a good spot. To pick the ground yourself, use its build card:
   a red outline means it cannot stand there. A click on a Barracks, a War Factory or any other
   building that makes something opens the cards with what it makes; a click on the ground folds them.
3. **Drive something.** At the start, and at two more quiet moments, a prompt offers you a unit; **V** takes you into one at any time. **WASD** drives, the mouse
   aims, a click fires, **Q** is the unit's ability. **E** moves you to the next unit and **Esc** takes you back above.
4. **Keep the base growing from the driver's seat.** **B** puts up the building your base needs next, **Z** opens all the
   build cards, and your income carries on.
5. **Train five combat units**, more if you can pay for them. Shift + click a card queues five. Field orders then asks for a
   second refinery and a Radar Dome, and for an army of several kinds that leans on your nation's best unit (section 2).
   While it grows, **Send 7 units** (or as many as it says) sends part of it to the event on the map; they do the job and come home by themselves.
6. **Attack.** When Field orders shows **Attack**, press it (or **E** in the command view): your army moves up from line to line,
   the last one outside the enemy's reach, then goes in together. Units you train while it gathers follow it. Before your army is
   strong enough the line says how ready it is, in percent, and the button says **Attack early**. How many depends on the level: about 20 tanks of $500 to begin with against Recruit,
   34 against Regular, 44 against Seasoned and 52 against Ruthless; a rifleman counts for less than a tenth of one. His defences and every army of his you have
   seen raise it; what he has just lost lowers it, and so does time from minute 9 on. **Scout** sends one
   fast unit to look first. Train tanks first, then the missile troops and long-range guns the orders ask for. Ride
   along with **V**. "An even fight" means that this level has about as much as you: go, but keep training. While it fights, a
   ready support power that helps it gets a button of its own: Airstrike on what stands in its way, Emergency Repair, Paratrooper Drop.
7. **Defend.** When the base is under fire and your army stands elsewhere, Field orders shows **Defend**: one press calls every
   fighting unit home. It does the same for a harvester under fire. Units caught in a fight without orders get **Attack** and
   **Pull back**. After pulling back, **Attack** stays quiet until the army is home or clearly stronger.
8. **Win** by destroying every enemy building, and the truck that can set up a new base (the MCV). After a defeat, or a battle given up, the card gives one tip from what happened and
   offers the same battle against an easier AI.

### Four ways to look at the war

| View | Get there | What it is for |
|---|---|---|
| Globe | **O**, or zoom all the way out | See where bases and armies are on the Earth; click one to fly down to it |
| Command | **Esc**, or zoom in from the globe | Build, select and give orders from above |
| Third person | **V**, or zoom in on a selected unit | Drive a unit from over its shoulder |
| First person | **V** again, or zoom in once more | See through its eyes; **V** goes back over its shoulder, **Esc** to the command view |

**Graphics** (in **Menu** during a battle): Auto, High, Med, Low or 2D. Auto suits most machines and draws less when frames come
slowly. 2D is the flat map; it has no globe and no driving. The game uses it by itself in a browser without WebGL2.

## 2. Nations

Five superpowers are playable. Each builds its own real weapons and has two passive traits,
one unique unit, one superweapon and two support powers. Traits rest on geography, economy and industry only (background in
[country-facts.md](country-facts.md)).

| Nation | Traits | Unique unit | Superweapon | Support powers |
|---|---|---|---|---|
| United States | Air Dominance (aircraft cost -25%, damage +30%); Rapid Construction (structures build 15% faster, cost -12%) | F-35B (jet that hits ground and air) | B-2 Strike (a row of heavy bombs on a small area) | Airstrike, Recon Drone |
| China | Manufacturing Scale (infantry cost -12%, train 20% faster); Standardised Kit (tougher riflemen, structure cost -3%) | QLU-11 Grenadier (body armour and quick grenades) | Y-20 Airborne Drop (an infantry company by parachute) | Paratrooper Drop, Recon Drone |
| United Kingdom | Naval Tradition (naval HP +20%, build 15% faster); Intelligence Network (all units sight +1, damage +13%) | L115A3 Sniper (long-range marksman, good against vehicles too) | Storm Shadow Salvo (cruise missiles on a wide area) | Airstrike, Paratrooper Drop |
| Russia | Winter Hardened (infantry HP +6%, vehicle armour +5); Heavy Industry (power +25%, structure cost -11%, build time +10%) | Tornado-S Rocket Battery (twelve rockets with a wide splash) | Iskander Salvo (steep missiles on the widest area, long charge) | Airstrike, Paratrooper Drop |
| Iran | Energy Reserves (power +15%, aircraft cost -10%, ore yield +1%); Steel and Vehicle Industry (vehicle cost -9%) | Fajr-5 Rocket Launcher (four very big rockets) | Shahed Wave (drones fall for 12 s and wear down whoever stays inside) | Airstrike, Emergency Repair |

**How to play each nation.** The Nation panel shows the first three; Field orders trains the army for the plan:

| Nation | Strong at | Weak spot | Try first | Plan |
|---|---|---|---|---|
| United States | Rifles that outrange all others, helicopters, heavy single hits. | Costly units: every loss hurts. | Riflemen at full reach, then an Airfield for Apaches. | Build an Airfield early and lead every attack with Apache helicopters. |
| China | Squads that train fastest, tanks that open fire first, wide salvos. | Thin helicopters and boats. | Many riflemen early, then quick Type 15 tanks. | Tanks in front take the fire, and QLU-11 Grenadiers beside them break up squads. |
| United Kingdom | Seeing first, thick armour, hunting aircraft. | Slow tanks, and guns with a short reach on land. | A Jackal to find the enemy, Challengers to break him. | L115A3 Snipers outrange most tanks. Send many, with a few Challengers to take the fire. |
| Russia | Cheap riflemen, tanks in numbers, missiles that reach far. | Each unit alone is outgunned. | Two squads and a BMP-3, then T-90M tanks together. | Send T-90M tanks in numbers, and let Tornado-S batteries break the base from afar. |
| Iran | Low prices, and jeeps and boats with rockets. | Thin armour: what is hit falls quickly. | Safir jeeps at a lone tank, from behind. | Keep Fajr-5 launchers behind your tanks and shell every defence before you close in. |

**Each nation's own weapons.** The kinds are the same for everybody, so what you learn with one nation helps with the next. The
card shows the kind large, the real name under it, and what is special about it:

| Kind | United States | China | United Kingdom | Russia | Iran |
|---|---|---|---|---|---|
| Rifle squad | M7 Rifleman (longest reach) | QBZ-191 Rifleman (trains fastest) | L85A3 Rifleman (sees furthest) | AK-12 Rifleman (cheapest rifle) | Masaf-2 Rifleman (hardest hit) |
| Missile troops | Javelin and Stinger Trooper (hits the roof) | HJ-12 Missile Trooper (quick top attack) | NLAW and Starstreak Trooper (aircraft hunter) | Kornet and Verba Trooper (outranges tanks) | Toophan and Misagh Trooper (cheap long reach) |
| Scout | JLTV (toughest scout) | Mengshi CSK-181 (shoots from afar) | Jackal 2 (fastest scout) | Tigr-M (quick gun) | Safir Jeep (hunts tanks) |
| Light armour | M2A4 Bradley (missile for tanks) | Type 15 Light Tank (quickest tank) | Warrior (toughest) | BMP-3 (breaks buildings) | Makran (cheapest armour) |
| Main tank | M1A2 Abrams (stops two rockets) | Type 99A Tank (longest reach) | Challenger 2 (thickest armour) | T-90M (comes in numbers) | Karrar (cheapest tank) |
| Artillery | M142 HIMARS (fastest launcher) | PHL-16 Rocket Artillery (far and wide) | Archer 155 mm Gun (fires and leaves) | Tornado-S Rocket Battery (wide splash) | Fajr-5 Rocket Launcher (heavy rockets) |
| Air defence | Sgt Stout (rapid missiles) | PGZ-09 (also hits ground) | Stormer HVM (longest reach) | Pantsir-S1 (heavy missiles) | Majid (cheapest guard) |
| Attack helicopter | AH-64E Apache (heavy missiles) | Z-10 Attack Helicopter (narrow and fast) | Wildcat with Martlet (hits aircraft too) | Ka-52 (longest reach) | Toufan (cheapest gunship) |
| Patrol boat | Mark VI Patrol Boat (rapid guns) | Type 022 Missile Boat (hardest hit) | River-class Patrol Ship (slow but tough) | Raptor Patrol Boat (armoured cabin) | Seraj Speedboat (fastest boat) |
| Warship | Arleigh Burke Destroyer (guns and missiles) | Type 055 Destroyer (toughest ship) | Type 45 Destroyer (guards the sky) | Admiral Gorshkov Frigate (longest reach) | Moudge Frigate (cheapest warship) |
| Drone team | Archer FPV Team (deep into jamming) | FPV Flight Team (sends three) | Strike FPV Team (fastest drones) | KVN Drone Team (nothing jams it) | Army FPV Team (cheapest to send) |
| Its drone | Archer FPV (deep into jamming) | Flight FPV (comes in threes) | Strike FPV (fastest drone) | KVN "Prince Vandal" (nothing jams it) | Army FPV (cheap to lose) |
| Missile battery | Patriot Battery | Hongqi-9 Battery | Sky Sabre Battery | S-400 Battery | 3rd Khordad Battery |

The names are of real types, the numbers are the game's own. In a World Crisis each side has the names and the looks of its own
weapons. Both fight with the same common numbers, but for four pairs ([section 8](#8-world-crisis)), and so do partner countries. Engineers, harvesters and construction vehicles do the same work for everybody.

**Active protection.** The M1A2 Abrams shoots the first two rockets or missiles fired at it out of the air: two lamps on its turret show
what is left. Both come back once nothing has hit it for 20 s. Tank shells and artillery get through, so
answer it with tanks, or with many missile troops at once. An M2A4 Bradley fires its gun at soldiers and
light vehicles and a missile at main tanks; that missile an Abrams stops too.

**Air defence vehicles** (War Factory, after the Radar Dome) shoot at aircraft from further away than most helicopters can fire. Two among your tanks
are enough. Only China's PGZ-09 also fires at soldiers on the ground; the others need tanks beside them, and Field orders does not
count them for an attack. AI nations build some once they have seen your aircraft.

**FPV drones.** The Barracks trains a drone team after the Radar Dome: one, and with the Tech Center three (China two). Each launch
costs money, about $85, and somebody on your side has to see the target.
- **From above:** press **I** or the **Drones** button and click an enemy, or select a team and right-click him. The nearest ready team
  answers. The words at the cursor say beforehand how it will go, from what you know: "Gets through", "Will be jammed" or how far too
  far it is. After three launches at one target the team waits for your word. It never sends a drone by itself.
- **By hand:** ride the team (**V**) and fire. The drone goes where you look and always flies on; **Q** is a boost. Close to the target
  fire again to strike: from then on nothing can jam it and the side it hits counts, the rear most, but it hardly turns any more. **Esc** lets it fly on alone.
- **Against drones:** an air defence vehicle shoots them down, and Sgt Stout, PGZ-09 and Pantsir-S1 also jam them close by. A Radar Dome jams in
  a wide circle, riflemen, scouts and gun turrets fire at them, and an Abrams stops one as it stops a rocket. The Russian drone flies on a thread of glass, which no
  jammer stops. Best of all, find the crew: it is slow and weak.
- Recruit AIs have no drones. A custom battle can be fought without: **FPV drones** in its settings.

**Partner countries.** Germany, Japan, Australia and Brazil are not playable, but they take part in two ways:
- **Partner grant** (online rooms with "Partners" on): your nation's President picks one small bonus in the
  lobby. Engineering Partnership (Germany, vehicle HP +8%), Robotics Partnership (Japan, vehicle speed +8%) and
  Resource Partnership (Australia, ore yield +8%) are open to the Atlantic–Pacific bloc; Riverine Logistics
  (Brazil, naval cost -10% and speed +10%) and Domestic Supply Chains (structure cost -5%, the default) are open
  to everyone. Several nations may pick the same partner.
- **Partner nation** (custom battles with alliances): "+ Partner nation" adds one of them as a whole AI nation with
  its own traits. It joins the side with fewer nations.

**Support powers** need a structure and recharge on a timer: Recon Drone (Radar Dome; reveals a wide area for
20 s), Airstrike (Airfield; a bomber run hits a small area hard), Paratrooper Drop (Radar Dome; a rifle squad
onto ground you can see), Emergency Repair (Construction Yard; restores 40% health in an area).

**Airlift** (every nation, Construction Yard, 300 credits, 75 s): flies one armed land unit from your own land to
explored ground outside enemy borders. While you ride, **Y** takes you and your unit back to where your last one
fell, or to the front. A unit under fire cannot fly (the button says what it waits for), and nobody lands next to an enemy in view.

**Superweapons** need a Superweapon Site and charge for 5 min (Iskander Salvo: 6 min 15 s). Strikes and damage fields hit everything in
the area except your allies, including your own units.

**Base defences.** The Gun Turret (after the Barracks) and the Missile Emplacement (after the Radar Dome) shoot
hostile units in range. They do not extend your build zone or your territory.

## 3. Roles: sharing one nation

Up to four commanders can share a nation (the host sets "Seats per nation", 1-4). They share one base, one
treasury and one army, and split four roles:

| Role | Commands |
|---|---|
| President | Support powers and the superweapon, diplomacy, assigning roles, the partner pick; can also build the Superweapon Site |
| Premier | Construction (every structure), the MCV, repair and sell |
| Mining Command | Harvesters; engineers, transports and recon buggies (shared with the Chief of Defence); refineries and naval yards; the mining rally point; repairs mining structures and captured tech buildings |
| Chief of Defence | Combat units and their rally points |

- Default split by seat count: 1 seat holds all four; 2 seats: President + Chief of Defence / Premier + Mining
  Command; 3 seats: President + Mining Command / Premier / Chief of Defence; 4 seats: one role each.
- In a room each role has a row with its job and its holder. Press **Take** to choose one (stand down first if you
  are ready); roles nobody chose are assigned automatically, to the seat with the fewest. While others in your nation
  have claimed nothing, you may claim at most your share (4 divided by the seats in the nation, rounded up). "Mining
  Command alone is a light role."
- Controls you cannot use stay visible but dimmed, with "Held by <name> (<role>)".
- In the battle the President can **Assign role** to a teammate. Any teammate can **Claim vacant role** when its
  holder has left or has given no order for 3 min.
- When a commander leaves, their roles pass to the next teammate. A nation with nobody left is defeated
  1 min later (at once if every remaining manned nation is already allied, or when the last commander
  deliberately leaves).

## 4. Diplomacy and alliances

Alliances exist only in the alliance modes (online setting "Alliances", "Alliances" cards of a custom battle). Press
**B** to open Players: it shows your alliance, every nation and what you can do about each. Only the President
acts; others see the same drawer and can send the President a suggestion, which arrives in chat with an
**Open Players** button.

- **Allies** share vision, never shoot each other, do not block each other's building spots, and win together.
  Credits, power, tech and superweapons stay separate. Right-clicking an ally moves alongside it.
- **Propose** an alliance to a nation; it stays open for 1 min. **Accept** or **Decline** incoming offers.
  Two crossed proposals count as an accept. You can have at most 2 offers out at once. On wide screens an offer
  you have not answered stays pinned under the Players button until it runs out; on phones the Players button
  turns amber and counts the offers.
- **Cancel** your own offer (10 s cooldown before you can offer the same nation again). A decline, or a
  **Veto** by any member of either alliance, blocks the pair for 1 min.
- Alliances grow one nation at a time (two alliances never merge), up to half the nations, rounded up
  (2 of 3 or 4, 3 of 5). At least one nation must always stay outside any alliance, so a battle is never won by
  signing a treaty.
- **Leave** an alliance after at least 1 min in it: press and hold the button (with a keyboard, press it twice).
  This cannot be undone. You leave after a 30 s notice, counted down on screen for both sides. During the notice shared
  vision ends, your former allies may already fire on you, and you may not fire on them until the notice ends.
  After leaving you cannot ally with those former partners again for 3 min; any other nation is open to you.
- **Starting blocs.** Atlantic–Pacific Partnership: United States, United Kingdom (partners Germany, Japan,
  Australia). Eurasian Partnership: Russia, China, Iran. Brazil is non-aligned. This is "Starting alignment
  loosely based on present-day agreements; not a judgement." When a bloc has more nations than the alliance
  size allows, its highest-slot members start alone (the host can reorder slots).
- AI Presidents accept offers from their own bloc when the rules allow, never leave or veto, and in Open
  diplomacy propose to a bloc mate, one nation at a time.

### Alliance modes

| Custom battle | Online setting | What happens |
|---|---|---|
| Free-for-all | Free-for-all | Every nation for itself. No alliances. The default. |
| Open diplomacy | Open diplomacy | Everyone starts alone. Propose alliances in the battle; AIs court their bloc mates. |
| Balanced blocs | (custom battle only) | Start in your bloc with even sides; extra bloc members start alone. |
| Starting blocs | Starting blocs | Start allied with your real-world bloc, even if the sides are uneven. Alliances can change. |
| Locked blocs | Locked blocs | Start in your bloc; alliances can never change. |

In a custom battle, Starting blocs and Locked blocs are greyed out when there are more nations than the map has
spawns, and play as Balanced blocs.

## 5. AI difficulties

From easiest to hardest: Recruit, Regular, Seasoned, Ruthless.

Expect company about three minutes in: the nearest AI enemy sends a small raid (two units on Recruit and Regular, three on
Seasoned, four on Ruthless), even across the oceans of World War. Your starting units can meet a Recruit raid. Later raids
may come from the others in turn.

With three sides or more the AI nations take turns: each goes for another rival, two at most for whoever leads by far, and they let a
beaten AI nation recover for the first twelve minutes. You get no such mercy.

On World War, Japan and the United Kingdom the war is at sea too. From Regular up, AI nations build a Naval Yard and a small
fleet (up to two warships on Regular, five on Seasoned, eight on Ruthless) and shell bases near the coast. Seasoned and
Ruthless also land soldiers by transport while their army attacks over land. When warships lie off your base, Field orders say
so and offer what stops them. Their warships outrange a Gun Turret; aircraft and missile troops sink them,
and patrol boats escort them against aircraft. Your own ships are cheaper and stronger than the lobby's base figures on every map:
40% cheaper, 30% faster to build, 40% more health and 30% more damage.

| Level | How it plays |
|---|---|
| Recruit | Slow decisions, a small probe after about 4½ minutes, then small waves and one big attack at about 9 minutes, no support powers. Keeps a modest army and builds one Gun Turret. The place to learn: following Field orders wins. |
| Regular | First attack around 4½ minutes, then waves every 2 minutes that grow slowly, no support powers. From about 7 minutes up to eight artillery pieces come with them. A gentle level: a script that presses every Field order as soon as it lights up won 96 of 100 battles against one nation, 20 with each nation. Another, which takes ten seconds over each step, won 16 of 240: speed counts here. Scout, keep Gun Turrets up, mix tanks with artillery, and attack when your army is the stronger one. |
| Seasoned | A real step up from Regular. First attack around 4 minutes, then bigger waves every 2½ minutes, uses support powers, superweapon strikes from about 12 minutes. |
| Ruthless | Seasoned's timing with quicker decisions, more harvesters, bigger waves, and a bank spent on its best units; uses powers and its superweapon from the start. Goes all in only with twice your army. |

Before a larger attack the AI's units gather in a line some way short of you, tanks in front and artillery behind, and then
come together. Shell or raid that line while it forms, or use the time to set up your own.

From Regular up, an AI goes in with everything it has when its rival has lacked a refinery or a harvester for three minutes
and has no more units than it, when its rival has no income left and a much smaller army, or, from
minute 9 on, when it clearly outnumbers the rival's army and defences together. The longer the war, the smaller the lead it
asks for. While you still earn and hold your ground behind Gun Turrets, you can come back. If nothing can
bring your income back, Field orders offers **Attack** and **Give up**; after two minutes without income, army or money for a unit it says
that the battle is lost. An AI also goes in with everything once a rival has
neither a harvester nor a building left that trains units, as soon as it is a little stronger than what he has left.

An AI on your side helps defend allied bases near its own and sends its waves at your enemies.

## 6. Maps

The host (or you, in a custom battle) picks the theatre. A map needs one spawn per nation, AI nations included.
World Crisis has a map of its own, the Gulf from Iraq to Pakistan.

| Map | Size | Spawns | Character |
|---|---|---|---|
| Random map (random) | 64×64 | 8 | Rocks, ponds and central ore; new every battle. |
| Australia | 128×128 | 4 | Vast outback, long coastlines, ore far apart. |
| Japan | 128×128 | 4 | Narrow island chain, tight fronts and beaches. |
| Germany | 128×128 | 4 | Compact heartland split by river fords. |
| United States | 128×128 | 4 | Contiguous states, wide east–west front. |
| United Kingdom | 128×128 | 4 | Great Britain north to south, coastal fights. |
| Brazil | 128×128 | 4 | Huge interior, rivers and highland passes. |
| Russia | 160×160 | 6 | Long east–west steppe belt, northern coasts and river lines. |
| China | 128×128 | 6 | Broad plateau west, river plains and a long eastern coast. |
| Iran | 128×128 | 6 | Rugged plateau ringed by ranges, gulf coast to the south. |
| World War | 224×128 | 8 | The whole Earth. Nations start at home, some elsewhere in a war of three or more; armies cross at the real straits. |

Two nations of equal strength win about equally often from either of the first two starting places. In an online room the first nation's side is drawn, and
two rivals who meet again in a new room after the battle change sides.

A five-nation battle needs World War, Russia, China, Iran or the random map. Every map has neutral tech buildings
(Oil Derrick, Field Hospital, Radar Tower) that engineers capture, and Border Checkpoints that widen your
territory while your ground units hold them.

**Weather and time.** Every battle has its own start hour and its own weather, which changes every five minutes or so:
clear, overcast, rain, snow or blown dust, as the country's climate allows. All players see the same. It changes the
picture only, never speed, sight or damage. At night bases light their yards, vehicles drive with headlights, and flares
go up over fighting you can see. The Low graphics setting leaves out the night lamps, puddles and lying snow.

**Things to fight over.** Every minute or two something turns up away from the bases, announced ahead of time and marked
on the battlefield, the minimap and the compass of a unit you drive:

| Event | What to do | Prize |
| --- | --- | --- |
| Supply drop | Drive or walk over the five crates | $500 each |
| Downed satellite | Have a unit alone at the crash site for 12 s | $1,200, and you see the whole map for 45 s |
| Ore convoy | Destroy the four trucks before they are across | $700 each |
| Supply corridor | Be the only side inside the ring | $40 a second while you hold it |

Do it from inside a unit and it pays half as much again, and a satellite is taken twice as fast. AI nations go for the same
prizes. New battles against the AI have these events; online the host can switch **Map events** off.

## 7. Winning and losing

- A nation is defeated when it has no structures, no armed units and no MCV left.
- **Remnant surrender:** when a nation loses its last structure, a clock starts. With no MCV it surrenders
  45 s later, and its remaining units are removed. With an MCV left it has 2 min to deploy it (deploying
  stops the clock). Regaining any structure in time resets the clock. You never have to hunt the last
  stragglers for minutes; the HUD tells you when only remnants are left.
- **No way back:** a nation that has no Construction Yard, no MCV, nothing to build an MCV in and no refinery with a
  harvester has lost its base too, even if a power plant still stands: the same 45 s run.
- **A long war:** from minute 14 on every weapon does 15% more damage to buildings, and 15% more again each minute, up to
  150%. A message says so when it begins. It holds for every side: whoever wins a battle then can finish the war with it.
- The battle ends when every nation still alive is in one alliance. Every member of that alliance wins,
  including members who were defeated earlier ("Allied victory"). A defeated member sees "Your nation has
  fallen. Your alliance fights on." while the battle continues.
- If nobody is left, the battle is a draw.

**Medals and driver rank.** The results card and your profile show what you have earned: twelve medals, a driver rank
(Cadet to Ace) from the kills you make while driving, and mastery of each unit type (3, 10 and 25 driven kills). They
come from what happened in your battles, never expire, change nothing in a battle, and stay on this device. Clearing
the battle history in Settings clears them too. **Settings > Data** saves the whole record as a file (**Back up record**) and takes it back, here or
in another browser (**Restore record**); it asks before it replaces what is there.

## 8. World Crisis

Two countries far apart are at war, so nobody drives a tank from one capital to the other. They fight with aircraft, missiles, drones and
ships, and on land only where a neighbour lets them in or a coast can be taken. There is no ore, no power grid and no base to build up:
the bases stand from the start and money comes by itself. The conflict, the coasts, borders and distances are real; what happens in a match is invented. **The real crisis** on the choosing screen says what
has happened so far, with its sources and the day it was last checked.

**How it is won.** Each side has a **will to fight**, shown at the top. A side whose will is gone has lost. After 25 minutes the side
with more of it wins; less than 5% apart is a draw. From minute 5 the Presidents can also make peace: a truce is a draw and is
possible while the wills are at most 30% apart, and only a side under 30% can accept that it lost. No bot gives up while a person sits in its cabinet.

| What happens | Your will |
|---|---|
| A carrier is lost | -18%, and 1% for each tenth of its strength on the way there |
| A fleet anchorage or the command centre is lost | -11% / -5% |
| They reach a war aim | -11% for the United States, -9% for Iran |
| You reach a war aim | +10% |
| An aircraft is lost; its crew is not found; its crew comes home | -1%; -1.5%; +2.5% |
| A base is sabotaged | about -1% |
| The war drags on, from minute 12 | a little, then more from minutes 17 and 21 |

Every loss of forces and bases also gives the other side a third of it back, roughly. What you lose stands in one red row: what it was, what it cost, and a press goes there. Click your will to see what it was lost to.

**War aims.** The President chooses one and can change it after 90 seconds; what was done for it is kept. Time counts from
minute 3, and at half way the enemy is told. The line at the top says what it still waits for.

| Aim | Reached when |
|---|---|
| Keep the strait open (United States) / Close the strait (Iran) | your ships hold the Strait of Hormuz, with none of theirs in it, for four minutes in all. Mines and troops ashore can close it to them, but only ships hold it |
| Break their strike forces | 36% of their air bases, launchers and warships are destroyed |
| Cut off their trade | their trade stays under 70% for four minutes |
| Build a coalition | three neighbours (five for the United States) have opened their bases to you for four minutes |
| Take a foothold (United States) | you hold a post on the strait for two minutes |
| Push them out (Iran) | they have the bases of three neighbours at most for three minutes |

**The eight chairs.** You see at most six cards of your chair, and one lit line with the best next step: **Z** or a press does it, and
your chair's name gives way for a moment to what was done and when it is there. A gold ring on the War map shows where the step goes. While you save up, it
names something free that helps now: a base to look at, a unit to ride, troops to gather. A line in
grey only says what you wait for, or what your war aim still takes, and **Look** opens its list. Whatever a chair does not hold, a bot does; you can take its chair or give yours back at any time (**B**).

**Four weapons that differ.** Everything else is the same on both sides; these are of equal worth, but not alike. A card says it in a few words.

| | United States | Iran |
|---|---|---|
| Scout (no card: the Ground Forces order it in their list of troops) | JLTV: takes many hits, a machine gun for soldiers | Safir Jeep: cheap and fast, its rockets hunt tanks and fear soldiers |
| Drone team (no card: Order and Send in the same list) | Archer FPV Team | Army FPV Team, with the same numbers |
| Main tank | M1A2 Abrams: stops two rockets, then needs 20 s of rest | Karrar: cheaper, so there are more of them |
| Missile boat | Mark VI: slower, with thicker sides | Zolfaghar: fast, a little cheaper, with thin sides |
| Point defence | Sgt Stout: many shots at once, best against a swarm of drones | Majid: fewer shots, but it reaches further out; helicopters pass it |

| Chair | What it does | Cards |
|---|---|---|
| President | War aim, neighbours, peace | War aim, Envoy, Base rights, Hypersonic (ready every 7 minutes), Peace, Cabinet |
| Defence Minister | Air defence, repairs, new bases | Point, Medium and Long range batteries, Radar, Outpost, Repair all |
| Finance Minister | Who gets how much | Budget, Grant, Trade, Aid, Convoy |
| Ground Forces | Tanks, infantry, landings | Infantry, Tanks, Artillery, Landing, Dig in, Volunteers |
| Navy | Fleet, sea lanes, mines | Boat, Destroyer, Submarine, Cruise, Mines, Sweep |
| Air and Missile Forces | Everything that flies at the enemy | Drones, Cruise, Ballistic, Jets, Patrol, Buy |
| Special Forces | Raids and rescue | Sabotage, Watch, Rescue, Guide |
| Intelligence | Finding, deceiving, persuading | Satellite, Trace, Drone, Influence, Decoy, Guard |

**Money, store, ready.** The Finance Minister splits the income between six services. Each buys from its own purse into the **store**; bases,
ships and launchers load from there, and what is **ready** can go now. Nothing in a purse helps anybody, so ask Finance if yours is empty.

**What is uncovered.** The Defence Minister's **Bases** say for each one when a strike arrives, how many batteries reach it and what they have left, or that it has
no cover, the most urgent first. The button beside it mends that: **Alert**, **Cover** (a battery next to it), **Engineers** or **Repair**.

**Attacking.** Press a card, then the target: the strip shows the time, the known batteries, about how many get through for the number you chose, and what it costs you
with a neighbour. What is sent together arrives together, and with another strike if you choose so.

| Weapon | Price | What it is good for |
|---|---|---|
| Drone | $70 | Slow and cheap. Empties their batteries before something better comes |
| Cruise missile | $260 | Low and precise, follows a ship |
| Ballistic missile | $420 (Iran $240) | Very fast; only long-range batteries stop many |
| Strike jet | $1,300 (Iran $1,900) | The heaviest blow, and it comes back, if it is not shot down |
| Hypersonic missile | the President's | Gets through more than nine times in ten |

- Few weapons at a well-kept battery are wasted: half of all drones or more are shot down. Send many, or several kinds at once.
- When its target is gone, a drone, cruise missile or jet goes on to the nearest other one your side knows.
- Launchers and submarines are hidden until they fire or somebody comes close. Satellites, Trace, scout drones and teams find them; destroyers
  hunt submarines, and submarines hunt destroyers and carriers. See-through ships and launchers stand where they were last seen.
- One battery on its way brings a raid helicopter down more often than not. Sabotage, Watch and Rescue say how likely they work, with the batteries you
  know of counted; the lit step offers a rescue only where the way is open enough, and else asks the Air chair to strike what guards it.
- Batteries run out of interceptors. They refill by themselves from money set aside for it, then from the Defence purse.
- Iran has more missiles and drones, the United States more jets and a carrier that cannot be replaced. Both get weapons and ships from home during the war.

**Neighbours.** Ten states around the Gulf each have a goodwill towards you. From 25 they let you fly over, from 45 use their bases, from
65 they supply you; Oman and Pakistan ask more for bases. Envoys, calls, trade, aid, and answers to their offers raise it. Strikes on their soil, flights without leave, uninvited troops and mines
in their sea lane lower it. When it falls 15 below what a base needs, they close it after a minute's notice. Between minutes 4 and 11 of every war one firm friend of each
side falls out with it: the first President to answer has it. Two of your units in a host's country make it feel safe.

**Nothing to order?** The bar turns grey and says what comes and when: the money for the next ship, weapons that are loaded, a strike to watch. Ships in port are
mended from the Navy's money: **Sea lanes** lets you pay a new ship first. Troops you posted stay at their post for two minutes.
A service that runs dry again soon after a gift is better served by a larger share of the income: the bar offers it to the Finance Minister. **Look** follows his convoy.

**With people.** Up to eight on a side. You can join a war that runs until minute 14. Bots answer when you ask a chair for something (**B**, a phrase
or a mark on the map). Each button of the Cabinet names the best place for it now ("Strike Shiraz"); press the name of the chair for other places and other requests. The talk board (**I**) says which place its words and marks go to, with a gold ring on the map: click or tap another one. "Let us talk peace", "Save interceptors" and "Wait for me" are answered with how things stand: a bot signs no truce for you. Whoever loses the connection is replaced by bots after a few seconds and gets the chairs back on return; so is a page too slow to keep pace. Press a name in the talk, or open the
Cabinet, to **Mute** somebody: lines, marks and requests are gone. **Remove** asks the others to vote a person out;
in a private room the host decides that alone for his own side.

**Watching it.** The **War map** shows the whole theatre from space; the wheel brings you down to the battlefield. Point at a mark to read its name and health; on a phone the first tap reads it, the second goes there. Upright, **View** beside the talk opens the four views, so that nothing lies on the sea. **Space** goes to a strike and shows the blow, your own first. **V** rides along with it. The results
say why it ended, three things done in your own chair and one to try there next, what each side lost its will to and the best number of every other chair; **Again** and **Change sides** start the next war.

What to expect: between bots both sides win about equally often and a war lasts about 18 to 20 minutes. No person has tested the balance yet.

## 9. Sound

- Sound starts **muted**. The first key or click on the title screen turns it on, unless you choose **Start without sound**. After that use the
  speaker button or **M** (in a battle too). Your choice is saved.
- In World Crisis the war is a far murmur on the War map and opens up as the camera comes down.
- The mixer (speaker button or `/settings`) has Master, Music, Effects, Voice and Interface volumes. Defaults:
  master 80%, music 50%, effects 80%, voice 90%, interface 60%.
- Sound pauses when the tab is hidden or the window loses focus. "Play in background" (off by default) keeps an
  unfocused but visible window audible.

## 10. Controls

**Settings > Graphics** has **Reduced motion** (it stills the camera, the menus and the signs in battle; at first it follows your device) and
**Map colours** (by side: you blue, allies teal, enemies red; or by player), which **C** also changes in a battle.

**P** pauses a battle against bots on a unit too. With no fight to show, **Space** goes to an alert of the last half minute; with none it says so.

Press **?** or **F1** in a battle for the Controls card. It opens on the tab for what you are doing (Command, Build, Riding or Gamepad) with
the dozen keys you need; **Every key** there lists the rest. Touch devices get their own gestures (see *Touch* below). On desktop the setting
"Simple controls" (on for newcomers, that is until five battles are finished, World Crisis not counted; switch it in `/settings` or on the card) lets a left-click give orders: on the
ground it is an attack-move (armed units fight what they meet on the way), on an enemy an attack. A right-click gives orders
with or without the setting: on the ground and on the minimap a plain move, on an enemy an attack; **Esc** lets go of the selection. Tapping the ground on touch is an attack-move too. The tables below are the classic controls
("a build card" is the unit's card in the Build panel, bottom right; in a small window the **Build** button opens it), then what Simple controls change.

How the view turns while you ride a unit is set under `/settings`, Controls: **Look speed** (25% to 300%) and **Invert look** (push forward
to look down) hold for the mouse, a finger and a gamepad alike. Look speed is in the battle's
menu too, and counts at once. **Full screen** is under Graphics in the settings and in the battle's menu, where the browser has it (an iPhone does not). In Chrome and Edge a short Esc still belongs to the battle; hold it to leave the full screen.

| Key | Action |
|---|---|
| Q | Select all combat units |
| G | Attack-move |
| E | Attack with your army (the Field orders Attack) |
| Shift + E | Pull the attack back to base (the Field orders Pull back: there during every attack, bright once it is being lost) |
| Z | Build cards: number keys pick (again: next tab) (Esc or a click on the map folds them and gives 1-9 back to control groups; the **Build** button opens them to stay) |
| J / K / L | Aim a support power, or the superweapon (L) |
| Y | Airlift: a unit to a place you pick; riding: you, to the front or back to where you fell |
| T | Aim the next ready power (superweapon first) (T again: the next one) |
| I | Send a drone: then click an enemy (Esc or right-click: not after all) |
| X | Stop: hold position |
| Ctrl / Alt + 1-9 | Assign group |
| 1-9 | Select group (twice: centre) |
| F | Deploy |
| U | Unload transport |
| R | Repair mode |
| V | Ride a unit; riding: first person or third person (Esc: back) |
| N | Sell mode |
| O | Out to the globe and back |
| Click / drag (globe) | Fly down to that place or army / turn the Earth |
| B | Players and diplomacy |
| H | Centre on base |
| Space | Show the largest fight, whole (none: go to the latest alert) |
| WASD / arrows | Pan the map |
| Arrows / Enter (placing) | Move the outline of a building / build it there |
| P | Pause (against the AI) |
| [ / ] | Game speed (against the AI) |
| M | Mute sound |
| C | Colours: team / you-ally-enemy |
| Esc | Cancel, deselect; with nothing left, the menu |
| ? / F1 | This card |
| WASD (riding) | Drive the way you look |
| Q (riding) | Unit ability: smoke, sprint, dash, siege, flares or repair |
| E / Shift + E (riding) | Next unit / next kind of unit |
| R (riding) | Drive on by itself to the place you look at; steer to take over |
| B (riding) | Do what your base needs next: put up a building or train units |
| G (riding) | Take over the unit under fire, or drive to the latest attack or event |
| 1 / 2 / 3 (riding) | Squad: follow me (twice: call every idle unit) / attack my target / hold here |
| Z (riding) | Build without leaving the unit: number keys pick |
| Click as a drone team (riding) | Launch a drone and fly it; close to the target: strike |
| Tab (riding) | Whole map or close up (needs radar) |
| Gamepad | Left stick moves the map under the pointer, right stick zooms, A selects, sends, attacks and builds, B cancels, X army, Y drive a unit, LB show the fight, RB aim a power, R3 Airlift, Start menu, Back globe, D-pad left build, up base, right attack, down stop, L3 deploy |
| Gamepad (riding) | Sticks drive and aim, RT fire, LT sight, A ability, X next, Y view, B back, LB help, RB drive on, Back whole map, Start menu, R3 Airlift, D-pad squad, D-pad left build |

| Mouse | Action |
|---|---|
| Click | Select unit or building |
| Drag | Box-select (combat units first) |
| Double-click unit | Select its type on screen |
| Right-click | Move or attack |
| Right-click ally | Move alongside it |
| Shift + right-click | Queue waypoints |
| Right-click (factory selected) | Set its rally point |
| Right-click derrick (Engineer selected) | Capture it: +$450/min |
| Right-click minimap | Move there (needs radar) |
| G, then click minimap | Attack-move there |
| Shift + click | Keep placing structures |
| Shift + click a build card | Queue 5 of that unit |
| Ctrl / Cmd + click a build card, or its ↻ | Keep training it (repeat) |
| Right-click a build card | Cancel one |
| Two-finger scroll / middle-drag | Move the map |
| Pinch / mouse wheel | Zoom: out to the globe, in to the selected unit |
| Mouse (riding) | Aim: click or Space fires, right button is the sight |

With Simple controls on (units or a factory selected):

| Simple controls | Action |
|---|---|
| Click ground | Attack-move (units fight on the way) |
| Double-click ground | Move (retreat, no fighting) |
| Ctrl / Cmd + click ground | Move (retreat, no fighting) |
| Click enemy | Attack it |
| Click ground (factory selected) | Set its rally point |
| Shift + click ground | Queue waypoints |
| Right-click ground | Move (retreat, no fighting) |

How armies fight: units choose different targets, keep their distance and spread into a line, so two equal armies fight for
half a minute or more. Telling several units to shoot at one target still wins the fight. A vehicle takes 20% less from
a straight shot into its front and 40% more into its rear, whoever fires; artillery shells and warship guns make no difference.

Watching a fight from above: **Space** flies to a view of the largest one your units are in, and a second press on an alert to that alert's own. A fight too wide for the screen is shown where most of it is. Your units stand on a blue
ring, allies between teal brackets and enemies on a red diamond with a red triangle over them. An army of more than eight on the attack
is not left selected, so the fight is not hidden under its marks: **Q** selects it again. Trees duck around units and
under the pointer. Black smoke over burning wrecks and distant thunder tell you from afar where a battle is.

Fighting well from the driver's seat: hit a vehicle in its flank (+15%) or rear (+45%); its hull turns slower than
its gun. Stand still for a second until the brackets close round the crosshair (+12%). Your own
aim carries a straight-firing gun further than the unit shoots on its own orders (a tank: 10 tiles, not 6), but a long shot
does less, down to half and hardly anything to buildings; "LONG SHOT" under the crosshair says how much. Use **Q** when you are
hit: soldiers sprint, scouts dash, tanks and ships lay smoke, artillery digs in, aircraft drop flares, and engineers,
harvesters, MCVs and transports repair themselves and the vehicles, ships and buildings around them.

Use the ground: rock and buildings stop bullets, rockets and tank shells, yours and those fired at you, so back
behind them to reload. Artillery, destroyers and aircraft fire over them. Enemies come round to find you. You cannot
drive through an enemy vehicle or ship, but a heavy vehicle you drive (tanks, harvesters, walkers) crushes enemy soldiers.

What the picture over the crosshair says: a white cross is a hit, a yellow one a rear hit, a red one a kill, and the
number is the damage done (turn the numbers off in the Menu). The ring closes as the gun reloads. A circle beside a moving target is
where it will be when your shot lands; holding on the circle counts as holding on the target. Red wedges point at
whoever is hitting you, thin orange ones at a near miss. When the hull is critical, break off.

Who aims at you: brackets stand round the triangle of every enemy in sight that aims at you, and thin red dashes on the ring
point at those beside and behind you. Turrets and missile sites are named. Before anybody fires, a line says how many
guns ahead reach you, and "NO COVER: BACK OFF" when several aim at you in the open. When two or more do, or your hull is low, a green shield marks the nearest ground they cannot
hit, with the distance in tiles, if there is any within seven; when it is behind you, an arrow beside the shield points there. A shell on its way to you draws a red circle where it will land.

Staying alive in there: keep your front to the enemy and other tanks beside you, so that they draw some of the fire. Artillery and
warship shells aimed at you take about a second and a half to land, and are aimed ahead of you on your present course: turn or
brake and they miss, drive straight on and they hit. Standing still, any way will do.
Gunners need time to find your range: their first hits do 15% of their damage, and all of it after 45 seconds under fire, or 15 if
you stand still. The hull panel shows how far they are. Eight seconds without a hit, and they have lost it again: fight, break off, come back. Turrets know the
ground in front of them and other players aim for themselves, so neither needs any time.
Smoke halves the damage and makes enemies look for another target. Pull back at a third of your health: eight seconds without being hit
or firing, and the crew mends 2% a second, with or without your hands on the keys. The hull panel counts down to it. Standing still in the open, or driving straight in, still ends quickly.
With no enemy in sight within 13 tiles, not hit and not firing for five seconds, a tank, soldier or ship you drive goes 70% faster ("ROAD SPEED" in the hull panel),
so the way back to the fight is short.
**V** with nothing selected puts you in a sound tank near the fight, and in a soldier only when there is no vehicle. Trees, wrecks and friends
that stand between you and your unit fade or draw in.
**R** drives there by itself. Until your army is ready for the enemy HQ it offers a map event, a neutral building or a look-out. Badly hit on the
way, your crew falls back behind the army and mends the hull; those who follow you fight on, and **R** takes you back to them.
You are still the general in there. Armed units within 9 tiles are your squad: **1** has them follow you, **2** attack
what you aim at (or go where you point), after which they fall in again if they were following, and **3** hold here. Call the units of an attack under way with **1** and you lead it. Following, they also answer whoever shoots at you. The round map shows the
ground around you, ahead always up; the squad under orders has a white ring. With radar, **Tab** shows the whole map.
On both maps the blue diamond is your base, a red one is where an enemy started, and a white ring marks who is being hit. Enemy units are triangles there, yours and your allies' are dots.
**Z** opens the build cards and the number keys pick: buildings go up at a good spot in your base, units join the
queue. **G** puts you in another of your units that is under fire. When yours is lost, the screen says what hit it and from where, how long you lasted
and what you destroyed; choose one of up to three to go on with
(**1-3**); after 6.5 seconds the first one is taken for you. **Esc** goes back to the command view.

Online battles add **Enter** (chat; Tab switches between nation, allies and all) and **Alt + click** (ping the
map for your side).

### World Crisis

World Crisis ([section 8](#8-world-crisis)) has cards for your chair in place of the build deck. The other keys above stay, except those for
Field orders and support powers. **Space** watches a strike, **H** goes from the War map down to your base, and **Esc** undoes one thing at a time: the
armed card, the open panel, then the map. In a chair without units **V** rides along with a strike of yours, and again goes on to a ship.
On a phone tap a card, tap the place to see what it would mean, and tap again to send.

| Key | Action |
|---|---|
| 1-6 | Your cards: press one, then the place |
| Z | Do the next step that is lit |
| I | Talk to your side: 1-8 say a phrase, a mark goes to the named place with the gold ring |
| B | Cabinet: ask a chair, or take one from a bot |
| U | Neighbours (with a loaded transport: unload) |
| 7-9 | Select group (twice: centre) |

### Touch (phones and tablets)

| Gesture | Action |
|---|---|
| Drag | Move the map (flick to glide) |
| Pinch | Zoom (two fingers also pan) |
| 3rd / 1st buttons | Ride the selected unit: stick drives, drag aims |
| Tap unit | Select it |
| Double-tap unit | Select its type on screen |
| Hold, then drag | Box-select units |
| Tap ground / enemy | Attack-move or attack |
| Move, then tap ground | Move (retreat, no fighting) |
| Tap ground (factory selected) | Set its rally point |
| Tap derrick (Engineer selected) | Capture it: +$450/min |
| Hold | Clear selection |
| Tap a structure card, then tap the map twice | Place a structure (the first tap shows where it goes, the second builds it) |
| Tap power, tap target | Fire a support power |
| Drones button, tap enemy | Send a drone |
| Tap a unit card | Queue one of that unit |
| Tap − on a unit card | Cancel one |
| Tap ↻ on a unit card | Keep training it (repeat) |
| Hold a build card | Read what it does |

On a unit the thumbs do the rest:

| Touch | Action |
|---|---|
| Hold Fire, then slide | Fire and aim with the same thumb |
| Gold order at the top left | Do it: build or train what it says |
| Build | The build cards; Close or a tap on the picture puts them away |
| Squad (small upright phones) | Opens Follow, Attack and Hold |
| Menu (three bars) | Stops a battle against the AI; closing it puts you back on your unit |

The top row shows funds, power, the clock, **Players** (two figures and the number of nations left) and **Menu** (three bars). The bottom row holds the buttons below;
what you have selected appears just above it, one tile for each kind with how many there are and their health (tap a tile to keep only that kind),
beside what it can do. The view buttons (**Globe**, **Command**, **3rd**, **1st**) step aside while the minimap is open.

| Button | Action |
|---|---|
| Army | Select all combat units |
| Base | Centre on your base |
| Map | Open or close the minimap (needs a Radar Dome): tap or drag it to move the camera |
| Pause | Pause / resume (against the AI) |
| Chat / Ping | Online only: open the chat (tap the channel to switch); ping a spot for your side |
| Build | Opens the build cards over the lower half of the screen (the right half when the phone is sideways), with **Repair** and **Sell**. It closes when you pick a structure, so you can see where to place it |
| Move / Attack / Stop / Deploy | Orders for the selected units: move without fighting, attack-move, hold position, unpack an MCV |
| Menu | Sound, all controls, game speed (against the AI), graphics, full screen, look speed, damage numbers, which thumb fires (left-handed: the stick, the build button and the fire button change sides) and leaving the match |
