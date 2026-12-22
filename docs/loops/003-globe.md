# Loop 3: the Earth

Owns: `game3d/globe/`.

Build a photoreal Earth from `public/geo/` textures (use the Blue Marble copy at a lower size until loop 2 lands
them): day and night sides with city lights along the terminator, sun glint on oceans, moving cloud layer with
shadows, Rayleigh-style atmosphere rim visible from space, stars, sun. Real sphere geometry in map scale: the active
map's patch sits at its true longitude and latitude and its size on the sphere is correct, using
`src/config/maps/georef.ts` (loop 2, same hour; code to the interface `tileToLonLat(mapId, x, y)`).

Provide the hand-over from globe to battlefield: a function that takes camera altitude and returns the blend, so the
satellite patch on the sphere lines up with the flat battlefield terrain and dissolves into it with no visible jump.
Country outlines and capital markers glow for playable nations, from `public/geo/globe.json`. Also export a
standalone `EarthView` for the home page later: drag to spin, scroll to zoom, pick a country by click.

Screenshots: full disc, limb close-up, terminator with city lights, and five steps of a descent into Iran.
