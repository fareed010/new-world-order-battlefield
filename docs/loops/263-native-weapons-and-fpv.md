# Native weapons and an FPV drone force

Design, 28 December 2026. Read against commit 8c248917 (`SIM_VERSION` 112, `PROTOCOL_VERSION` 46). Nothing in it is built.

**How far to trust the numbers**
- **Run** in throwaway scripts on the real `Simulation`: how many drones arrive (section 2), the traps named "seen in a run".
- **Calculated only:** unit values, jamming, hits to kill, flight times. All are first values; rounds 13 and 32 judge them.
- **Not tried by anybody:** how a flight feels, above all online. Round 2 exists to find out before anything depends on it.
- "Looks" come from general knowledge. Whoever models checks reference pictures first.

## 0. The decisions

1. **Every nation builds its own weapons under their real names,** in the same nine slots, so that nobody learns a new tech tree. Each differs from the others in something a player feels.
2. **The difference starts in the first minute.** Each nation has an early trait on its riflemen or its starting units.
3. **Unit ids stay.** `heavy_tank` remains the id; Russia's is called T-90M, has its own numbers and is drawn and heard as `heavy_tank@russia`. Start units, ship rules, saved insignia, scripts and World Crisis go on working without a lookup of "what this nation has instead of X". Tornado-S and Fajr-5 keep the ids `volna_battery` and `zagros_battery`.
4. **Every card shows the role large and the name small:** "Main tank", under it "T-90M", and one trait in at most four words: "Cheap", "Stops two rockets", "Outranges tanks".
5. **Two new units for everybody:** an air defence vehicle and a drone team. The answer to drones ships in the same release as the drones.
6. **A drone never picks its own prey, no hidden dice decide, and every counter is visible.** Because nothing is random, the game can tell the player before he launches whether his drone will be jammed.
7. **Radio or cable is the nation's character.** Russia flies on a cable that nobody can jam; the other four use radio.
8. **World Crisis gets different weapons too,** as pairs of equal worth. Names and looks come first, numbers in a round of their own.
9. **Two flags in the match settings,** `nativeArms` and `drones`. Without them a match plays exactly as today.

**Real type names are used,** as native weapons were asked for. `docs/country-facts.md` does not forbid them; today's special units have invented ones. No makers' names, badges, real people, real incidents, or claims about who is better.

**"Native" is taken as far as the facts allow.** Britain's Archer gun and NLAW are Swedish designs, and Wildcat is British-Italian; the Archer card says "in British service". Several Iranian types are home-built from foreign designs.

## 1. The nations

**How to read the numbers.** `cost / health / armour % / speed / damage / ticks between shots / range`, before national bonuses, `longGuns` (+1 range for all) and `bigFights`, which are added on top as today. 20 ticks are a second; speed 256 is a tile per tick. **Value** is strength for the money against today's shared unit (1.00), from `sqrt(damage per second x effective health) / cost` with guesses for range, speed, splash, top attack and targets.

**The value is a starting point, not a proof.** Equal money of one slot against another is lopsided already today: in 12 fights a pair, main tanks win 21 (USA), 21 (China), 65 (UK), 54 (Russia) and 100% (Iran). So single slots are only held near today's table, and fairness is judged in whole matches. Round 13 stopped holding slots near today's table, because even slots do not make even matches.

**What round 13 measured** (these numbers, all pairs, five maps, seeds 9900-9909 that nothing was tuned on; "before" is 400 matches a level, give or take 4). Percent of matches won, an undecided one counted as half:

| Level | Matches, noise | USA | China | UK | Russia | Iran | Median |
|---|---|---|---|---|---|---|---|
| Recruit, before | 400, 4 | 51 | 81 | 82 | 22 | 14 | 20.7 min |
| Recruit | 600, 3.2 | 47 | 51 | 56 | 48 | 49 | 30 min, the limit: 437 undecided |
| Regular, before | 400, 4 | 71 | 54 | 35 | 27 | 63 | 13.6 min |
| Regular | 1000, 2.5 | 53 | 50 | 47 | 47 | 53 | 14.4 min |
| Seasoned, before | 400, 4 | 60 | 57 | 60 | 28 | 46 | 15.2 min |
| Seasoned | 1000, 2.5 | 46 | 56 | 53 | 48 | 48 | 15.7 min |
| Hard, world map only | 160, 6.2 | 38 | 69 | 9 | 74 | 59 | 12.1 min |

- **The cause at Recruit was the AI, not a weapon.** Its army cap counted heads, so a nation of dear units got the larger army. With `nativeArms` it counts money (`AI_ARMY_UNIT_PRICE` in `config/ai.ts`).
- **Judged again after five prices changed** (rocket troopers of the USA and UK, JLTV, Bradley, L115A3), on fresh seeds: Recruit USA 60, China 48, UK 56, Russia 39, Iran 47 (500 matches, noise 3.5); Regular 57, 50, 44, 47, 52 and Seasoned 54, 52, 51, 53, 41 (500 each). Russia at Recruit and Iran at Seasoned are still low.
- **Judged once more,** Recruit unchanged on 1000 fresh matches (noise 2.5): 55, 48, 59, 43, 45. Seasoned with one more harvester, 383 matches (noise 4): 53, 44, 53, 54, 46. Russia's missile troops then went from 308 to 295: 45% at Recruit on the same seeds as the 43 (400 matches), 48 at Regular and 54 at Seasoned (200 each, noise 3.5).
- **Recruit against Recruit ends now:** 458 of 500 matches were over by minute 25. Only where no person plays (`AMONG_AI_DIFFICULTIES`): with the same all-in attack a slow beginner won 22% of 320 battles instead of 39%.
- **Seasoned beats Regular in 76% of 200 fresh matches** (noise 4; 64% before), with one more harvester. Hard beats that Seasoned in 70%, with four more harvesters and Seasoned's rarer, larger waves (62% before).
- **The world map, pairs with equal weapons,** 160 matches a level, noise 6: Regular USA 44, China 33, UK 47, Russia 70, Iran 56; Hard 70, 22, 57, 42, 59. The UK's place won 6 to 15% before; it, Russia and the USA start elsewhere now (`starts` in `world.json`).
- **Whom an AI attacks with three sides or more** (`worthAttacking`): they take turns, two at most go for a leader, and a beaten AI nation may recover until minute 12. Three nations on the map of Iran: Russia won 67% of 24 matches before and 29% now.
- **A war of three or more has starting places of its own on the world map** (`manyStarts`: Russia 68,26, Iran 50,66, USA 184,56). Five nations, own weapons, 40 matches a cell on the same fresh seeds, noise 8 (USA, China, UK, Russia, Iran): Regular 12, 0, 82, 0, 0 before and 5, 0, 38, 32, 12 now; Hard 50, 0, 35, 0, 0 before and 58, 0, 20, 2, 15 now. The stand-in as one of the five won 16 of 20 at Recruit before and 20 now, 10 and 11 at Regular.
- **Open: China wins no war of five,** and the USA more than half at Hard. The USA's army comes over the Bering Strait past China, Russia's and Iran's come from the west, so China's stops growing at minute 6. The south coast (88,68), behind the western mountains (80,56) and the south-east coast (92,64) changed nothing.
- **Open: duels on the world map at Hard,** 200 matches, noise 5.6: USA 71, China 40, UK 52, Russia 17, Iran 71.
- **Open: single slots.** For equal money, above 80%: China's rifles 96, UK patrol boats 99, warships 87 and light armour 82 (missile troops are down from 90 to 39), USA helicopters 82, China's light tank 81. USA light armour, missile troops and rocket trucks win 0 or 1%, also after they became cheaper.

**Not in the columns**
- **Sight** (base): L85A3 7, Jackal 10, Mengshi 9, River class 10, the rest as today. Whatever fires straight sees at least as far as it shoots; air defence vehicles see as far as their longest weapon.
- **Training time:** QBZ-191 60 ticks, AK-12 80, other rifles 100 as today.
- **Damage by class:** Bradley 110% on heavy armour (drawn as its missile), BMP-3 110% and Challenger 2 125% on buildings.
- **Top attack:** Javelin, HJ-12 and NLAW do 100% whatever side they meet. Kornet and Toophan do 80 / 100 / 140% front / flank / rear, like every straight shot today.
- **Range by target** where it differs: Starstreak 8 against aircraft; Kornet and Toophan 6 against buildings, so that no trooper outranges a Gun Turret; Toophan's partner Misagh 6 against aircraft.
- **Ships against aircraft:** all five large ones (8, 8, 11, 7, 6 as in the tables), and all patrol boats but Iran's. `navies` adds 2 to every range of a large ship, so `rangeVs.air` in its row is **2 lower than the table** (Gorshkov: 5).
- **Starting units:** Iran starts with one Safir jeep and two riflemen instead of three riflemen; its engineer stays.

