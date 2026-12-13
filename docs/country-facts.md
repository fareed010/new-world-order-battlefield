# Country Fact Sheet for Game Design (8 playable nations)

Neutral, factual reference for designers. Figures are rounded and approximate.
- **Population:** World Bank WDI (SP.POP.TOTL), 2024.
- **Land area:** CIA World Factbook, land area only (water excluded).
- **GDP nominal and GDP per capita:** IMF World Economic Outlook, Oct 2024 database, 2024 estimates.
  - All GDP values are from the single Oct 2024 vintage (rounded). Later vintages (Apr/Oct 2025 WEO, and the Destatis tables that republish them) revise 2024 figures, e.g. China to ~$18.7 T / ~$13,300. Do not mix vintages; re-pull one vintage before values appear in any UI.

Gameplay rule used throughout: trait tweaks rest on geography, economy and industry only. None rest on religion, ethnicity or stereotype. If the homepage shows demographic facts, they should appear as sourced, neutral facts (e.g. from the CIA World Factbook). They should not drive game mechanics.

| Nation | Capital | Population (2024) | Land km² | GDP nominal (2024) | GDP/capita |
|---|---|---|---|---|---|
| United States | Washington, D.C. | ~340.1 M | ~9,147,600 | ~$29.2 T | ~$85,400 |
| China | Beijing | ~1,409 M | ~9,326,400 | ~$18.3 T | ~$13,000 |
| Germany | Berlin | ~83.5 M | ~348,700 | ~$4.7 T | ~$55,500 |
| Japan | Tokyo | ~124 M | ~364,500 | ~$4.1 T | ~$32,900 |
| United Kingdom | London | ~69.2 M | ~241,900 | ~$3.6 T | ~$52,400 |
| Brazil | Brasília | ~212.0 M | ~8,358,100 | ~$2.2 T | ~$10,300 |
| Russia | Moscow | ~143.5 M | ~16,377,700 | ~$2.2 T | ~$15,000 |
| Australia | Canberra | ~27.2 M | ~7,682,300 | ~$1.8 T | ~$66,000 |

Sources: World Bank WDI; IMF WEO Oct 2024; CIA World Factbook. Secondary confirmation came from Destatis international tables:
- https://www.destatis.de/EN/Themes/Countries-Regions/International-Statistics/Data-Topic/Tables/BasicData_Population.html
- https://www.destatis.de/EN/Themes/Countries-Regions/International-Statistics/Data-Topic/Tables/BasicData_GDP_PerCapita.html
- https://www.imf.org/en/publications/weo/weo-database/2024/october/index.md
- https://www.cia.gov/the-world-factbook/field/population/country-comparison

---

## United States (`usa`)
- **Climate / terrain:** Mostly temperate. The Arctic is in Alaska, the tropics are in Hawaii and southern Florida, and there are arid deserts in the Southwest. Terrain runs from central plains to the Rockies and the Appalachians.
- **Top industries / exports:** Refined and crude petroleum and LNG; aerospace (aircraft, engines, parts); semiconductors, machinery and pharmaceuticals.
- **Warfare / logistics geography:** It has Atlantic, Pacific, Gulf and Arctic (Alaska) coasts, and the Mississippi–Missouri inland waterway. Its interior distances are continental, and it has an extensive road, rail and air network.
- **Languages:** English (de facto national; no official language at the federal level historically, designated official by executive order in 2025); Spanish widely spoken.
- **Strategic profile:** A very large economy with a two-ocean reach. It has a leading aerospace and technology base and is a major energy producer.

**Current traits and how they map to reality**
| Trait | Real-world basis |
|---|---|
| Air Dominance (aircraft cost -10%, damage +15%) | Largest aerospace industry; major aircraft and engine exporter. |
| Rapid Construction (structures build 10% faster) | Large construction and prefab and logistics capacity (loose fit). |
| Talon VTOL (unique unit) | Aerospace / VTOL R&D. |
| Orbital Lance (superweapon) | Large space-launch sector (fictionalised). |
| Airstrike, Recon Drone (support) | Air and UAV industry. |

