# Credits for third-party assets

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
| `foliage.webp` | Cut from the models <https://polyhaven.com/a/fir_tree_01>, <https://polyhaven.com/a/searsia_lucida>, <https://polyhaven.com/a/jacaranda_tree> and <https://polyhaven.com/a/grass_medium_01>; the palm frond and the leafy bough were drawn for this project |

## Building textures (loop 6, `src/app/play/[matchId]/game3d/structures/textures/`)

| Used for | Source | Licence | Attribution to show |
| --- | --- | --- | --- |
| `color.webp`, `surface.jpg` (walls, roofs, paving, metal, wood and cloth of all buildings) | ambientCG, <https://ambientcg.com>: Concrete034, Concrete046, CorrugatedSteel005, Asphalt025C, Bricks085, MetalPlates013, PaintedMetal004, DiamondPlate008C, Gravel022, Fabric062, Planks021, Rust004, PaintedPlaster017 (1K JPG) | CC0 1.0 (<https://docs.ambientcg.com/license/>) | None required; "Textures from ambientCG.com" |

The photos were resized to 512 px, evened out in brightness and packed into one file each for colour and surface.

## Menu lettering (loop 102, `src/app/menu/`)

| Used for | Source | Licence | Attribution to show |
| --- | --- | --- | --- |
| The logo's letters (`logoPaths.ts`, outlines cut and worn by a script) and the menu's font (`font.ts`, served by `next/font`) | Saira Condensed ExtraBold and Saira Extra Condensed, Omnibus-Type, <https://fonts.google.com/specimen/Saira+Extra+Condensed> | SIL Open Font License 1.1 | None required |
