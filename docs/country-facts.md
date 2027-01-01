# Country fact sheet for game design (5 superpowers, 4 partner countries)

Neutral, factual reference for designers. Figures are rounded and approximate. The in-game numbers live in `src/config/countries.ts` (traits) and `src/config/countryFacts.ts` (the facts shown on the homepage); `npm run test:relay` (scripts/checkDocs.ts) checks that this sheet names every current trait, unique unit and superweapon.

- **Population:** World Bank WDI (SP.POP.TOTL), 2025 (updated 16 December 2026).
- **Land area:** CIA World Factbook, land area only (water excluded).
- **GDP nominal and GDP per capita:** IMF World Economic Outlook, October 2026 database, values for 2025 (NGDPD, NGDPDPC).
  - All nine come from this one vintage, for the same year as the population. Do not mix vintages or years: pull all nine again. The same database projects 2026, with large moves for some (Russia ~$2.9 T, Iran ~$312 B); a projection is not shown as a fact.

Gameplay rule used throughout: trait tweaks rest on geography, economy and industry only. None rest on religion, ethnicity or stereotype. If the homepage shows demographic facts, they should appear as sourced, neutral facts (e.g. from the CIA World Factbook). They should not drive game mechanics.

Tone rules for every text here and in the game (checked by `scripts/checkDocs.ts` and `src/engine/__checks__/tone.ts`):
- real conflicts, their causes and dates may be named, with a source and an "as of" date, in `src/lib/realCrisis.ts` only; what the two sides dispute is given as their words;
- no names of military operations of our days, no use of nuclear, chemical or biological weapons, no harm to civilians. Iran's nuclear programme may be named there as a cause;
- no names of real politicians or other living public figures;
- no religion or ethnicity as a fact, trait or flavour line;
- no villain framing: no nation, bloc or alliance is described as good or bad. Blocs are "starting alignment only".

## Playable superpowers

Since M4.1 the five superpowers below are the nations humans pick (`PLAYABLE_COUNTRY_IDS`). The homepage lists them in `HOME_NATION_ORDER` (by economy).

| Nation | Capital | Population (2025) | Land km² | GDP nominal (2025) | GDP/capita |
|---|---|---|---|---|---|
| United States | Washington, D.C. | ~341.8 M | ~9,147,600 | ~$30.9 T | ~$90,300 |
| China | Beijing | ~1,407 M | ~9,326,400 | ~$19.6 T | ~$14,000 |
| United Kingdom | London | ~69.5 M | ~241,900 | ~$4.0 T | ~$57,700 |
| Russia | Moscow | ~143.5 M | ~16,377,700 | ~$2.6 T | ~$17,900 |
| Iran | Tehran | ~92.4 M | ~1,531,600 | ~$371 B | ~$4,300 |

## Partner countries

Germany, Japan, Australia and Brazil stay fully defined (facts, maps, sprites, tech trees) but are not playable by humans. A nation's President may pick one of them as a partner (a small grant, lobby setting "Partners"), and in skirmish any of them can join as a whole AI nation ("+ Partner nation", placed on the smaller side).

| Country | Capital | Population (2025) | Land km² | GDP nominal (2025) | GDP/capita |
|---|---|---|---|---|---|
| Germany | Berlin | ~83.5 M | ~348,700 | ~$5.1 T | ~$61,300 |
| Japan | Tokyo | ~123.4 M | ~364,500 | ~$4.5 T | ~$36,100 |
| Brazil | Brasília | ~212.8 M | ~8,358,100 | ~$2.3 T | ~$10,700 |
| Australia | Canberra | ~27.6 M | ~7,682,300 | ~$1.8 T | ~$66,400 |

| Partner grant | Effect | Eligible nations |
|---|---|---|
| Engineering Partnership (Germany) | vehicle HP +8% | Atlantic–Pacific bloc |
| Robotics Partnership (Japan) | vehicle speed +8% | Atlantic–Pacific bloc |
| Resource Partnership (Australia) | ore yield +8% | Atlantic–Pacific bloc |
| Riverine Logistics (Brazil) | naval cost -10%, naval speed +10% | any nation |
| Domestic Supply Chains (no partner) | structure cost -5% | any nation (the default) |