**Suggested tweaks**
1. Replace Rapid Construction with **Energy Abundance** (power output +10%). This reflects the US position as the largest oil and gas producer, and it is a stronger factual anchor than prefab bases.
2. Alternatively, add a small naval cost reduction (-5%) to reflect the two-ocean coastline and shipbuilding base, at the cost of trimming the aircraft damage bonus to +10%.

## Germany (`germany`)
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

## China (`china`)
- **Climate / terrain:** Ranges from tropical in the south to subarctic in the north. The Tibetan Plateau and Himalaya lie in the west, the Gobi and Taklamakan deserts in the north-west, and fertile eastern plains in the east.
- **Top industries / exports:** Electronics and electrical machinery; machinery including EVs and batteries; steel, textiles and solar equipment. It is the world's largest manufacturing economy.
- **Warfare / logistics geography:** The long Pacific coastline holds the largest ports by throughput. The Yangtze and Yellow river systems and the Himalayan barrier also shape logistics, and the high-speed rail network is the world's largest.
- **Languages:** Standard Chinese (Mandarin); regional languages including Cantonese, Wu and others.
- **Strategic profile:** The world's largest manufacturing and shipbuilding base and the largest population of working age among these nations. It has very large port and rail infrastructure.

**Current traits and how they map to reality**
| Trait | Real-world basis |
|---|---|
| Mass Mobilization (infantry -15% cost, train 20% faster) | Loose fit: loosely tied to large population size. Cheap, fast, expendable infantry echoes the "human wave" trope, so reframe it (see tweaks). |
| Hardened Conscripts (rifleman HP 140, structures -5%) | Large state-led construction and materials industry (structure-cost half). |
| Jade Guard (unique infantry) | Fictional. |
| Rally Call (superweapon) | Fictional. |
| Paratrooper Drop, Recon Drone (support) | Recon Drone fits China's large UAV manufacturing sector. |

**Suggested tweaks**
1. Shift one passive from infantry to **industrial output**: structure cost -10% and naval build time -10%. This reflects China's position as the largest shipbuilder by tonnage and as a global steel producer. It is a more factual anchor than troop volume alone.
2. Rename "Hardened Conscripts" to something industry-themed, such as "State Industry", and drop the "conscripts" wording. This avoids a human-wave trope.

## Australia (`australia`)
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

## United Kingdom (`united_kingdom`)
- **Climate / terrain:** Temperate maritime. Lowlands lie in the south and east, with uplands and mountains in Scotland, Wales and northern England.
- **Top industries / exports:** Services (finance, insurance, professional services); machinery, vehicles and aerospace engines; pharmaceuticals and chemicals.
- **Warfare / logistics geography:** It is an island nation with a long, indented coastline (about 12,400 km) and the English Channel and North Sea approaches. Its main deep-water ports and North Sea energy fields are also relevant.
- **Languages:** English, plus Welsh, Scottish Gaelic and others regionally.
- **Strategic profile:** A long maritime tradition, a global financial centre, and an aerospace and defence engineering base.

**Current traits and how they map to reality**
| Trait | Real-world basis |
|---|---|
| Naval Tradition (naval HP +20%, build 15% faster) | Island geography and a long naval history. |
| Intelligence Network (all units sight +1) | Fictionalised. |
| Highland Ranger (marksman infantry) | Upland terrain of Scotland and Wales. |
| Tempest Salvo (cruise missiles) | Aerospace and missile engineering (fictionalised). |
| Recon Drone, Paratrooper Drop (support) | — |

**Suggested tweaks**
1. Add a small **economy** bonus, such as +500 starting credits, to reflect the large financial-services sector.
2. Give the aerospace engines sector a nod with **aircraft HP +10%**. This could replace part of the global sight bonus if balance needs it.

