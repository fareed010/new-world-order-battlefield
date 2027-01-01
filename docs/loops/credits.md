# Credits for third-party assets

Checked against `public/` on 27 December 2026, at the end of loop 132. The licence of the Sentinel-2 pictures asks for its line to be shown: it stands in the **Menu** of every match. All models of units, buildings, ships and missiles, and all effects
of fire, smoke, dust and water, are made by this project's own code. World Crisis brought two things from outside: the map of the Gulf and the recordings of the battlefield, both listed below.

## Earth and map data (loop 2, `scripts/buildMapGeo.ts`)

| Used for | Source | Licence | Attribution to show |
| --- | --- | --- | --- |
| Detail of `public/geo/maps/{jpn,irn,gulf}/albedo.webp` | Sentinel-2 cloudless 2016, layer `s2cloudless_3857`, <https://s2maps.eu> | CC BY 4.0, stated in the layer's abstract in <https://tiles.maps.eox.at/wmts/1.0.0/WMTSCapabilities.xml> | Sentinel-2 cloudless - https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016) |
| Detail of `public/geo/maps/{gbr,deu}/albedo.webp` | Sentinel-2 cloudless 2017, layer `s2cloudless-2017_3857` | CC BY 4.0, same place (editions from 2018 on are non-commercial: do not use them) | As above, with "2017" |
| Colour and sea of all map albedos; `public/geo/earth/day.webp`, `day-4k.webp` | NASA Blue Marble Next Generation, July 2004, topography and bathymetry, 21600 x 10800, <https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/> | Public domain (NASA media guidelines) | NASA Earth Observatory, Reto Stöckli |
| `public/geo/earth/night.webp` | NASA Black Marble 2016, 3 km | Public domain | NASA Earth Observatory, Joshua Stevens, Suomi NPP VIIRS data from Miguel Román |
| `public/geo/earth/clouds.webp` | NASA Blue Marble 2002 clouds, 2048 x 1024, enlarged with procedural fine detail | Public domain | NASA Goddard Space Flight Center, Reto Stöckli |
| Country round each map: `public/geo/maps/*/around.webp` | Cut from `public/geo/earth/day.webp` (NASA Blue Marble Next Generation) | Public domain | NASA Earth Observatory, Reto Stöckli |
| `public/geo/maps/*/around.png` | Terrain Tiles on AWS, zoom 1 to 4 (GMTED2010, ETOPO1) | Public domain (USGS, NOAA) | As for `height.png` |
| `public/geo/maps/*/height.png`, `public/geo/earth/normal.webp` | Terrain Tiles on AWS, zoom 4 to 6, which hold only GMTED2010 and ETOPO1 (<https://github.com/tilezen/joerd/blob/master/docs/data-sources.md>) | Public domain (USGS, NOAA) | Mapzen; GMTED2010 courtesy of the U.S. Geological Survey; ETOPO1 U.S. National Oceanic and Atmospheric Administration |
| Coastlines in all of the above, `public/geo/earth/ocean.webp` | Natural Earth 1:10m via `world-atlas` | Public domain | Made with Natural Earth |

The world map's tiles (`src/config/maps/world.json`, `scripts/generateWorldMap.ts`) come from Natural Earth 1:50m land (via `world-atlas`), rivers and lakes (<https://github.com/nvkelso/natural-earth-vector>, public domain) and the elevation tiles above.

The Gulf's tiles and zones (`src/config/maps/gulf.json`, `scripts/generateTheatreMap.ts`, loop 123) come from Natural Earth 1:10m: land and countries via `world-atlas`, river centerlines and lakes from <https://github.com/nvkelso/natural-earth-vector> v5.1.2 (public domain), and from the elevation tiles above. The places of bases, towns and ports in `src/config/theatre/gulf.ts` are rounded to tiles of 10 km from public maps.

Borders and country names on the globe (`public/geo/globe.json`, `nations.json`, `names.json`, `scripts/buildGlobe.ts`) come from Natural Earth 1:110m and 1:50m via `world-atlas`, public domain. Natural Earth draws who holds the ground; changed here: Crimea is not part of Russia's outline. The countries that the war map colours are those of `gulf.json`. The lights of the towns by night are NASA Black Marble, `night.webp` above.

All imagery was resampled and colour graded.

## Battlefield terrain (loop 4, `public/terrain/`)

All from Poly Haven, <https://polyhaven.com>, licence CC0 (<https://polyhaven.com/license>). No attribution is required; "Textures and plants: Poly Haven" is a courtesy. Each was resized, recoloured to a neutral brightness and packed: colour in `<name>.webp`, normal and height in `<name>_nh.webp`.

| File | Source asset |
| --- | --- |
| `grass*.webp` | <https://polyhaven.com/a/leafy_grass> |
| `soil*.webp` | <https://polyhaven.com/a/forest_ground_04> |
| `arid*.webp` | <https://polyhaven.com/a/dry_ground_rocks> |
| `rock*.webp` | <https://polyhaven.com/a/rock_face_03> |
| `sand*.webp` | <https://polyhaven.com/a/aerial_beach_01> |
| `snow*.webp` | <https://polyhaven.com/a/snow_02> |
| `foliage*.webp` | Cut from the models <https://polyhaven.com/a/fir_tree_01>, <https://polyhaven.com/a/searsia_lucida>, <https://polyhaven.com/a/jacaranda_tree> and <https://polyhaven.com/a/grass_medium_01>; the palm frond and the leafy bough were drawn for this project |

`<name>-half.webp` is the same picture at half size, made by `scripts/buildLightLand.ts`.

## Building textures (loop 6, `src/app/play/[matchId]/game3d/structures/textures/`)

| Used for | Source | Licence | Attribution to show |
| --- | --- | --- | --- |
| `color.webp`, `surface.jpg` (walls, roofs, paving, metal, wood and cloth of all buildings) | ambientCG, <https://ambientcg.com>: Concrete034, Concrete046, CorrugatedSteel005, Asphalt025C, Bricks085, MetalPlates013, PaintedMetal004, DiamondPlate008C, Gravel022, Fabric062, Planks021, Rust004, PaintedPlaster017 (1K JPG) | CC0 1.0 (<https://docs.ambientcg.com/license/>) | None required; "Textures from ambientCG.com" |

The photos were resized to 512 px, evened out in brightness and packed into one file each for colour and surface. `*-half.*` are the same at half size, made by `scripts/buildLightWalls.ts`.

## Menu lettering (loop 102, `src/app/menu/`)

| Used for | Source | Licence | Attribution to show |
| --- | --- | --- | --- |
| The logo's letters (`logoPaths.ts`, outlines cut and worn by a script) and the menu's font (`font.ts`, served by `next/font`) | Saira Condensed ExtraBold and Saira Extra Condensed, Omnibus-Type, <https://fonts.google.com/specimen/Saira+Extra+Condensed> | SIL Open Font License 1.1 | None required |

## Sound of the battlefield (loop 124, `public/audio/field/`)

Real recordings, cut, mixed and filtered by `scripts/sound/build.ts` as `scripts/sound/recordings.ts` says. From the videos only the sound was used. All of them show training, exercises, tests, the fireworks of a festival or everyday machines: none is a recording of an attack. Checked on 26 December 2026: the licence of each Wikimedia Commons file through the Commons API; BigSoundBank's CC0 on <https://bigsoundbank.com/licenses.html>; NASA's on <https://www.nasa.gov/nasa-brand-center/images-and-media/>. No attribution is required for any of them; the names are a courtesy. The use of US military and NASA material does not mean that they endorse this game.

| Used for | Recording | Author | Licence |
| --- | --- | --- | --- |
| `weapon_vehicle_mg` | [M240 Machine Gun range (955234)](https://commons.wikimedia.org/wiki/File:M240_Machine_Gun_range_%28955234%29.webm) | U.S. Army, Vincenzo Vitiello | Public domain (work of the US government) |
| `weapon_artillery`, `weapon_naval_gun`, `explosion_small`, `explosion_large`, `impact_heavy`, `jet_boom`, `launch_ballistic`, `interceptor_launch`, `mine_burst` | [4-319th AFAR 173rd Airborne Brigade LFX](https://commons.wikimedia.org/wiki/File:4-319th_AFAR_173rd_Airborne_Brigade_LFX.webm) | U.S. Army, Markus Rauchenberger | Public domain (work of the US government) |
| `weapon_tank_cannon`, `weapon_artillery`, `weapon_naval_gun`, `explosion_small`, `explosion_large`, `impact_heavy`, `barrage_far`, `launch_ballistic`, `intercept_burst` | [French soldiers conduct a live fire mission with CAESAR howitzers (2018-03-05)](https://commons.wikimedia.org/wiki/File:French_soldiers_conduct_a_live_fire_mission_with_CAESAR_howitzers_%282018-03-05%29.webm) | U.S. Army, Christoph Koppers | Public domain (work of the US government) |
| `weapon_heli_gun`, `weapon_rocket`, `weapon_tank_cannon`, `weapon_artillery`, `weapon_naval_gun`, `explosion_small`, `explosion_large`, `impact_heavy`, `jet_boom`, `launch_ballistic`, `launch_cruise`, `interceptor_launch`, `intercept_burst` | [JMTG-U Ukrainian 2S1 Howitzer B-Roll](https://commons.wikimedia.org/wiki/File:JMTG-U_Ukrainian_2S1_Howitzer_B-Roll.ogv) | U.S. Army, Kayla Christopher | Public domain (work of the US government) |
| `weapon_tank_cannon`, `explosion_large`, `impact_heavy`, `intercept_burst` | [M777A2 Howitzer Training (1000863)](https://commons.wikimedia.org/wiki/File:M777A2_Howitzer_Training_%281000863%29.webm) | U.S. Army Reserve, Vontrae Hampton | Public domain (work of the US government) |
| `weapon_rifle`, `explosion_small` | [Rifle shot #1](https://bigsoundbank.com/rifle-shot-1-s2853.html) | Joseph Sardin | CC0 1.0 |
| `weapon_rifle`, `explosion_small` | [Rifle shot #2](https://bigsoundbank.com/rifle-shot-2-s2854.html) | Joseph Sardin | CC0 1.0 |
| `weapon_rocket`, `launch_ballistic`, `launch_cruise`, `launch_drone`, `interceptor_launch` | [USS Paul Ignatius (DDG 117) - At-Sea Demo-Formidable Shield 2021 launch](https://commons.wikimedia.org/wiki/File:USS_Paul_Ignatius_%28DDG_117%29_-_At-Sea_Demo-Formidable_Shield_2021_launch.webm) | U.S. Navy, Nathan T. Beard | Public domain (work of the US government) |
| `weapon_rocket`, `launch_ballistic`, `launch_cruise`, `launch_drone`, `interceptor_launch` | [230520-N-NQ285-2004 - USS Porter SM-2 launch Formidable Shield 2023](https://commons.wikimedia.org/wiki/File:230520-N-NQ285-2004_-_USS_Porter_SM-2_launch_Formidable_Shield_2023.webm) | U.S. Navy, Sawyer Connally | Public domain (work of the US government) |
| `weapon_rocket`, `launch_ballistic`, `launch_drone`, `missile_incoming`, `interceptor_launch` | [RD 25 - U S Marines conduct HIMARS Live-Fire alongside JGSDF MLRS (978403)](https://commons.wikimedia.org/wiki/File:RD_25_-_U_S_Marines_conduct_HIMARS_Live-Fire_alongside_JGSDF_MLRS_%28978403%29.webm) | U.S. Marine Corps, Nevaeh Segura | Public domain (work of the US government) |
| `barrage_far` | [Explosions-LS100150](https://commons.wikimedia.org/wiki/File:Explosions-LS100150.ogg) | Fg2 | Public domain (given by the author) |
| `barrage_far` | [Explosions-LS100152](https://commons.wikimedia.org/wiki/File:Explosions-LS100152.ogg) | Fg2 | Public domain (given by the author) |
| `barrage_far` | [Explosions-LS100155](https://commons.wikimedia.org/wiki/File:Explosions-LS100155.ogg) | Fg2 | Public domain (given by the author) |
| `explosion_large`, `impact_heavy`, `jet_boom` | [Thunder #8](https://bigsoundbank.com/thunder-8-s3181.html) | Joseph Sardin | CC0 1.0 |
| `explosion_small`, `explosion_large`, `impact_heavy`, `debris` | [Fall of stones](https://bigsoundbank.com/fall-of-stone-s1022.html) | Joseph Sardin | CC0 1.0 |
| `debris` | [Falling steel bar #4](https://bigsoundbank.com/falling-sheet-steel-bar-4-s1774.html) | Joseph Sardin | CC0 1.0 |
| `jet_pass`, `missile_incoming` | [X-59 first flight, B-roll](https://images.nasa.gov/details/AFRC-2025-14544-X-59_First_Flight_4K_MEDIA_BROLL_v4_10-28-25) | NASA | Public domain (work of the US government) |
| `jet_pass`, `jet_boom`, `missile_incoming` | [CarpetDIEM 3: sonic booms at the ground recorders](https://images.nasa.gov/details/AFRC-2024-14068-3-CarpetDIEM3_VF) | NASA | Public domain (work of the US government) |
| `jet_pass`, `launch_ballistic`, `launch_cruise`, `run_jet` | [CarpetDIEM II: aircraft on the ground](https://images.nasa.gov/details/AFRC_2022_13854_CarpetDIEM_II_VIDEO_FILE) | NASA | Public domain (work of the US government) |
| `radio_chatter` | [X-59 flight 17, cockpit and control room](https://images.nasa.gov/details/AFRC-2026-14622-X-59_Flt17_FSS_B-ROLL_6-5-26_YT) | NASA | Public domain (work of the US government) |
| `run_rotor` | [2 helicopters, start and takeoff #1](https://bigsoundbank.com/2-helicopters-start-and-takeoff-1-s2732.html) | Joseph Sardin | CC0 1.0 |
| `run_tank` | [Excavator, engine](https://bigsoundbank.com/excavator-engine-s2147.html) | Joseph Sardin | CC0 1.0 |
| `run_tracks` | [Excavator driving on its tracks](https://bigsoundbank.com/excavator-displacement-s2149.html) | Joseph Sardin | CC0 1.0 |
| `run_truck` | [Truck, engine](https://bigsoundbank.com/truck-engine-s1145.html) | Joseph Sardin | CC0 1.0 |
| `launch_drone`, `drone_engine` | [Small petrol engine](https://bigsoundbank.com/small-gasoline-engine-s0966.html) | Joseph Sardin | CC0 1.0 |
| `run_ship` | [Boat, lower deck at the stern](https://bigsoundbank.com/boat-lower-deck-in-rearward-s0696.html) | Joseph Sardin | CC0 1.0 |
| `mine_burst`, `run_wash` | [Slightly rough sea](https://bigsoundbank.com/slightly-agitated-sea-s0915.html) | Joseph Sardin | CC0 1.0 |
| `wind_open` | [Strong wind #4](https://bigsoundbank.com/strong-wind-4-s0154.html) | Joseph Sardin | CC0 1.0 |
| `siren` | [National alert signal, siren](https://bigsoundbank.com/national-alert-signal-s3259.html) | Joseph Sardin | CC0 1.0 |
| `ship_horn` | [Ship's horn #1](https://bigsoundbank.com/horn-of-a-ship-1-s0261.html) | Joseph Sardin | CC0 1.0 |
| `ship_horn` | [Ocean liner, horn #3](https://bigsoundbank.com/ocean-liner-horn-3-s3507.html) | Joseph Sardin | CC0 1.0 |
| `ship_horn` | [Ocean liner, horn #4](https://bigsoundbank.com/ocean-liner-horn-4-s3508.html) | Joseph Sardin | CC0 1.0 |
| `radio_chatter` | [Walkie-talkie being keyed](https://bigsoundbank.com/walkie-talkie-conversation-s0591.html) | Joseph Sardin | CC0 1.0 |

`radio_chatter` is real radio traffic cut into pieces of about a tenth of a second, each turned round and moved, so that no word should be left. Nobody has listened to confirm it.

Everything else that sounds is no recording: the announcer, the music and a few effects were generated for this project with ElevenLabs, and the interface sounds, `ui_talk` and `ui_request` among them, are made by `scripts/buildUiSounds.ts`. See [audio.md](../audio.md).