### USA
**Few, dear, exact.** Strong at: long rifles, helicopters, one hard hit. Weak at: numbers, every loss hurts. Try first: riflemen at full reach.

| Id | On the card: role, then name | Today | Native (value) | What the player feels | Look | Sound |
|---|---|---|---|---|---|---|
| rifleman | Rifle squad: **M7 Rifleman** | 100 / 125 / 0 / 15 / 15 / 20 / 4 | 103 / 125 / 0 / 15 / 19 / 24 / 5 (1.08) | **Early trait:** reach 5, a tile more than any other rifle; slow, hard shots | AR shape, long suppressor, big optic; sand kit | deep suppressed thump, slower |
| rocket_trooper | Missile troops: **Javelin and Stinger Trooper** | 300 / 100 / 0 / 14 / 45 / 40 / 6 | 322 / 108 / 0 / 14 / 84 / 72 / 6 (0.99) | Top attack: full damage whatever side it meets. One heavy hit, long reload | fat tube with end caps and a square sight; Stinger tube on the back | soft cough of the launch, then the motor |
| recon_buggy | Scout: **JLTV** | 400 / 220 / 10 / 45 / 12 / 11 / 4 | 442 / 312 / 15 / 40 / 12 / 12 / 4 (1.02) | Survives a mine or a rocket; slowest scout | tall 4x4, V hull, roof gun | diesel, .50 machine gun |
| light_tank | Light armour: **M2A4 Bradley** | 700 / 400 / 25 / 29 / 40 / 27 / 5 | 845 / 400 / 25 / 29 / 23 / 15 / 5 (0.82) | 25 mm chain gun; at heavy armour it fires its TOW missile (110%) | today's USA light tank is close: tall box, TOW pack; check turret | fast chain gun; missile when the target is heavy armour |
| heavy_tank | Main tank: **M1A2 Abrams** | 1200 / 700 / 35 / 20 / 70 / 40 / 5 | 1340 / 770 / 40 / 21 / 88 / 48 / 5 (1.07) | Active protection: two charges, two lamps on the turret; each stops a rocket or drone. Both come back after 20 s without being hit | today's USA main tank; add protection boxes on the turret | turbine whine instead of a diesel; dry 120 mm crack |
| artillery | Long-range fire: **M142 HIMARS** | 900 / 250 / 10 / 18 / 90 / 80 / 11 | 1145 / 240 / 8 / 30 / 110 / 104 / 11 (0.79) | One exact salvo at 11, then drives off fast | 6x6 truck, armoured cab, ONE pod of six: new model | six launches in a ripple |
| attack_helicopter | Attack helicopter: **AH-64E Apache** | 1200 / 350 / 15 / 41 / 35 / 16 / 5 | 1240 / 370 / 18 / 40 / 56 / 27 / 6 (1.05) | Heavy missiles at reach 6; the USA's aircraft bonus makes it cheap for what it does | tandem cockpit, chin gun, dome over the rotor: close to today's | four-blade rotor |
| gunboat | Patrol boat: **Mark VI Patrol Boat** | 600 / 400 / 20 / 30 / 25 / 20 / 5 | 600 / 390 / 18 / 36 / 17 / 12 / 5 (1.07) | Fast gun boat, hits air | 26 m, stepped cabin, guns fore and aft | 25 mm bursts, fast diesel |
| destroyer | Warship: **Arleigh Burke Destroyer** | 1600 / 1100 / 45 / 16 / 90 / 55 / 8 | 1700 / 1150 / 45 / 16 / 104 / 60 / 9 (1.10) | All-rounder: land at 9, aircraft at 8 | raked mast, eight-sided panels | 127 mm gun |
| talon_vtol | Jet: **F-35B** | 1600 / 300 / 15 / 60 / 50 / 30 / 6 | 1540 / 300 / 15 / 60 / 50 / 30 / 6 (1.04 of today's) | Hunts aircraft and hits the ground; needs the Tech Center | see rounds 15-17 | see rounds 15-17 |

### China
**Before its row:** the passive in `countries.ts` sets a rifleman's health to 140, whatever the row says. It has to become a `unitModifier` of +15 first; `arsenal.ts` refuses the row until then.

**Quick and in one blow.** Strong at: fast start, salvos, drones in threes. Weak at: thin light vehicles. Try first: many riflemen early, then Type 15.

| Id | On the card: role, then name | Today | Native (value) | What the player feels | Look | Sound |
|---|---|---|---|---|---|---|
| rifleman | Rifle squad: **QBZ-191 Rifleman** | 100 / 125 / 0 / 15 / 15 / 20 / 4 | 98 / 124 / 0 / 15 / 12 / 16 / 4 (1.06) | **Early trait:** trains in 3 s instead of 5; light, quick shots; +15 HP stays its passive | conventional rifle, drum on one man; green-brown | light, quick bursts |
| rocket_trooper | Missile troops: **HJ-12 Missile Trooper** | 300 / 100 / 0 / 14 / 45 / 40 / 6 | 295 / 106 / 0 / 14 / 42 / 38 / 6 (1.09) | Top attack, lighter hit, fires nearly twice as often | tube with the sight at the side; FN-6 on the back | shorter launch cough |
| recon_buggy | Scout: **Mengshi CSK-181** | 400 / 220 / 10 / 45 / 12 / 11 / 4 | 410 / 240 / 12 / 44 / 14 / 14 / 5 (1.06) | Sees and shoots a tile further | flat-nosed armoured 4x4, digital camouflage | heavy machine gun |
| light_tank | Light armour: **Type 15 Light Tank** | 700 / 400 / 25 / 29 / 40 / 27 / 5 | 640 / 386 / 24 / 35 / 41 / 27 / 5 (1.12) | Quickest tank in the game | today's China light tank fits | 105 mm, higher crack |
| heavy_tank | Main tank: **Type 99A Tank** | 1200 / 700 / 35 / 20 / 70 / 40 / 5 | 1060 / 650 / 34 / 23 / 66 / 41 / 6 (1.15) | Gun-launched missile: outranges every tank by a tile | today's China main tank fits (arrowhead turret) | 125 mm, autoloader clank |
| artillery | Long-range fire: **PHL-16 Rocket Artillery** | 900 / 250 / 10 / 18 / 90 / 80 / 11 | 1185 / 280 / 10 / 17 / 88 / 98 / 12 (1.04) | Reach 12 with a wide splash; dear and slow | 8x8 with TWO pods: new model | ten launches, long ripple |
| attack_helicopter | Attack helicopter: **Z-10 Attack Helicopter** | 1200 / 350 / 15 / 41 / 35 / 16 / 5 | 1040 / 295 / 14 / 46 / 32 / 15 / 5 (1.06) | Fast and narrow, light armour | very thin tandem body: new model | five-blade, higher rotor |
| gunboat | Patrol boat: **Type 022 Missile Boat** | 600 / 400 / 20 / 30 / 25 / 20 / 5 | 560 / 290 / 10 / 36 / 66 / 104 / 7 (1.28) | Eight missiles as one blow, thin skin | catamaran in blue splinter paint: new model | missile launch, water jets |
| destroyer | Warship: **Type 055 Destroyer** | 1600 / 1100 / 45 / 16 / 90 / 55 / 8 | 1900 / 1350 / 46 / 16 / 120 / 66 / 9 (1.11) | Toughest and dearest ship; aircraft at 8 | smooth closed bow, one integrated mast: new model | 130 mm gun |
| jade_guard | Grenadier: **QLU-11 Grenadier** | 540 / 265 / 20 / 13 / 30 / 16 / 5 | 625 / 230 / 20 / 13 / 26 / 16 / 5 (0.75 of today's) | Body armour and quick grenades; lighter than the Jade Guard was, or China wins at every level | see rounds 15-17 | see rounds 15-17 |

### United Kingdom
**Tough, steady, sees first.** Strong at: seeing, armour, hunting aircraft. Weak at: speed, reach on land. Try first: Jackal to find, Challenger to break.

| Id | On the card: role, then name | Today | Native (value) | What the player feels | Look | Sound |
|---|---|---|---|---|---|---|
| rifleman | Rifle squad: **L85A3 Rifleman** | 100 / 125 / 0 / 15 / 15 / 20 / 4 | 99 / 130 / 0 / 14 / 17 / 22 / 4 (1.05) | **Early trait:** sees 7 tiles instead of 5, so it finds the enemy first; steady shots | bullpup: magazine behind the grip | steady single shots |
| rocket_trooper | Missile troops: **NLAW and Starstreak Trooper** | 300 / 100 / 0 / 14 / 45 / 40 / 6 | 278 / 93 / 0 / 16 / 60 / 49 / 5 (1.20) | NLAW close (5), top attack; Starstreak far: aircraft at 8, the longest of all troopers | fat green tube, no sight box; three darts against aircraft | sharp crack, no long motor |
| recon_buggy | Scout: **Jackal 2** | 400 / 220 / 10 / 45 / 12 / 11 / 4 | 390 / 185 / 8 / 52 / 20 / 16 / 4 (1.04) | Fastest scout, open top, sees furthest | open 4x4, gun ring, long nose | high diesel, .50 machine gun |
| light_tank | Light armour: **Warrior** | 700 / 400 / 25 / 29 / 40 / 27 / 5 | 780 / 490 / 28 / 27 / 30 / 21 / 5 (0.99) | Toughest light vehicle | TRACKED, boxy, bar armour: rework of today's | 30 mm, slow heavy beats |
| heavy_tank | Main tank: **Challenger 2** | 1200 / 700 / 35 / 20 / 70 / 40 / 5 | 1385 / 800 / 42 / 16 / 74 / 43 / 5 (0.97) | Thickest armour; HESH shells break buildings (125% instead of 80%) | today's UK main tank fits | rifled 120 mm: long low boom, squash hit |
| artillery | Long-range fire: **Archer 155 mm Gun** | 900 / 250 / 10 / 18 / 90 / 80 / 11 | 884 / 270 / 14 / 26 / 83 / 54 / 10 (1.23) | Quickest rounds, shortest reach of the five (10); ready and gone. Swedish design: the card says "in British service" | 6x6 dumper chassis, long gun in a cover: new model | three rounds close together |
| attack_helicopter | Attack helicopter: **Wildcat with Martlet** | 1200 / 350 / 15 / 41 / 35 / 16 / 5 | 1090 / 345 / 15 / 45 / 24 / 11 / 5 (1.16) | Many small missiles, also at aircraft and drones | small utility body, racks at the sides: new model | light quick rotor, short hisses |
| gunboat | Patrol boat: **River-class Patrol Ship** | 600 / 400 / 20 / 30 / 25 / 20 / 5 | 690 / 520 / 22 / 24 / 30 / 22 / 5 (1.03) | Slow but tough, sees far, hits air | long flat stern, 30 mm: new model | 30 mm beats, ship diesel |
| destroyer | Warship: **Type 45 Destroyer** | 1600 / 1100 / 45 / 16 / 90 / 55 / 8 | 1640 / 1020 / 45 / 17 / 80 / 52 / 8 (1.02) | Aircraft at 11, the furthest of all ships; weaker against land | tall pyramid mast with a spinning ball: new model | 114 mm gun; missile for aircraft |
| highland_ranger | Sniper: **L115A3 Sniper** | 600 / 200 / 5 / 14 / 44 / 28 / 8 | 660 / 180 / 5 / 14 / 30 / 28 / 8 (0.73 of today's) | Outranges tanks at 8; one hit is lighter than the Highland Ranger's | see rounds 15-17 | see rounds 15-17 |

### Russia
**Mass and reach.** Strong at: cheap riflemen and tanks, long missiles, a drone nobody can jam. Weak at: each unit alone. Try first: two squads and a BMP-3.

| Id | On the card: role, then name | Today | Native (value) | What the player feels | Look | Sound |
|---|---|---|---|---|---|---|
| rifleman | Rifle squad: **AK-12 Rifleman** | 100 / 125 / 0 / 15 / 15 / 20 / 4 | 80 / 112 / 0 / 15 / 11 / 16 / 4 (1.10) | **Early trait:** cheapest rifle and trains in 4 s: comes in numbers, falls sooner | AK line, curved magazine | dry AK bursts |
| rocket_trooper | Missile troops: **Kornet and Verba Trooper** | 300 / 100 / 0 / 14 / 45 / 40 / 6 | 308 / 118 / 0 / 11 / 67 / 60 / 7 (1.08) | Reach 7 against vehicles and aircraft, 6 against buildings; hits plates like a gun, so front hits do less; slow feet | long tube on a low stand, fired from one knee | loud launch, long hiss to the hit |
| recon_buggy | Scout: **Tigr-M** | 400 / 220 / 10 / 45 / 12 / 11 / 4 | 408 / 218 / 8 / 47 / 10 / 8 / 4 (1.09) | Quick gun, thin plates | tall square 4x4 with a bonnet | PK or 12.7 mm remote gun |
| light_tank | Light armour: **BMP-3** | 700 / 400 / 25 / 29 / 40 / 27 / 5 | 648 / 335 / 20 / 30 / 52 / 31 / 5 (1.02) | Biggest gun on a thin hull; good on buildings | today's Russian light tank is this vehicle; TWO barrels | 100 mm thump with 30 mm rattle |
| heavy_tank | Main tank: **T-90M** | 1200 / 700 / 35 / 20 / 70 / 40 / 5 | 1030 / 590 / 32 / 22 / 60 / 37 / 5 (1.02) | Comes in numbers. Not the cheapest: Karrar costs less after Iran's discount | today's fits; add the cage roof | 125 mm, autoloader clank |
| volna_battery | Long-range fire: **Tornado-S Rocket Battery** | 1100 / 300 / 10 / 18 / 70 / 90 / 10 | 1040 / 300 / 10 / 18 / 84 / 100 / 12 (1.14) | Reach 12, wide splash, slow reload: saturates a place, does not pick out a unit | 8x8 with TWELVE round tubes: rework of Volna | twelve-tube ripple |
| attack_helicopter | Attack helicopter: **Ka-52** | 1200 / 350 / 15 / 41 / 35 / 16 / 5 | 1190 / 395 / 20 / 37 / 64 / 32 / 7 (1.14) | Reach 7, slow | two rotors one above the other, no tail rotor: new model | double beat of the stacked rotors |
| gunboat | Patrol boat: **Raptor Patrol Boat** | 600 / 400 / 20 / 30 / 25 / 20 / 5 | 540 / 340 / 28 / 40 / 20 / 17 / 5 (1.00) | Armoured cabin, 40 speed | 17 m, wedge cabin: new model | 12.7 mm, racing diesel |
| destroyer | Warship: **Admiral Gorshkov Frigate** | 1600 / 1100 / 45 / 16 / 90 / 55 / 8 | 1280 / 860 / 42 / 18 / 138 / 96 / 10 (0.96) | Small hull, longest reach over land (10), hardest single hit; aircraft at 7 | smooth pyramid mast: new model | 130 mm gun or missile |

### Iran
**Cheap swarms.** Strong at: price, jeeps and boats with rockets, the cheapest drones. Weak at: armour, aircraft, jamming. Try first: Safir jeeps at a lone tank.

| Id | On the card: role, then name | Today | Native (value) | What the player feels | Look | Sound |
|---|---|---|---|---|---|---|
| rifleman | Rifle squad: **Masaf-2 Rifleman** | 100 / 125 / 0 / 15 / 15 / 20 / 4 | 95 / 134 / 0 / 15 / 24 / 31 / 4 (1.10) | Hard slow 7.62 mm shots. **Early trait of the nation:** starts with one Safir jeep | AR shape in tan, short magazine | heavy battle-rifle crack |
| rocket_trooper | Missile troops: **Toophan and Misagh Trooper** | 300 / 100 / 0 / 14 / 45 / 40 / 6 | 280 / 95 / 0 / 13 / 55 / 44 / 7 (1.13) | Reach 7 for the lowest price, 6 against buildings and aircraft; frail; front hits do less | TOW-like tube on a low stand, fired from one knee | wire-guided whirr |
| recon_buggy | Scout: **Safir Jeep** | 400 / 220 / 10 / 45 / 12 / 11 / 4 | 310 / 130 / 0 / 50 / 40 / 42 / 5 (0.97) | A jeep that kills tanks: fast, cheap, no armour | open little jeep, tube on the back: new model | petrol engine, rocket launch |
| light_tank | Light armour: **Makran** | 700 / 400 / 25 / 29 / 40 / 27 / 5 | 662 / 340 / 18 / 30 / 27 / 18 / 5 (0.95) | Cheapest fighting vehicle, thin | long flat boat hull, small turret: rework | 30 mm bursts |
| heavy_tank | Main tank: **Karrar** | 1200 / 700 / 35 / 20 / 70 / 40 / 5 | 1125 / 660 / 34 / 21 / 72 / 45 / 5 (0.99) | Hard single hits for the price | wedges and side skirts, sand: today's egg turret with lattice must be rebuilt | 125 mm |
| zagros_battery | Long-range fire: **Fajr-5 Rocket Launcher** | 1050 / 280 / 10 / 20 / 85 / 70 / 11 | 1190 / 280 / 10 / 20 / 110 / 90 / 11 (0.85) | Few huge rockets, each a heavy hit | 6x6 lorry with FOUR very big tubes: rework of Zagros | one rocket after another, deep |
| attack_helicopter | Attack helicopter: **Toufan** | 1200 / 350 / 15 / 41 / 35 / 16 / 5 | 1030 / 292 / 10 / 36 / 29 / 15 / 5 (0.96) | Cheapest helicopter | thin Cobra body, TWO wide blades, skids: new model | slow two-blade slap |
| gunboat | Patrol boat: **Seraj Speedboat** | 600 / 400 / 20 / 30 / 25 / 20 / 5 | 360 / 180 / 5 / 48 / 22 / 40 / 5 (1.21) | Swarm: fastest and cheapest thing afloat | open racing hull with a rocket rack: new model | screaming petrol engine |
| destroyer | Warship: **Moudge Frigate** | 1600 / 1100 / 45 / 16 / 90 / 55 / 8 | 980 / 660 / 36 / 18 / 66 / 52 / 7 (1.00) | Half a destroyer for little more than half the price; aircraft at 6 | 95 m, thin, helicopter deck: new model | 76 mm, quick |

### New for everybody: the air defence vehicle (`air_guard`)

War Factory, needs the Radar. It has two separate jobs with separate numbers: its **main weapon** hits aircraft, its **drone guns** hit drones. Three of the five also carry a **jammer** (a visible mast, "with jammer" on the card). None is known to have one as standard; the card describes a fitted extra, not the real vehicle. Costs are final.

| Nation | Vehicle | Cost / health / armour / speed | Main weapon: damage / ticks / range | Drone guns: damage / ticks / range | Jammer | Felt difference | Look |
|---|---|---|---|---|---|---|---|
| USA | Sgt Stout | 700 / 380 / 18 / 29 | missile 40 / 26 / 8, aircraft | 30 / 20 / 8 | 7 tiles | does everything | 8x8, small turret, missile box, radar plates |
| China | PGZ-09 | 700 / 380 / 20 / 26 | twin 35 mm 14 / 6 / 6, aircraft and ground | 30 / 20 / 7, **bursts: all within 2 tiles** | 7 tiles | stops a whole flight; weak against boosted drones | tracks, two long barrels, radar dish |
| UK | Stormer HVM | 610 / 340 / 18 / 32 | darts 74 / 48 / 9, aircraft | 60 / 56 / 9 | none | longest reach, one drone a shot | small tracked box, eight darts on the roof |
| Russia | Pantsir-S1 | 740 / 400 / 10 / 24 | missile 54 / 28 / 8, aircraft | 30 / 18 / 8 | 7 tiles | best against single drones; dearest | 8x8, tubes left and right of twin guns |
| Iran | Majid | 480 / 290 / 8 / 32 | heat seeker 50 / 38 / 7, aircraft | 60 / 80 / 7 | none | cheapest: have two | light 4x4, four tubes, no dish |

Run: share of drones that reach a tank with one vehicle beside it, for 1, 2 and 3 drones at once.

| | Stout | PGZ-09 | Stormer | Pantsir | Majid |
|---|---|---|---|---|---|
| Sent from above | 8 / 56 / 75% | 13 / 9 / 7% | 8 / 50 / 63% | 0 / 46 / 68% | 50 / 73 / 82% |
| Boosted all the way (more than a pilot has) | 25 / 71 / 85% | 54 / 48 / 42% | 33 / 65 / 74% | 25 / 63 / 81% | 67 / 83 / 88% |

That run was too kind to the defenders, as section 2 says, so round 28 made the guns of Stout, PGZ-09 and Pantsir better (the table above has them as they are now). Measured since then (`droneArrival.ts`, every beat of the guns), sent from above: 7 / 53 / 69, 17 / 13 / 13, 15 / 55 / 71, 1 / 47 / 65 and 54 / 74 / 82%; boosted: 33 / 63 / 75, 51 / 49 / 50, 26 / 67 / 78, 25 / 61 / 74 and 74 / 83 / 87%.

### Special weapons and calls for support

Their numbers and rules stay. What changes is what one sees, hears and reads.

| | Superweapon today | Becomes | Airstrike / base missile battery become |
|---|---|---|---|
| USA | Orbital Lance (one narrow, heavy strike) | **B-2 Strike**: a black flying wing, one stick of bombs | F-35 pair / Patriot |
| China | Rally Call (infantry from the air) | **Y-20 Airborne Drop**: big transports, parachutes | (no airstrike) / HQ-9 |
| UK | Tempest Salvo (cruise missiles) | **Storm Shadow Salvo**: low, from the edge of the map | Typhoon pair / Sky Sabre |
| Russia | Northern Bombardment (the heaviest) | **Iskander Salvo**: steep, very fast, two by two | Su-34 with glide bombs / S-400 |
| Iran | Plateau Dust Front (damage over 12 s) | **Shahed Wave**: slow, loud deltas fall one after another as long as the damage lasts | Fateh-110 missiles, no aeroplane / 3rd Khordad |

Special units keep their ids; since round 13 their numbers are in the tables above. Talon VTOL becomes the **F-35B**, Highland Ranger a **sniper with the L115A3**, Jade Guard a **grenadier with the QLU-11** (to be checked against a source).

**Partner nations** (Germany, Japan, Australia, Brazil: AI allies only) keep today's shared units and their own special unit, with a common air defence vehicle (Stout's numbers) and a common radio drone team (USA's, 1 drone). A nation without a row in the table is therefore always complete.

## 2. The FPV drone force

### Getting one
- **Drone Team:** Barracks, needs the Radar. One soldier with goggles, a case of drones and an aerial. Slow, weak up close: finding the crew is the best counter.
- **One team with the Radar. With the Tech Center three, China two.** Those in training count; the card says so. So drones do not arrive in numbers before the main tanks do.
- Every launch costs money. One launch per team at a time.

### From above: one click
1. A selected team shows its reach. **The cursor says beforehand what would happen, from what the player knows:** "Gets through", "Will be jammed", "6 tiles too far". Hostile circles he knows of are hatched, with an inner line where *this* nation's drones fall.
2. **Right-click or tap the enemy.** The team walks into reach if it must and sends **up to three launches, then stops and asks**: "3 sent. Again?" One click sends three more. It never empties the treasury by itself.
3. A **"Drones 2/3" button** works without selecting: press it, click a target, the nearest ready team answers.
4. **A team never fires on its own:** not when idle, not when shot at, not on attack-move.

### In first person: flying it in
1. Ride the team, look, **fire**. The view passes into the drone. Fire does nothing for the next half second, so that a double tap spends nothing.
2. **The drone goes where you look and always flies forward,** levels itself, holds its height and hops over houses. The ability key is a **boost: 2 s, ready again 6 s after it began**. It turns through a half circle in 1.6 s, within about 3.5 tiles, so a drone launched from the front can reach the rear.
3. **About 2.5 s before contact the box locks. In the last 1.5 s fire commits.** This is the decision of the flight:
   - *Committed*, it needs no signal, and the side it meets counts: front 80%, flank 100%, rear 140%. But it can only correct gently, without boost, so a target that turns or dashes may slip away.
   - *Not committed*, it keeps turning and boosting, but a lost signal ends it, smoke makes it lose its target, and meeting the enemy counts as a front hit.
4. **After the hit** the picture tears, 0.3 s of static, silence; then 2 s from above with one plain line: "T-90M: rear, 54% left", "Shot down by riflemen", "Signal lost: jammed", "Protection stopped it".
5. **Fire** flies the next one. The button always says what it does: LAUNCH, STRIKE, NEXT 85. The command key goes back; a drone let go flies on to what it was sent at.
6. **The base is not forgotten:** one line in the goggles, "Base under attack", and one key to go there.

### The link: one rule for jamming and distance
A radio drone can do without signal for a number of ticks. Inside a hostile circle, or further from its team than its reach plus four tiles, they run down; elsewhere they come back. At zero it falls. A committed drone needs none. A drone sent from above commits by itself 1.2 s before contact, a pilot may 1.5 s before.

Calculated, for a target in the middle of the circle:

| Circle | | USA | UK | China | Iran | Russia |
|---|---|---|---|---|---|---|
| 7 tiles (Stout, PGZ-09, Pantsir) | sent from above | falls | falls | falls | falls | cannot be jammed |
| | flown by hand | through | through | with boost | falls | |
| 10 tiles (Radar) | either way | falls | falls | falls | falls | cannot be jammed |

So a circle always stops what is merely clicked at its middle, and a good pilot is worth something. Targets near the rim can be reached by all. Circles do not add up. Britain and Iran have no moving jammer: against radio drones their armies shoot, their bases have the Radar.

### National drones

| | USA | China | UK | Russia | Iran |
|---|---|---|---|---|---|
| Name | Archer FPV | FPV flight | Strike FPV | KVN "Prince Vandal" | Army FPV |
| Link (ticks without signal) | radio, 14 | radio, 9 | radio, 11 | **cable** | radio, 6 |
| Sent at once | 1 | **3**: you fly the first, two follow | 1 | 1 | 1 |
| Cost of a launch | 85 | 85 | 85 | 85 | **60** |
| Damage each | 340 | 130 | 300 | **360** | 210 |
| Speed / boost | 44 / 60 | 44 / 60 | **48 / 64** | 38 / none | 44 / 60 |
| Turn per tick (256 = full circle) | 4 | 4 | 4 | 3 | 4 |
| Reach of the team (tiles) | **32** | 28 | 30 | 28 | 28 |
| Flight at full reach | 9.3 s | 8.1 s | 8.0 s | 9.4 s | 8.1 s |
| Reload (ticks) | 160 | 200 | 160 | 180 | **120** |
| Price of a team | 160 | 160 | 160 | 160 | **140** |
| Character | goes deepest into jamming | three wear out the guns | quickest from order to hit | nothing jams it; its thread leads to the crew | cheap, for many tries |

China's three fly in file, three quarters of a tile apart, so that what is said before the launch is true of all of them. When the first destroys the target, the others do not look for another (rule 6): they circle there, and go at what their crew is ordered to attack next. Without an order they fall when the battery is empty. The same holds for every drone whose target others destroy (round 32).

Shared: health 60, sight 5, in the air for 20 s at most. Damage 40% on soldiers, 125% on light and 200% on heavy vehicles, 30% on buildings. A crew has 100 health and walks at 16.

These are the numbers of round 32. Before it a launch cost 130 to 150 (Iran 80), did 190 to 200 damage (China 75, Iran 150) and a team cost 420 to 450 (Iran 300); harvesters took 60% of the damage.

Calculated with `bigFights`, front / flank / rear: USA's drone needs 3 / 2 / 2 hits on a T-90M and 4 / 3 / 2 on a Challenger 2, on an Abrams two more while its protection is charged. A harvester takes 3 / 3 / 2, of China's small ones 7 / 6 / 4. No source confirms one FPV type for China or the UK, so those names are descriptive. Never claimed in the game: a Chinese vehicle-launched swarm, drone strikes by the Royal Marines.

### Who shoots at drones, and why it is not all or nothing
Seen in a run: when ordinary weapons simply may hit drones, either none arrives (a quiet escort) or all do (one in a fight), because a unit with a target does not look for another. More health only moves that cliff. The rule that works:

- **Main weapons never aim at drones.** So no rocket is wasted on one, and no tank turns its gun away.
- **`droneGun` is a second, small weapon with its own rhythm.** On every so-many-th tick, staggered by unit, it fires at the nearest drone it reaches and sees, whatever else the unit does.

| Who | Damage / ticks / range |
|---|---|
| Riflemen, main tanks and light armour (roof gun) | 20 / 72 / 5 |
| Scouts with a gun, Wildcat | 20 / 36 / 5 |
| Gun Turret | 20 / 40 / 7 |
| Patrol boats, large ships | 30 / 24 / 6 |
| Air defence vehicles | table in section 1 |
| Missile troops, artillery, harvesters, Safir | none: they need company |

Run (3 seeds, 72 or 216 drones a row, speed 44, straight flights from many directions at a main tank, defenders kept at full health):

| Beside the tank | one drone | three at once |
|---|---|---|
| nobody | 100% | |
| 2 / 4 / 6 riflemen | 81 / 68 / 53% | |
| mixed escort of ten | 18% | 86% |
| the same and one Stout | 1% | 45% |
| the same and two Stouts | | 13% |

**Round 23 found this run too kind to the defenders.** Its drones were shoved about by the escort they flew over, and met the tank at 108 subtiles, not 128. Without that, the same guns (20 / 80 / 4, scouts 20 / 40 / 5, Stout 30 / 24 / 8) let about 90 / 83 / 65%, 51 / 95%, 1 / 67% and 28% through. The table stayed the aim and the guns were made better: roof guns 72 ticks and 5 tiles, scouts 36 ticks, the common air defence vehicle 20 ticks. Now 89 / 63 / 47%, 21 / 83%, 0 / 50% and 10% arrive (`src/engine/__checks__/droneArrival.ts`, 1080 flights at every beat of the guns). Round 28 did the same for the air defence vehicles of section 1.

Saturation is the knob, not luck. At boost speed the lone drone gets past the mixed escort in 54% of cases, at the cable's speed of 38 in 4%. **Russia's slowness is therefore a heavy price;** if round 28 finds it too heavy, raise its speed first.

**A player who rides** a unit with a drone gun can aim it himself: twice the damage. Shooting one down gets its own line and counts in the report.

### Being hunted is fair
- **The defender sees it coming, by the rule the game already has.** A radio launch lights up the place of launch for 3 s, as a muzzle flash does today. From 4 s before contact (about 14 tiles) the drone itself is lit up for its target's owner. It is then truly seen, so sound, arrow and "Drone at Harvester 2" (one click goes there) need no exception from the fog rule. Naming the target already at launch was considered and left out: nobody could know it.
- **There is something to do:** roof gun, smoke (an uncommitted drone loses its target), turning or dashing away from a committed one, driving into a circle or to the infantry.
- A cable is drawn as a thread leading back to the crew.
- **What each nation leans on:** USA, Abrams' two charges and Stout; China, PGZ-09 against flights; UK, Stormer's reach and Wildcat; Russia, Pantsir; Iran, two Majids and few machines worth a drone.

### Picture and sound
- **Picture:** 0.55 tiles high, never through a roof (picture only); view 100 degrees, +8 with boost; horizon in the upper third; bank up to 35 degrees. On top: distance, battery, signal, target box, one word for trouble: JAMMED or TOO FAR. Four stages of bad signal. Iran's picture is coarser, Russia's clean to the end.
- **"Less motion":** no bank, no bend, no shake, no static. Nothing flickers faster than three times a second.
- **Sound:** a synthesised electric scream whose pitch follows speed. Nothing to download. Nobody is shown wounded.
- **The 2D fallback** draws circles, marks, thread and drones; there one commands, but does not fly.

### Touch and gamepad
**Touch:** tap the team, tap the target. In flight: drag to look, the large button launches, strikes and calls the next; the drone leans gently towards the enemy nearest the middle of the picture, and boosts by itself on a straight line. **Gamepad:** RT launches and strikes, A boosts, right stick looks, B back to command.

### The AI
- **With them:** Recruit none; Regular 1 team, at armed vehicles only; Seasoned 2, harvesters as well but never a nation's last one; the hardest level 3. It obeys the same "will be jammed" forecast, from what its nation knows.
- **Against them:** once it has seen anything that flies it buys an air defence vehicle, at most one for every ten units.
- **How (rounds 25 and 32, `src/engine/ai/DroneForce.ts`):** 14 other armed units for each team, as many as the first wave of Seasoned (with 8 the side with drones won 48% there, with 14 52%, on the same 100 pairs; noise 3). A team waits among at least three armed units at home, or behind its base if there are none, or 10 tiles behind the middle of the army that is out. Found among friends it stays and goes on launching. Found alone it launches if it is loaded and runs from whoever found it if it is not.
  A launch goes at whatever armed vehicle a hit takes the most money of, counting only the health that is left, and not at one that others are about to destroy. At least 45 of a hundred must arrive past the drone guns its nation knows of, several teams at once if that takes it there, and $150 stay in the bank. Drones whose target is gone get the next one, which costs nothing. "Never the last harvester" means the last one it *sees*: more it cannot know.
- **The first drone a new player meets** brings a Field order that says what stops it.

### Limits
- In the air at once: 3 per nation, China 6; 24 to 48 in a match of eight. They search no paths.
- **No new message and no new command.** ATTACK, FIRE_AT, DRIVE, USE_ABILITY and RELEASE_UNIT carry everything.
- Neither drone nor team keeps a beaten nation alive. A drone counts in no army limit and is no "unit lost".

### What must come out (round 32)
- The table above, within 10 points, as a check in the repository.
- In whole matches of the same nation on both sides, `npx tsx src/engine/__checks__/droneMatches.ts --table --seed=<a new one> --jobs=3` prints all of it. Measured at the end of round 32, on seeds that nothing was tuned on:

| | Must be | Before, Regular / Seasoned (seeds of the tuning) | Regular | Seasoned |
|---|---|---|---|---|
| Of all units lost, by worth, to drones | 5-15%, never over 25% | 2.1 / 1.4% | 6.7% | **4.8%** |
| The same by number | | 1.1 / 0.7% | 4.4% | 2.7% |
| Destroyed or damaged for $1 of launches and teams | $1-2 | $0.53 / 0.27 | $1.95 | $1.36 |
| Drones that arrive | 40-55% at Seasoned | 45 / 38% | 57% | 48% |
| Teams that die in a match | under half | 38 / 53% | **67%** | **64%** |
| Won by the side with drones | 50-57% | | 52.1% (noise 2.5) | 53.0% (noise 2.0) |
| What the switch does to a nation | 4 points at most | | -3.7 to **+5.9** (USA; noise 4.5) | -2.8 to +1.9 (noise 4 to 5) |

- **Judged once more as they were switched on,** seeds 771000 and 776000, Regular / Seasoned: 7.8 / 6.0% of the losses, $2.08 / $1.66 for $1, 59 / 53% arrive, 68 / 67% of the teams die, the side with drones wins 50.7 / 53.8% (noise 2.1). What the switch does to a nation, against others and in points: USA +2.8 / +4.4, China +0.9 / -1.3, UK +4.9 / +3.5, Russia **-7.5** / -1.3, Iran -0.6 / -4.5 (noise 4 to 5). At Seasoned the five are closer together with drones (44 to 59%) than without (39 to 61%).
- **What was not reached.** Two of three teams die, but so do 86 of a hundred other armed units, and the winner's teams as often as the loser's. More health for the crew (360), staying, running and shooting back were tried: 65 to 73%. A crew costs $160 instead. And even drones for nothing win only 54% at Seasoned, so price is no longer what holds them back.
- **Equal money in drones and teams loses** against five main tanks with two rifle squads that come for the teams: every team dies and more than half of the tanks' worth still stands (`droneWorth.ts`).

### A good hand (round 32)
A stand-in player flies every launch himself, late by 200 to 300 ms, at the dearest thing in sight and into its rear where he can: `droneHand.ts` in `game/__checks__`, all five nations. Seasoned and Hard, 20 battles each a row.

| | Must be | Seasoned | Hard |
|---|---|---|---|
| Won with drones and a few guards | 35% / 15% at most | 0 of 20 | 0 of 20 |
| The same, with every other credit in turrets and missile posts | | 0 of 20 | 0 of 20 |
| Launches that hit, without an army | | 23% | 23% |
| Tanks that drones destroy in a minute, without an army | | 0.1 to 0.2 | 0.05 to 0.1 |

- **With an army, he wins more often, but not by what his drones destroy.** With $7,500 to start with, where the stand-in wins about half: 57.5% without drones, 77.5% with them, and 82.5% with drones that do no damage at all (80 battles each, noise 5). The computer bought 10 air defence vehicles a battle instead of 0.5, one for each it lost, and they cannot fire at the ground. With two minutes between two of them he wins 58.8%. So the computer now orders at most one every two minutes (`AI_AIR_GUARD_AGAIN_TICKS`).
- **How far the first two rows can be trusted.** This player has nothing to finish a base with: drones that were nearly free, ten times as strong and hardly to be shot down held Seasoned off in one of two battles and won neither. The rows say that good flying does not save him, not that nobody could do better.
- **Other tricks** (`droneAbuse.ts`): 200 launches at once are one a reload, each paid for. A drone looks around for 20 seconds at most. A crew aboard a hovercraft launches nothing, but may board while its drone flies. The enemy, or a seat without the army, gets at neither crew nor drone. A harvester ($1,400) falls to two hits in the rear ($170), a building costs about what it is worth.

### World Crisis
- **Chair:** Ground Forces trains the team at an Army Base or Forward Base. Everybody may mark targets as today. Long-range drones (LUCAS, Shahed 136) stay flights of the Air chair.
- **Targets:** vehicles, launchers, air defence, garrisons, boats near the shore. Not capitals, oil terminals or anything in a neutral state.
- **Drones start equal for both sides:** radio, link 11, reach 10 tiles, two teams a side; `sam_point` jams within 7 tiles (at 6, a drone with link 11 would just get through).
- **Names (USA / Iran):** missile boat Mark VI / Zolfaghar; destroyer Arleigh Burke / Moudge; ballistic launcher PrSM / Fateh-110; cruise launcher Typhon / Qader; attack drone LUCAS / Shahed 136; long battery Patriot / Bavar-373; medium NASAMS / 3rd Khordad; point defence Sgt Stout / Majid. Ground units as in section 1.
- **Until the numbers differ, the cards say nothing the numbers do not.** This mode gets its own descriptions: no "stops two rockets" on an Abrams that does not.
- **Then the pairs of equal worth,** one at a time, each judged by `npm run crisis` before the next: JLTV / Safir, Abrams / Karrar, Mark VI / Zolfaghar, Stout / Majid. A pair that moves the balance out of 45-55% is retuned or taken back.
- It mirrors a living conflict: types only, no real units, places of real strikes, people or losses.

### What the trial showed (round 2, 28 December 2026)

**Verdict: build it, with the changes below.** Every part of the flight works by mouse, thumb and gamepad, and 200 ms of delay does not spoil it. Whether it is *fun* is still open: a script flew, no person has. The owner's ten flights come before round 23.

The prototype is on the branch `work/loop-264` (`src/app/dronetrial`), never merged. A scripted pilot saw only the picture as it was 200-300 ms before, with a trembling hand. Nobody shot at the drone and nothing jammed it, so these shares say how easy it is to steer, not how many arrive.

| Ten flights a row, three inputs, on the Germany map | Hit | Rear |
|---|---|---|
| Straight at a standing, driving or turning tank, a harvester behind houses, a power plant | 150 of 150 | |
| From the front round to the rear of what stands still | 59 of 60 | 56 |
| The same against a tank that drives or turns | 43 of 60 | 3 |
| With 200 ms: driving, turning, and to the rear of a standing tank | 87 of 90 | 28 of 30 |

A flight of 18 tiles takes 4.5 s straight and 7-9 s to the rear.

| For rounds 23 and 26 | Value | Plan |
|---|---|---|
| Speed / boost, boost time, turn | 44 / 60, 2 s every 6 s, 4 a tick | the same |
| Turn once committed | **2 a tick, straight at the target, no lead** | "gently" |
| Contact | **128 subtiles** from the middle of a vehicle | open |
| Lock / commit before contact; a press this much too early still counts | 2.5 s / 1.5 s; **0.4 s** | no early press |
| Height; looks ahead for roofs | **0.45 tiles; 1.2 s** | 0.55 |
| View across, with boost | **95 degrees, +8, never over 75 from top to bottom** | 100, +8 |
| Bank; the look may run ahead of the nose by | **25 degrees; 60 degrees** | 35; open |

**What the plan had wrong**
- **Committing does not pay against what moves.** Uncommitted flights at a driving tank always hit (front, 80%). Committed ones hit in 75% of 60 flights calculated without the picture, though in all 30 straight ones with it. Only jamming and smoke make it worth it there, so they must ship with the drone. Against what stands still, the rear (140%) is reason enough.
- **"Front to rear can be flown" is true for standing targets only.** Whoever keeps moving does not show his rear.
- **A buggy that dashes at the right moment always escapes a committed drone** (0 of 10) and never an uncommitted one (10 of 10). At 45 it is faster than the drone. A good duel; the card should say so.
- **The middle of the picture is not where it flies,** as the horizon lies in the upper third. It needs a mark of its own.
- **100 degrees across is impossible on an upright phone,** hence the limit from top to bottom.

**What surprised**
- Delay costs almost nothing when it is hidden as driving hides it: the drone is shown where it will be. The picture then jumps by 0.07 tiles at most. A hit shown that does not come true is rare (1 of 110 flights at 100 or 200 ms); round 26 must handle it.
- **The target is seen late.** Behind houses the harvester was in sight for the last 0.5 s only, and a tank looks like a tank from 6 to 8 tiles. The box leads the pilot, and it locks through walls: round 23 decides whether a lock needs sight.
- Over a crag or a large building the camera climbs at up to 4 tiles a second, and in 7 of 400 flights it cut into a roof for some frames. Round 26 needs a softer climb. Over open water nothing shows the speed.
- The box must follow the unit as drawn (`drawnAt.ts`); at its simulated place it sits half a tank beside a driving one.

**Only a person can say:** 1. Do you want an eleventh flight after ten? 2. Does the turn to the rear, or the climb over a house, make you queasy? 3. Do you press STRIKE because you decided to, or because it lights up?

## 3. Shape of the data

**Files**
- `src/config/arsenal/`: one file per nation (names, numbers, card texts), `drones.ts` (drone guns, shared drone values), `index.ts`.
- `src/app/arsenal/`: looks and sounds, one file per **group of slots** (`foot`, `tracks`, `wheels`, `air`, `sea`), because that is how they are built. In each file every nation has a block of its own, so that several builders can fill theirs at once; `at` gives a unit a second shot and sound against one class of target.

```ts
export interface NationalArms {
  /** By the shared id: what this nation has in that slot. `plural` where adding an s is wrong ("M1A2 Abrams", "M142 HIMARS"). */
  units: Readonly<Record<UnitTypeId, UnitOverride & { plural?: string; trait: string }>>;
  startingUnits?: readonly StartingUnit[];
  structures?: Readonly<Record<StructureTypeId, { name: string; description: string }>>;
  superweapon?: { name: string; description: string };
  airGuard: UnitDefinition;                                 // with `nativeArms`
  drones: { team: UnitDefinition; drone: UnitDefinition };  // with `drones`
}
export const ARSENALS: Partial<Record<CountryId, NationalArms>>;  // no row: COMMON_ARMS
```

| New field | Meaning | Used by |
|---|---|---|
| `weapon.vs?` | percent by armour class instead of its warhead's | HESH, Bradley, BMP-3, drones |
| `weapon.topAttack?` | always 100%, whatever side it meets | Javelin, HJ-12, NLAW |
| `weapon.rangeVs?: { air?, structure? }` | another range for that kind of target, read only through `reachTo(weapon, target)`; `longGuns` lengthens it too | Starstreak, Kornet, ships |
| `weapon.sends?: { unit, count, cost, most, aloft }` | a shot launches these units instead of doing damage; after `most` it waits for a new order | drone team |
| `unit.flight?` | `{ ticks, linkTicks or null, reachTiles, turn, committedTurn, boostSpeed or null }`: flies forward and ends in its target | drones |
| `unit.droneGun?` | `{ damage, ticks, reachTiles, splashTiles? }`, also on structures; merged only under `drones` | section 2 |
| `unit.guards?` | `{ against, charges, refillTicks }` | Abrams: 2, 400 |
| `jamsTiles?` | circle in which hostile radio drones lose signal | three vehicles, Radar |
| `unit.mostOwned?` | `{ most, with?: { structure, most } }` | drone team |
| `Entity.flight?`, `Entity.guard?` | what is going on; hashed only when set | |
| `MatchConfig.nativeArms?`, `MatchConfig.drones?` | the flags | |

**A drone stays in the layer `air`** and is told apart by `unit.flight`. A new layer would have been read as "ground" in about 50 places of the engine and as many of the client. One function `mayHit(weapon, target)` replaces every `targets.includes(layer)`, and says no for drones. The drone has a weapon, so that FIRE_AT works and it is not treated as a lorry; `flight` gives it the new ability `boost`.

**No nation by name in the engine.** `getCountryTechTree(country, partner, rules)` takes one rules object instead of four booleans, so that no menu can forget a flag as two do today. Order: base units, replacements, **arsenal row**, national overrides, exclusives with their row, passives, `navies`, `longGuns`, `bigFights`; last, exactly as written, `airGuard`, drone units and drone guns.

### Rules the engine must keep (each one a check in round 23)
1. **Handing over the controls.** When a rider fires, his controls pass to the drone in the same tick and come back at its end. **Meanwhile DRIVE, FIRE_AT and USE_ABILITY from that seat for the team are ignored;** otherwise orders still under way take the controls back two ticks later (seen in a run at delays of 3 and 5). Checked at 3, 5 and 10.
2. **No tracking through fog.** A launch needs a target its nation sees now. If it is lost in flight, the drone goes to where it was last seen and may take it up again only within its own sight. Seen in a run without this: seven hits on a tank nobody saw.
3. **No launch without an order.** `tickIdle`, `retaliate` and attack-move skip weapons with `sends`.
4. **No cover for a launch.** The aimed shot of a team skips `coverOf`, `hitCover` and `longShotPct`; otherwise the paid drone goes into the rock the crew sits behind.
5. **The hit stays visible.** The drone is `spent` and removed one tick later. Damage counts for the team, with no source to shoot back at.
6. **The hand-aim bonus** (400% on the unarmed, 250% on soldiers) does not apply to drones.
7. **A stopped rocket is still an attack.** Protection is applied inside `damage()` after `lastHitTick` and `retaliate`, so that the tank answers and the alarm sounds.
8. **Neither `flight` nor `sends` is a key entity.**

**Versions and old games.** Without flags `golden.json` stays byte for byte the same. Every change of rules raises `SIM_VERSION`; one person, the integrator of the step, does it at each merge, so that parallel rounds never fight over that line. Round 14 raises `PROTOCOL_VERSION`; relay and site are then deployed together, by the owner. `contentHash.ts` gets the new tables by hand, or they are not protected. **A battle saved before an update starts again from its beginning,** as with every update today, with its old rules; the page tells the player why. The campaign stores only which operation was won, so nothing is lost there.

### Checks that carry the rules (`arsenal.ts`, from round 6)
- Whatever fires straight sees as far as it shoots (artillery, large ships and the drone team need a spotter, and say so). No trooper outranges a Gun Turret against buildings.
- **Every "cheapest", "fastest" or "furthest" on a card is true** in the final tree with national bonuses. Several in earlier drafts of this document were not, two of them only once national discounts were counted.
- **Every AI level of every nation can order one unit of every role.** Seen in a run: with longer troopers, Recruit and Regular of three nations stopped buying anti-tank infantry, because their limit is a bare range of 7. Under `nativeArms` the limit becomes a rule about the role: no gun that fires in an arc *and* outranges a Gun Turret. Two exceptions follow from a Recruit's own rules: he has no navy and orders no such gun.
- Every name has a right plural. Role, name and trait fit the card on a phone.

## 4. Budgets

| What | Limit | Expected |
|---|---|---|
| Draw calls, large battle | 350 | **At risk.** At most 291 in the last recorded four-nation battle; shapes loaded rise from 40 to 61 with four nations, 48 to 75 with five, and each shape in view costs at least one call. Measured in round 19. What gives way, in this order: one shared far shape for ships and helicopters, no shadow for far aircraft, thread and circles in one call each |
| Triangles, large battle | 1.5 M | drone under 800 |
| Triangles of a model by distance | 50,000 / 6,000 / 1,300 | as the check says |
| Graphics memory kept / peak | 440 / 560 MB | two nations under 10 MB more, five under 25 (estimate) |
| Frames, long battle | 45 a second at least | with 6 drones, threads and circles |
| Simulation | 24 drones under 0.3 ms a tick | one distance test per drone and gun on its turn |
| Relay | commands per tick as today | no new message |
| Download | no recordings, no pictures | models and sounds are code, under 40 KB (estimate) |

## 5. Left out on purpose
- **Nets and vehicle cages** as things to build; interceptor and bomber drones. Good later rounds.
- **Radio or cable as an upgrade**, frequencies, jammers that hurt their own side, hills that cut the signal, duds.
- **Hiding Stormer and Majid until they fire.** Tempting and true to life, but hidden units exist only in World Crisis; bringing them into ordinary battles is a change of the fog, not of an arsenal.
- **Riflemen that hit harder close by or after standing still.** Two more rules for a small effect; price, training time, reach and sight carry the early traits.
- **Longer range for the Gun Turret.** It would change every siege. Troopers are held at 6 against buildings instead.
- **A second main weapon,** swimming vehicles, guidance until the hit.
- **Types not in normal service:** T-14, M10 Booker, Challenger 3, Ajax. Type 100 is left out as too new.
- **New recordings or pictures, bought or generated.** Arsenals for the four partner nations.

## 6. The rounds

32 rounds, each one commit that leaves the game whole (round 2 commits nothing but its numbers). Until round 14 the new arms are only at `/dev3d?arms=1` and in the measuring tools. Round 1 is loop 263, round 32 is loop 294.

**Before each commit:** `npm run check:all`, what `npm run check:for` names, the `verify` skill for anything visible.

**Lanes:** **E** engine and rules, **N** nations' tables, **P** picture and sound, **H** controls and HUD, **A** AI, **M** measuring. One builder per lane at a time, except N and P, where each has files of his own. M and every browser run need the machine alone.

| # | Lane | Round and prompt | Files | Proof |
|---|---|---|---|---|
| 1 | E | **One rules object, one empty arsenal.** Replace the booleans of `getCountryTechTree` by `rules`; add `nativeArms`; an arsenal table without rows; `--with=` in the balance tool. | `config/countries.ts`, `config/arsenal/index.ts`, `shared/types.ts`, `contentHash.ts`, 5 callers, about 30 calls in checks, `balance.ts`, `standIn.ts`, `dev3d` | Golden and all recorded fingerprints unchanged (calls in checks may change, records may not); with the flag and no rows the tree is identical; both menus show the tree that is played |
| 2 | H | **Is flying fun? A throwaway.** One grey drone on a branch that is never merged: launch, look, boost, lock, commit, hit, next. By mouse, thumb and gamepad, with 0 and 200 ms delay. | prototype branch; result into this document | Ten flights in a row by the playtester and by the owner, filmed. Front to rear can be flown. **Not fun: change speed, view and lock here, before round 23.** Never fun: drones are commanded only |
| 3 | P | **A nation's machine may differ in more than its shape:** size, muzzle, eye, motion asked for `type@army`. | `units/models/index.ts`, `model.ts`, `units/index.ts`, callers | Every unit's picture unchanged; a test model fires from its own muzzle |
| 4 | E | **Three properties of a weapon:** `vs`, `topAttack`, `rangeVs`, the last only through `reachTo()`. Also in the HUD's matchup and range ring. | `Simulation.ts`, `config/units.ts`, `matchup.ts`, `gunHud.ts`, `pilot.ts` | One check each; golden unchanged |
| 5 | P | **One table of looks and sounds, and the new card:** role large, name small, one trait. Defaults give today's. | `src/app/arsenal/*`, `gunSounds.ts`, `running.ts`, `fx/rounds.ts`, `icons/units.tsx`, build cards | Defaults change nothing; a gap is named by the check; cards read on a phone |
| 6 | N | **Russia, to the end:** numbers, card texts, icons, first sounds, plurals; the AI's limit by role; the check `arsenal.ts`. Played before the others begin. | `config/arsenal/russia.ts`, its rows in `src/app/arsenal/*`, `AIController.ts`, `config/ai.ts` | All checks of section 3; slots not further from today's table than 15 points; a battle looked at and listened to |
| 7 | N | **USA**: numbers and texts. | `config/arsenal/usa.ts` | as 6 |
| 8 | N | **China** likewise. | `china.ts` | as 6 |
| 9 | N | **United Kingdom** likewise. | `united_kingdom.ts` | as 6 |
| 10 | N | **Iran** likewise, with its start. | `iran.ts` | as 6; the opening still beats a Recruit |
| 11 | E | **Active protection.** Two charges, two lamps, a flash and a crack. | `Simulation.ts`, `config/units.ts`, `usa.ts`, `fx/abilities.ts`, `RideHud.tsx` | Two rockets stopped, the third hits; the tank answers a stopped one; back after 400 quiet ticks; a lone trooper can kill an Abrams |
| 12 | E, A | **Air defence vehicles** against aircraft; the AI buys them once it has seen something fly. | `config/arsenal/*`, `models/airGuard.ts`, `AIController.ts` | Helicopters alone lose to a mixed army with two; an AI that saw none buys none |
| 13 | M | **Fair again.** All pairs, five maps, tuned on one seed and judged on fresh ones, at Recruit, Regular and Seasoned. | `config/arsenal/*`; the army cap in `ai/AIController.ts` and `config/ai.ts` | 45-55% each, 10-18 minutes, number of matches stated; 65-75% against the level below; helicopters still worth their price now that all ships hit them |
| 14 | H | **Switched on** in skirmish, campaign and online. Guide, nation panel with three lines (strong at, weak at, try first), Field orders in role words, the note about a restarted battle. | `skirmish.ts`, `relay.ts`, `leadUnits.ts`, `NationPanel`, `NationCard`, docs, `checkDocs.ts` | `standin --campaign`; `test:online3d`; golden and an old config play as before; **with names hidden a player tells his nation from five minutes of play** |
| 15 | P | **Helicopters and jet:** Apache, Z-10, Wildcat, Ka-52, Toufan, F-35B, each with its rotor. | new model files, `arsenal/air.ts` | Told apart as silhouettes from above; `units.ts`, `flight.ts` |
| 16 | P | **Ships:** five boats, five large ones. | new model files, `arsenal/sea.ts` | as 15; wakes and muzzles right |
| 17 | P | **Wheels:** HIMARS, PHL-16, Archer, Tornado-S, Fajr-5; the five scouts. | new model files, `arsenal/wheels.ts` | as 15; as many tubes as launches |
| 18 | P | **Tracks and foot:** Karrar, Warrior, Makran rebuilt, the others in detail; five rifles, the missile tubes. | `mainTanks.ts`, `lightTanks.ts`, `firearms.ts`, `gear.ts`, `arsenal/tracks.ts`, `foot.ts` | First-person view of each weapon looked at |
| 19 | M | **Does it still run?** Long battle and memory with four and five nations. | far shapes, `batch.ts` if needed | Limits of section 4, before more is added |
| 20 | P | **How each one sounds and fires:** chain gun, HESH, ripples of 4, 6, 10 and 12, turbine, rotors, racing boats. | `src/app/arsenal/*`, `recipes.ts`, `rounds.ts`, `gunSounds.ts` | `test:sound`; two nations differ in every slot; no download |
| 21 | P | **Special weapons and calls** with today's numbers. | `fx/powers.ts`, `flyers.ts`, `bodies.ts`, `silo.ts`, `structures/` | Damage on the same tick as before |
| 22 | P | **The height of what flies has one owner.** | `drawnAt.ts` and the nine places | Aim, bar, sound and shadow agree |
| 23 | E | **Drones in the simulation:** flag, team, launch, flight, commit, link, jamming, drone guns, protection against drones, limits, lighting up, the forecast function. One common radio drone. | `engine/drones.ts`, `Simulation.ts`, `config/arsenal/drones.ts`, `config/driving.ts` (boost), `shared/types.ts` | The eight rules of section 3; the arrival table within 10 points; junk orders; two runs with equal hashes; golden unchanged |
| 24 | H | **Drones from above:** models, card, reach, forecast at the cursor, circles, thread, button, "3 sent", the warning, the scream; the same in 2D. | `models/drone.ts`, `fx/`, `hud/`, `controller.ts`, `running.ts`, `renderer.ts` | One click from team to hit, by mouse and by finger; the victim is warned 4 s before; nothing shown from fog |
| 25 | A | **The AI uses them and fears them.** | `AIController.ts`, `config/ai.ts`, `armyAdvice.ts` | Only known targets; Recruit none; Regular no harvester; nobody's last harvester |
| 26 | H | **Flying it in,** as round 2 found it, with touch, gamepad, signal picture, less motion. | `pilot.ts`, `viewControl.ts`, `handling.ts`, `camera/`, `gunHud.ts`, `TouchDrive.tsx` | Ten flights with 200 ms; one with a thumb on a real phone; no double launch |
| 27 | H | **After the hit, and home:** the view from above, the plain line, the next drone, "Base under attack", the report. | `viewControl.ts`, `lastRide.ts`, `strikeView.ts`, `results.ts` | Every ending names its true reason; at most 0.5 s of static |
| 28 | E, N | **Five national drones and five sets of drone guns:** China's three, Russia's cable; the Field order for the first one met. | `config/arsenal/*`, `engine/drones.ts`, `FieldOrders.tsx` | Both tables of section 2 as checks, for every nation and vehicle |
| 29 | P | **World Crisis: names, looks, honest cards.** | `config/theatre/*`, `game/theatre/*` | Both sides' numbers still equal; no card claims what the numbers do not do |
| 30 | N, M | **World Crisis: different weapons.** The four pairs, one at a time. | `config/theatre/forces.ts` | `npm run crisis -- --matches=200` on fresh seeds, 45-55% after each pair |
| 31 | E, A | **World Crisis: the drone team,** its card, its bot, boats in the strait. | `config/theatre/*`, `ai/cabinet/ground.ts`, `decks.ts` | as 30, and `test:crisis` |
| 32 | M | **Fair with drones, attacked, switched on.** Balance with and without, long battle, memory, `break-it`; guide; an "FPV drones" switch in Custom battle. | `config/arsenal/*`, `config/ai.ts`, `skirmish.ts`, `relay.ts`, docs | "What must come out" in section 2; section 4; each finding settled with a check |

### Who can build at the same time

| Step | At the same time | Why it is safe |
|---|---|---|
| 1 | 1 alone | everything reads its table |
| 2 | 2, 3, 4 | throwaway branch; picture; engine |
| 3 | 5, then 6 alone | the pattern must be good before it is copied |
| 4 | 7, 8, 9, 10 and 22 | one table each; 22 is picture only |
| 5 | 11, then 12; beside them 15, 16, 17, 18 | 11 needs `usa.ts` finished by 7, 12 owns the vehicles' rows and `AIController.ts`; the model rounds have a looks file each |
| 6 | 13, 14, 19, one after another | the machine to itself; 14 also waits for the icons of 15-18 |
| 7 | 20 and 21 beside 23 | sound and effects against engine |
| 8 | 24 and 25 | they meet only in the state that 23 defines |
| 9 | 26, 27, 28 in order; 29 beside 26 | shared `viewControl.ts`, `drones.ts` |
| 10 | 30, 31, 32 in order | each is judged by measuring |

**Files that only one builder may hold at a time:** `Simulation.ts`, `controller.ts`, `viewControl.ts`, `AIController.ts`, `units/index.ts`, `shared/types.ts`.

**Two places to stop with a whole game:** after round 19 (native weapons), and after round 27 with one common drone, if round 32's measuring and switch are done for it.

## 7. Open risks

1. **Flying may feel sluggish online.** Orders take at least 150 ms. Round 2 answers it early; the ways out are a slower drone, a wider lock, or drones that are only commanded.
2. **Drones too strong or useless.** Arrival was run with straight flights, defenders who never die and one kind of escort. Real armies spread out. Knobs in this order: rhythm of the drone guns, number of teams, price, link.
3. **Balance of 45 weapons.** Only an earlier set was played, at one level. Change prices first: they alter nothing a player has learnt.
4. **Draw calls.** The least room of all budgets; round 19 decides before drones are added.
5. **World Crisis is fair because both sides are equal.** Different weapons may cost that; every pair can be taken back alone.
6. **Facts.** Most figures come from one source, and no reference pictures were studied. The most doubtful: the grenadier's weapon, China's and Britain's FPVs, several looks.
7. **One release for relay and site.** An old page cannot join a new relay; the owner has to deploy both together.