## Japan (`japan`)
- **Climate / terrain:** Ranges from humid subtropical in the south to humid continental and subarctic in Hokkaido. About 70% of the land is mountainous and forested, with narrow coastal plains. The country is volcanic and seismically active.
- **Top industries / exports:** Motor vehicles and parts; electronics and semiconductor manufacturing equipment; industrial machinery and robotics.
- **Warfare / logistics geography:** It is an archipelago of four main islands plus about 14,000 smaller ones, with a long coastline (about 29,700 km). Mountainous interiors channel movement along the coasts. It relies on sea lanes for energy and food imports.
- **Languages:** Japanese.
- **Strategic profile:** An advanced manufacturing and robotics leader that depends on maritime trade and imported energy.

**Current traits and how they map to reality**
| Trait | Real-world basis |
|---|---|
| Precision Robotics (vehicle speed +15%, cost +5%) | Leading industrial-robot maker and major vehicle exporter. |
| Disciplined Defence (infantry armor +10, structures 5% faster) | Earthquake-resilient construction expertise (structures half). |
| Raijin Walker (mech) | Robotics industry. |
| Raijin Storm (superweapon) | Fictional. |
| Emergency Repair, Recon Drone (support) | Disaster-response and repair capability. |

**Suggested tweaks**
1. Replace the infantry-armor half of Disciplined Defence with **structure HP +10%**. This anchors it to seismic engineering, which is factual, rather than a cultural "discipline" framing.
2. Add a small **naval** bonus (naval build -10%) to reflect a top-tier shipbuilding industry and archipelago geography. Offset it with power output -5% for import dependence on energy.

## Brazil (`brazil`)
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

## Russia (`russia`)
- **Climate / terrain:** Mostly continental and subarctic, with large Arctic tundra and the world's largest boreal forest (taiga). The western plains are broad, the Urals divide Europe from Asia, and Siberia lies to the east.
- **Top industries / exports:** Crude oil and petroleum products; natural gas; metals (steel, aluminium, nickel), coal, wheat and fertilisers.
- **Warfare / logistics geography:** It is the largest country by area, spanning 11 time zones. It has a long Arctic coastline and the Northern Sea Route, but few ice-free ports. The great river systems are the Volga, Ob, Yenisei and Lena. Interior distances are vast and the winters are harsh.
- **Languages:** Russian, plus many regional official languages.
- **Strategic profile:** Major energy and raw-materials exporter with heavy industry, vast territorial depth and a harsh winter climate.

**Current traits and how they map to reality**
| Trait | Real-world basis |
|---|---|
| Winter Hardened (infantry HP +10%, vehicle armor +5) | Harsh continental and subarctic climate. |
| Heavy Industry (power +25%, structures -10% cost, +10% build time) | Energy exporter with a metals and heavy-industry base. |
| Volna Rocket Battery (replaces Artillery) | Fictional. |
| Tsar Bombardment (superweapon) | Fictional. |
| Airstrike, Paratrooper Drop (support) | — |

**Suggested tweaks**
1. Add **naval build time +10%** as a drawback to reflect limited ice-free ports. Offset it with harvester HP +10% (resource extraction scale).
2. Frame Winter Hardened as climate adaptation, such as "Cold-Weather Equipment", rather than a population trait. This keeps the bonus grounded in geography.

---

### Cross-cutting design notes
- Every current passive already maps to geography, economy or industry. The only framing that needs care is "Mass Mobilization" and "Hardened Conscripts" (China) and "Disciplined Defence" (Japan): reword these toward industry and engineering.
- A good data source for a homepage globe is short, sourced facts per country (capital, population, GDP, terrain). Keep these in `/src/config/countries.ts` as a `realWorld` block, or in a separate `/src/config/countryFacts.ts`, so they stay data-driven and out of the simulation loop.
