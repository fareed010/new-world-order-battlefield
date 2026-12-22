# Loop 4: battlefield terrain and water

Owns: `game3d/terrain/`.

Turn a map into ground worth driving on. Heights come from the real elevation in `height.png` (loop 2, same hour; use
a synthetic fallback when it is missing), scaled for drama, then made to agree with gameplay tiles: `Rock` tiles rise
as real cliffs and ridges, passable tiles stay gentle enough to drive, `Water` and `River` tiles sit below water
level, `Ford` is shallow, `Beach` slopes into the sea. Implement `heightAt`, `normalAt` and `raycast` on the CPU from
the same data as the mesh, matching it to within 0.01.

Look: chunked mesh with level of detail; satellite albedo from far away blending into detailed PBR ground up close
(CC0 grass, dirt, rock, sand, snow textures at 1K, triplanar on cliffs, chosen by slope, height, climate and tile
type). At eye level it must hold up in first person. Ore tiles are visible glittering deposits that shrink as `ore`
is mined. Water has waves, depth colour, shoreline foam and sky reflection. Scatter instanced trees, bushes, rocks
and grass by climate, with wind, never on tiles that hold a structure. Fog of war is a smooth GPU texture: unexplored
is dark, explored is dim and desaturated, visible is clear.

Screenshots: command view, third-person height and eye level on Iran, UK, Russia and Brazil.