Every grant is in one value class (asserted by `src/engine/__checks__/partners.ts`).

### Iran GDP

Iran's figures (~$371 B nominal, ~$4,263 per capita, 2025) come from the same IMF WEO October 2026 vintage as the others (playtest 12: "N/A" under a "figures from IMF" heading looked unfinished). `formatGdp` still shows "N/A" for any future nation whose GDP is `null`, but every playable nation must have one (`src/app/home/__checks__/homeGlobe.ts`).

Sources: World Bank WDI; IMF WEO October 2026; CIA World Factbook. Population and GDP read on 1 January 2027:
- https://api.worldbank.org/v2/country/all/indicator/SP.POP.TOTL
- https://www.imf.org/external/datamapper/NGDPD and https://www.imf.org/external/datamapper/NGDPDPC (October 2026 vintage)
- https://www.cia.gov/the-world-factbook/field/population/country-comparison

Iran: population 92,417,681 (World Bank WDI 2025); land area 1,531,595 km² (CIA World Factbook); energy reserves from the US Energy Information Administration (EIA) country analysis; steel output from worldsteel, World Steel in Figures 2025 (2024 data).

## Starting blocs (rationale and sources)

Blocs only decide who starts allied in the "blocs" diplomacy modes; Presidents can change alliances in the match (except in Locked blocs). The lobby and skirmish setup show the rationale as one row of equal length per bloc, with the copy "Starting alignment loosely based on present-day agreements; not a judgement." The rows are data in `src/config/blocs.ts`.

| Bloc | Superpowers | Partners | Rationale (as shown in game) |
|---|---|---|---|
| Atlantic–Pacific Partnership | United States, United Kingdom | Germany, Japan, Australia | US and UK NATO founders (1949); Germany in NATO since 1955; US–Japan treaty (1960); Australia in ANZUS (1951) and AUKUS (2021). |
| Eurasian Partnership | Russia, China, Iran | none (non-aligned or domestic grants) | Russia–China treaty (2001); China–Iran 25-year agreement (2021); Russia–Iran strategic partnership treaty (2025, not a mutual-defence pact); all SCO members. |
| Non-aligned | none | Brazil | BRICS founder, independent foreign-policy tradition, trades with both groups. |

