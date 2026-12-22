# Credits for third-party assets

## Earth and map data (loop 2, `scripts/buildMapGeo.ts`)

| Used for | Source | Licence | Attribution to show |
| --- | --- | --- | --- |
| Detail of `public/geo/maps/{jpn,irn}/albedo.webp` | Sentinel-2 cloudless 2016, layer `s2cloudless_3857`, <https://s2maps.eu> | CC BY 4.0, stated in the layer's abstract in <https://tiles.maps.eox.at/wmts/1.0.0/WMTSCapabilities.xml> | Sentinel-2 cloudless - https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016) |
| Detail of `public/geo/maps/{gbr,deu}/albedo.webp` | Sentinel-2 cloudless 2017, layer `s2cloudless-2017_3857` | CC BY 4.0, same place (editions from 2018 on are non-commercial: do not use them) | As above, with "2017" |
| Colour and sea of all map albedos; `public/geo/earth/day.webp`, `day-4k.webp` | NASA Blue Marble Next Generation, July 2004, topography and bathymetry, 21600 x 10800, <https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/> | Public domain (NASA media guidelines) | NASA Earth Observatory, Reto Stöckli |
| `public/geo/earth/night.webp` | NASA Black Marble 2016, 3 km | Public domain | NASA Earth Observatory, Joshua Stevens, Suomi NPP VIIRS data from Miguel Román |
| `public/geo/earth/clouds.webp` | NASA Blue Marble 2002 clouds, 2048 x 1024, enlarged with procedural fine detail | Public domain | NASA Goddard Space Flight Center, Reto Stöckli |
| `public/geo/maps/*/height.png`, `public/geo/earth/normal.webp` | Terrain Tiles on AWS, zoom 4 to 6, which hold only GMTED2010 and ETOPO1 (<https://github.com/tilezen/joerd/blob/master/docs/data-sources.md>) | Public domain (USGS, NOAA) | Mapzen; GMTED2010 courtesy of the U.S. Geological Survey; ETOPO1 U.S. National Oceanic and Atmospheric Administration |
| Coastlines in all of the above, `public/geo/earth/ocean.webp` | Natural Earth 1:10m via `world-atlas` | Public domain | Made with Natural Earth |

All imagery was resampled and colour graded.
