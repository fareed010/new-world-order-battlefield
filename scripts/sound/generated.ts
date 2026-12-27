/** The music, the announcer and some effects are not in the repository (docs/audio.md): only who has the files can measure the whole mix. */
import { existsSync } from 'node:fs';
import path from 'node:path';

export const SOUNDS_MISSING = 'the music, the announcer and 13 effects are not in the public repository (docs/audio.md), and this test measures the whole mix. The maintainer runs it for you; listen to your change in the game';

/** By the same file as in next.config.ts. */
export const hasGeneratedSounds = (root: string): boolean => existsSync(path.join(root, 'public/audio/music/menu_lobby_loop.mp3'));