Sources for each claim (agreements are named by their published titles; no signatories are named):
- **NATO 1949 / Germany 1955:** NATO, "Member countries" and "The North Atlantic Treaty" (nato.int). The US and UK signed the treaty in April 1949; the Federal Republic of Germany joined in May 1955.
- **US–Japan 1960:** Treaty of Mutual Cooperation and Security between Japan and the United States of America, signed January 1960 (Ministry of Foreign Affairs of Japan, mofa.go.jp).
- **ANZUS 1951:** Security Treaty between Australia, New Zealand and the United States of America, signed September 1951 (Australian Treaty Series, dfat.gov.au).
- **AUKUS 2021:** the Australia–UK–US security partnership announced in September 2021 (Australian Department of Defence, defence.gov.au).
- **Russia–China 2001:** Treaty of Good-Neighbourliness and Friendly Cooperation, signed July 2001 (Ministry of Foreign Affairs of the People's Republic of China, fmprc.gov.cn).
- **China–Iran 2021:** the 25-year comprehensive cooperation agreement signed in March 2021 (reported by both foreign ministries).
- **Russia–Iran 2025:** Treaty on Comprehensive Strategic Partnership, signed January 2025; it contains no mutual-defence clause (Kremlin, kremlin.ru, treaty text).
- **SCO:** Shanghai Cooperation Organisation member states (sectsco.org): China and Russia founding members (2001), Iran a full member since July 2023.
- **BRICS / Brazil:** Brazil a founding member of the BRIC group (first summit 2009); Ministry of Foreign Affairs of Brazil (gov.br/mre).

---

## United States (`usa`)
- **In game:** playable superpower.
- **Climate / terrain:** Mostly temperate. The Arctic is in Alaska, the tropics are in Hawaii and southern Florida, and there are arid deserts in the Southwest. Terrain runs from central plains to the Rockies and the Appalachians.
- **Top industries / exports:** Refined and crude petroleum and LNG; aerospace (aircraft, engines, parts); semiconductors, machinery and pharmaceuticals.
- **Warfare / logistics geography:** It has Atlantic, Pacific, Gulf and Arctic (Alaska) coasts, and the Mississippi–Missouri inland waterway. Its interior distances are continental, and it has an extensive road, rail and air network.
- **Languages:** English (de facto national; no official language at the federal level historically, designated official by executive order in 2025); Spanish widely spoken.
- **Strategic profile:** A very large economy with a two-ocean reach. It has a leading aerospace and technology base and is a major energy producer.

**Current traits and how they map to reality**
| Trait | Real-world basis |
|---|---|
| Air Dominance (aircraft cost -25%, damage +30%) | Largest aerospace industry; major aircraft and engine exporter. |
| Rapid Construction (structures build 15% faster, cost -12%) | Large construction and prefab and logistics capacity (loose fit). |
| F-35B (unique unit) | A real type: a jet that takes off from a short deck and lands upright. |
| B-2 Strike (superweapon) | A real type of long-range bomber; its effect in the game is invented. |
| Airstrike, Recon Drone (support) | Air and UAV industry. |

**Suggested tweaks**
1. Replace Rapid Construction with **Energy Abundance** (power output +10%). This reflects the US position as the largest oil and gas producer, and it is a stronger factual anchor than prefab bases.
2. Alternatively, add a small naval cost reduction (-5%) to reflect the two-ocean coastline and shipbuilding base, at the cost of trimming the aircraft damage bonus to +10%.

## China (`china`)
- **In game:** playable superpower.
- **Climate / terrain:** Ranges from tropical in the south to subarctic in the north. The Tibetan Plateau and Himalaya lie in the west, the Gobi and Taklamakan deserts in the north-west, and fertile eastern plains in the east.
- **Top industries / exports:** Electronics and electrical machinery; machinery including EVs and batteries; steel, textiles and solar equipment. It is the world's largest manufacturing economy.
- **Warfare / logistics geography:** The long Pacific coastline holds the largest ports by throughput. The Yangtze and Yellow river systems and the Himalayan barrier also shape logistics, and the high-speed rail network is the world's largest.
- **Languages:** Standard Chinese (Mandarin); regional languages including Cantonese, Wu and others.
- **Strategic profile:** The world's largest manufacturing and shipbuilding base and the largest population of working age among these nations. It has very large port and rail infrastructure.

**Current traits and how they map to reality**
| Trait | Real-world basis |
|---|---|
| Manufacturing Scale (infantry -12% cost, train 20% faster) | High-volume manufacturing base. Framed as production capacity, not troop numbers (reworded in M4.3). |
| Standardised Kit (rifleman HP 140, structures -3%) | Large construction and materials industry; standard-issue protective equipment (reworded in M4.3). |
| QLU-11 Grenadier (unique infantry) | A real type of shoulder-fired grenade launcher. |
| Y-20 Airborne Drop (superweapon) | A real type of transport aircraft. |
| Paratrooper Drop, Recon Drone (support) | Recon Drone fits China's large UAV manufacturing sector. |

**Suggested tweaks**
1. Shift one passive from infantry to **industrial output**: structure cost -10% and naval build time -10%. This reflects China's position as the largest shipbuilder by tonnage and as a global steel producer. It is a more factual anchor than troop volume alone.
2. Done in M4.3: both China passives now carry industry-themed names ("Manufacturing Scale", "Standardised Kit") with the same numbers.

## United Kingdom (`united_kingdom`)
- **In game:** playable superpower.
- **Climate / terrain:** Temperate maritime. Lowlands lie in the south and east, with uplands and mountains in Scotland, Wales and northern England.
- **Top industries / exports:** Services (finance, insurance, professional services); machinery, vehicles and aerospace engines; pharmaceuticals and chemicals.
- **Warfare / logistics geography:** It is an island nation with a long, indented coastline (about 12,400 km) and the English Channel and North Sea approaches. Its main deep-water ports and North Sea energy fields are also relevant.
- **Languages:** English, plus Welsh, Scottish Gaelic and others regionally.
- **Strategic profile:** A long maritime tradition, a global financial centre, and an aerospace and defence engineering base.

**Current traits and how they map to reality**
| Trait | Real-world basis |
|---|---|
| Naval Tradition (naval HP +20%, build 15% faster) | Island geography and a long naval history. |
| Intelligence Network (all units sight +1, damage +13%) | Fictionalised. |
| L115A3 Sniper (marksman infantry) | A real type of long-range rifle, made in the country. |
| Storm Shadow Salvo (superweapon) | A real type of cruise missile; its effect in the game is invented. |
| Airstrike, Paratrooper Drop (support) | — |

**Suggested tweaks**
1. Add a small **economy** bonus, such as +500 starting credits, to reflect the large financial-services sector.
2. Give the aerospace engines sector a nod with **aircraft HP +10%**. This could replace part of the global sight bonus if balance needs it.

## Russia (`russia`)
- **In game:** playable superpower.
- **Climate / terrain:** Mostly continental and subarctic, with large Arctic tundra and the world's largest boreal forest (taiga). The western plains are broad, the Urals divide Europe from Asia, and Siberia lies to the east.
- **Top industries / exports:** Crude oil and petroleum products; natural gas; metals (steel, aluminium, nickel), coal, wheat and fertilisers.
- **Warfare / logistics geography:** It is the largest country by area, spanning 11 time zones. It has a long Arctic coastline and the Northern Sea Route, but few ice-free ports. The great river systems are the Volga, Ob, Yenisei and Lena. Interior distances are vast and the winters are harsh.
- **Languages:** Russian, plus many regional official languages.
- **Strategic profile:** Major energy and raw-materials exporter with heavy industry, vast territorial depth and a harsh winter climate.

**Current traits and how they map to reality**
| Trait | Real-world basis |
|---|---|
| Winter Hardened (infantry HP +6%, vehicle armor +5) | Harsh continental and subarctic climate. |
| Heavy Industry (power +25%, structures -11% cost, +10% build time) | Energy exporter with a metals and heavy-industry base. |
| Tornado-S Rocket Battery (replaces Artillery) | A real type of rocket launcher. |
| Iskander Salvo (superweapon) | A real type of missile; its effect in the game is invented. |
| Airstrike, Paratrooper Drop (support) | — |

**Suggested tweaks**
1. Add **naval build time +10%** as a drawback to reflect limited ice-free ports. Offset it with harvester HP +10% (resource extraction scale).
2. Frame Winter Hardened as climate adaptation, such as "Cold-Weather Equipment", rather than a population trait. This keeps the bonus grounded in geography.

## Iran (`iran`)
- **In game:** playable superpower (added in M4.2).
- **Climate / terrain:** Mostly arid and semi-arid, with a humid subtropical strip along the Caspian coast. A high central plateau holds two large salt deserts (Dasht-e Kavir and Dasht-e Lut) and is ringed by the Zagros range in the west and south-west and the Alborz range in the north.
- **Top industries / exports:** Crude oil, petroleum products and natural gas; petrochemicals; steel (about 31 Mt in 2024, 10th worldwide per worldsteel); motor vehicles, mostly for the domestic market; agricultural products such as pistachios.
- **Warfare / logistics geography:** It has a northern coast on the Caspian Sea and southern coasts on the Gulf and the Gulf of Oman. Mountain ranges channel movement onto the plateau through passes, and interior distances are large and dry.
- **Languages:** Persian (Farsi) is the official language; Azerbaijani, Kurdish and other languages are spoken regionally.
- **Strategic profile:** A major holder of energy reserves (per the US EIA, among the three largest proved oil reserves and the second-largest proved natural gas reserves) with a steel and vehicle industry, on a plateau between two seas.

**Current traits and how they map to reality**
| Trait | Real-world basis |
|---|---|
| Energy Reserves (power output +15%, aircraft cost -10%, ore yield +1%) | Very large proved oil and gas reserves (EIA). |
| Steel and Vehicle Industry (vehicle cost -9%) | Top-ten steel producer (worldsteel 2024); vehicles are the largest manufacturing industry outside hydrocarbons. |
| Fajr-5 Rocket Launcher (replaces Artillery) | A real type of rocket launcher. |
| Shahed Wave (superweapon) | A real type of drone; its effect in the game is invented. |
| Airstrike, Emergency Repair (support) | — |

**Notes**
1. GDP (~$371 B, ~$4,300 per capita) is from the same IMF October 2026 WEO vintage as the others.
2. No conflict, sanctions or casualty figures are used in country facts or traits. The real war is named only on the World Crisis card (`src/lib/realCrisis.ts`). The design dropped a drone unique unit for the same reason (docs/superpowers-design.md, rejected findings).

## Partner country sections

### Germany (`germany`)
- **In game:** partner country (not playable since M4.1). Partner grant: Engineering Partnership (vehicle HP +8%), for Atlantic–Pacific nations. In skirmish it can also join as a whole AI nation ("+ Partner nation") with the traits below.
- **Climate / terrain:** Temperate oceanic to continental. The North German Plain lies in the north, central uplands in the middle, and the Bavarian Alps in the south.
- **Top industries / exports:** Motor vehicles and parts; machinery and industrial equipment; chemicals and pharmaceuticals.
- **Warfare / logistics geography:** There is a short North Sea and Baltic coastline. The country has dense inland waterways (the Rhine, Elbe and Danube, and the Kiel Canal) and a dense rail and autobahn network. The open northern plain favours mechanised movement.
- **Languages:** German.
- **Strategic profile:** A leading engineering and manufacturing base at the centre of the European transport network. It imports most of its energy.

**Current traits and how they map to reality**
| Trait | Real-world basis |
|---|---|
| Precision Engineering (vehicle HP +15%, armor +10, build 10% slower) | Automotive and heavy machinery are the top exports. |
| Long Guns (artillery range 12) | Precision engineering and optics industry (fictionalised). |
| Bastion Tank (replaces Heavy Tank) | Automotive and heavy engineering base. |
| Hammerfall Barrage (superweapon) | Ties to the Long Guns theme. |
| Emergency Repair, Airstrike (support) | Emergency Repair fits the engineering and maintenance strengths. |

**Suggested tweaks**
1. Add a modest **power output -10%** as a drawback, reflecting reliance on energy imports. Offset it with a vehicle cost reduction of -5% (scale of the auto industry).
2. Use a **logistics** bonus such as harvester speed +10% to reflect the dense rail, road and Rhine waterway network.

### Japan (`japan`)
- **In game:** partner country (not playable since M4.1). Partner grant: Robotics Partnership (vehicle speed +8%), for Atlantic–Pacific nations. In skirmish it can also join as a whole AI nation ("+ Partner nation") with the traits below.
- **Climate / terrain:** Ranges from humid subtropical in the south to humid continental and subarctic in Hokkaido. About 70% of the land is mountainous and forested, with narrow coastal plains. The country is volcanic and seismically active.
- **Top industries / exports:** Motor vehicles and parts; electronics and semiconductor manufacturing equipment; industrial machinery and robotics.
- **Warfare / logistics geography:** It is an archipelago of four main islands plus about 14,000 smaller ones, with a long coastline (about 29,700 km). Mountainous interiors channel movement along the coasts. It relies on sea lanes for energy and food imports.
- **Languages:** Japanese.
- **Strategic profile:** An advanced manufacturing and robotics leader that depends on maritime trade and imported energy.

**Current traits and how they map to reality**
| Trait | Real-world basis |
|---|---|
| Precision Robotics (vehicle speed +15%, cost +5%) | Leading industrial-robot maker and major vehicle exporter. |
| Seismic Engineering (infantry armor +10, structures 5% faster) | Earthquake-resilient construction expertise (reworded in M4.3). |
| Raijin Walker (mech) | Robotics industry. |
| Raijin Storm (superweapon) | Fictional. |
| Emergency Repair, Recon Drone (support) | Disaster-response and repair capability. |

**Suggested tweaks**
1. The passive is now named Seismic Engineering (M4.3, same numbers). A later balance pass could replace its infantry-armor half with **structure HP +10%** to anchor it fully to seismic engineering.
2. Add a small **naval** bonus (naval build -10%) to reflect a top-tier shipbuilding industry and archipelago geography. Offset it with power output -5% for import dependence on energy.

### Australia (`australia`)
- **In game:** partner country (not playable since M4.1). Partner grant: Resource Partnership (ore yield +8%), for Atlantic–Pacific nations. In skirmish it can also join as a whole AI nation ("+ Partner nation") with the traits below.
- **Climate / terrain:** Mostly arid and semi-arid in the interior (the Outback), tropical in the north and temperate in the south-east and south-west. It is largely flat, with the Great Dividing Range along the east.
- **Top industries / exports:** Iron ore; coal and LNG; gold, lithium and agricultural products such as beef and wheat.
- **Warfare / logistics geography:** The coastline is very long: about 25,760 km per the CIA World Factbook (including islands). Geoscience Australia's finer-resolution measurement gives about 35,900 km for the mainland alone. Population and infrastructure sit mostly on the coast, and interior distances are vast and sparse. The country is separated from neighbours by sea.
- **Languages:** English.
- **Strategic profile:** An exporter of resources and energy with a large maritime domain. A small population is spread over a continent.

**Current traits and how they map to reality**
| Trait | Real-world basis |
|---|---|
| Resource Boom (12,000 start, ore +25%) | Major exporter of iron ore, coal, LNG and lithium. |
| Outback Haulers (harvester HP +25%, speed +15%) | Long-haul mining logistics (road trains, heavy-haul rail). |
| Dingo Raider (replaces Recon Buggy) | Off-road vehicles for vast interior distances. |
| Bushfire Front (superweapon) | Bushfire is a real hazard; it is framed as a fictional weapon. |
| Recon Drone, Emergency Repair (support) | Surveillance over vast areas. |

**Suggested tweaks**
1. Add a small **naval sight or HP** bonus to reflect the very large maritime domain. Pay for it by trimming starting credits to 11,500.
2. Consider a light **population constraint**: infantry cost +5%. This mirrors a small population relative to land area, and it balances the strong economy.

### Brazil (`brazil`)
- **In game:** partner country (not playable since M4.1). Partner grant: Riverine Logistics (naval cost -10%, naval speed +10%), for any nation. In skirmish it can also join as a whole AI nation ("+ Partner nation") with the traits below.
- **Climate / terrain:** Mostly tropical, with the Amazon rainforest in the north and the Brazilian Highlands (cerrado savanna) in the centre. The Pantanal wetlands lie to the west, and the south is temperate.
- **Top industries / exports:** Soybeans and other agricultural products (beef, sugar, coffee); crude oil, much of it from offshore pre-salt fields; iron ore. Aircraft manufacturing is also notable.
- **Warfare / logistics geography:** The Atlantic coastline is about 7,500 km long. The Amazon river system is the largest by discharge and a major inland waterway. Dense jungle limits road networks in the north.
- **Languages:** Portuguese.
- **Strategic profile:** An agricultural and resource powerhouse with large offshore oil reserves and huge river and jungle interiors.

**Current traits and how they map to reality**
| Trait | Real-world basis |
|---|---|
| Amazon Harvest (11,000 start, ore +15%) | Major exporter of iron ore and agricultural commodities. |
| Riverine Forces (naval -15% cost, +20% speed) | Amazon river system. |
| River Monitor (replaces Gunboat) | Riverine warfare. |
| Jungle Ambush (spawns infantry) | Dense rainforest terrain. |
| Paratrooper Drop, Emergency Repair (support) | — |

**Suggested tweaks**
1. Add **power output +10%** to reflect a large hydroelectric share of electricity (roughly 60%), with the Itaipu and Belo Monte dams among the largest. This is a strong, distinctive factual anchor.
2. Optionally, add an aircraft cost reduction (-5%) to reflect a sizeable aerospace manufacturer and regional-jet industry.

---

### Cross-cutting design notes
- Every current passive maps to geography, economy or industry. The China and Japan passives that needed care were reworded toward industry and engineering in M4.3 with the same numbers: China's two passives are now **Manufacturing Scale** and **Standardised Kit**, and Japan's second passive is **Seismic Engineering**. The retired names are recorded only in docs/superpowers-design.md (e); `src/engine/__checks__/tone.ts` keeps them out of everything else.
- Iran's traits rest on energy reserves and industry only; its superweapon is described as weather and terrain.
- The homepage globe and nation cards read short, sourced facts per country (capital, population, GDP, terrain) from `/src/config/countryFacts.ts`, so they stay data-driven and out of the simulation loop.
