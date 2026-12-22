# Loop 2: real Earth data for every map

Owns: `scripts/buildMapGeo.ts`, `src/config/maps/georef.ts`, `public/geo/`, except `globe.json`.

1. Recover the exact projection each map in `src/config/maps/*.json` was generated with (rotated Mercator fit in
   `scripts/generateCountryMap.ts`; see each map's `source`). Export `tileToLonLat(mapId, x, y)` and its inverse. Prove it: rasterise
   the border again and require over 97% agreement between land and water tiles for all nine maps.
2. Bake `height.png`, `albedo.webp` and `meta.json` for all nine maps by resampling real tiles through that projection:
   elevation from AWS Terrain Tiles (terrarium), imagery from Sentinel-2 cloudless 2016 by EOX (confirm the layer's
   licence is CC BY 4.0; use NASA Blue Marble if it is not). Colour-correct so land looks natural, not dark green mud.
   Fill sea with a clean depth-tinted colour. Keep each albedo under 900 KB.
3. Bake globe textures from NASA Blue Marble and Black Marble: day 8192 x 4096, night lights 4096 x 2048, clouds
   4096 x 2048, normal or bump and ocean mask 4096 x 2048. Under 6 MB in total.
4. Make the script re-runnable with a tile cache in the scratchpad, polite concurrency (at most 8 requests) and a
   `--check` mode that needs no network.

View every baked image and confirm the country is recognisable and correctly placed.
