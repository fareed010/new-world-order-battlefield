# Audio assets

The battlefield in `public/audio/field/` is made of **real recordings** in the public domain or under CC0 (next section; credits in `docs/loops/credits.md`). The announcer, the music and the few effects left in `public/audio/sfx/` were **generated with ElevenLabs for this project** (December 2026) on a single ElevenLabs flow (`x0RIEpgGRF72yvvt5xkH`). The interface sounds are made by a script. Nothing is sourced from other games. The runtime index is `public/audio/manifest.json`, and `src/app/audio/recorded.json` for the recordings; the planning spec (triggers, priorities, integration notes) is `docs/audio-manifest.json`.

**The generated files are not in the public repository**, as ElevenLabs' terms do not allow passing them on as separate files: `.gitignore` leaves them out, and the catalog check fails for one that it does not. `next.config.ts` looks for them; without them nothing asks for them, and a few cues use the synthesised sounds of `src/app/audio/synth.ts` (never the announcer: the cue beside his line has it already). `npm run test:sound` and `npm run test:war-sound` measure the whole mix, so they need the files. A free replacement goes to the same path: take its line out of `.gitignore`, and credit it in [loops/credits.md](loops/credits.md).

## The battlefield: real recordings

`scripts/sound/recordings.ts` lists every recording with its author, page and licence, and says how each sound is cut and layered. `scripts/sound/build.ts` builds them:

```sh
npx tsx scripts/sound/build.ts --from=<folder>                    # all, needs ffmpeg
npx tsx scripts/sound/build.ts --from=<folder> --only=siren --wav=<folder>   # one, and as WAV to look at
```

`<folder>` holds one file per recording, named by its id (`g2s1.flac`), downloaded by hand from the page given there; the recordings themselves are not in the repository. A new sound needs an entry in `recordings.ts`, a line in `FIELD` in `catalog.ts`, its recording in `docs/loops/credits.md` and, in `engine.ts`, a rule, a `REACH` and, if it is loud, a place in `ECHOED`. `src/app/audio/__checks__/catalog.ts` fails when one of the first three is missing.

- **Banks.** One mp3 holds all takes of a sound, near ones first and then far ones; `recorded.json` says where each lies. The engine deals them like cards: every take comes before one comes again, never the same twice in a row, each at a slightly different pitch.
- **Near and far.** With distance the near takes give way to the far ones (`Heard.far` in `space.ts`), which have lost their crack and gained the land's answer. From high over the field every gun is partly a distant one.
- **Loops.** Engines, tracks, rotor, jet, ship, water and wind are recorded too. Until a recording has arrived, the loop made in code stands in for it.
- **What is not what it says.** No free recording of a tank gun, a naval gun, a ballistic missile or a one-way drone was good enough. The tank and naval guns are 122 to 155 mm howitzers with the crack of a CAESAR on top; explosions are the same shots slowed down, with thunder and falling stones; the ballistic launch is a HIMARS rocket and two ship-launched missiles slowed down; the drone is a small petrol engine at almost twice its speed; tracks and tank engine are an excavator.
- **What was refused.** Recordings of real attacks and of the sirens of a real war, although some are free.

### Sounds of World Crisis

`game3d/crisisSound.ts` plays them from the same `CrisisFrame` the picture is drawn from: a launch where it leaves, a siren where a warned attack will land (one in the whole theatre: near the ear, or where a ballistic missile falls; 7 s, the last 2 running down, then 30 s of silence unless something heavier comes), a missile's scream 1.9 s before the blow (at most three to a salvo, 0.15 to 0.4 s apart), each interceptor and burst, engines of drones and jets on their way, impacts, mines and ships. A salvo is spread over a queue, so that ten launches are heard as ten. Over the war map the world keeps 14 % of its loudness and sounds from far takes alone, dulled (`Ear.orbit`), so that radio, warnings and the interface stand in front. Guns, bursts and interceptors far off take turns (`DISTANT_REST_MS` in `engine.ts`). About a second before an own strike that is being watched comes down the field steps back (`stepBack`); the howl and the blow are played in front of it (`PlayOpts.front`). `npm run test:war-sound` hears the same minute of a match from the war map, at a target and while strikes are watched, and fails when the map is less than 8 dB quieter than the target. They are fetched only in a match with a theatre (`only: 'crisis'` in `catalog.ts`). All are placed by map tile and height, and nothing here checks fog: call them only for what the local side may know.

| What happens | Call |
|---|---|
| Launch, interceptor, jet, sonic boom, mine, horn, far barrage | `audio.playInWorld(id, x, z, up)` |
| A burst high up | `audio.playInWorld('intercept_burst', x, z, 9)` |
| A missile comes down | `audio.playInWorld('missile_incoming', x, z, 2)`, and 1.9 s later the blow |
| The blow, with rubble and what it does to a rider's ears | `audio.blastInWorld('impact_heavy', x, z, 0.3, 1)`; the size is 0 to 1 |
| A siren over a town, a drone in flight | every frame `audio.holdInWorld(key, 'siren' or 'drone_engine', x, z, up)`; it fades when no longer asked for |
| Radio in the headset | `audio.playSfx('radio_chatter')` |
| A message, a request | `audio.playUi('ui_talk')`, `audio.playUi('ui_request')` |

`MatchAudio` already sounds the siren of the own base for 11 s when a hostile superweapon is launched or a major attack closes in, in every match but a World Crisis.

## Models and settings (announcer, music, remaining effects)

| Kind | Model | Settings | Post-processing (ffmpeg) |
|---|---|---|---|
| sfx (13 left of 23) | `eleven_text_to_sound_v3` | 1 take each, prompt influence 0.3, loop off | leading/trailing silence trimmed (-55 dB), `loudnorm` I=-16 LUFS (loops: -18, untrimmed), `alimiter` 0.71, mono 96 kbps 44.1 kHz |
| voice (20) | `eleven_v4` TTS, voice `VsqG3QVn2x4pZWyY8nfb` (Alex - Clear American Narrator) | 1 take each, default voice settings | silence trimmed, `loudnorm` I=-16 LUFS, mono 96 kbps |
| music (5) | `eleven_music_v2_5` | 1 take each, `instrumental: true`, `lyrics_type: instrumental`, explicit `duration_seconds` | `loudnorm` I=-18 LUFS, stereo 128 kbps |

The announcer is an original, generic command-AI voice: neutral delivery, no imitation of any real person or of any other game's announcer, no catchphrases. Prompts contain no personal data and do not name any existing game or work. Combat sounds stay grounded and realistic.

Client-side treatment still to apply in `audio.ts` (not baked into files): light radio-band EQ on the voice bus, random pitch +-6% on weapons, distance attenuation, ducking for `superweapon_launch`.

## Deviations from the plan

- `battle_a` and `battle_b` were planned at 120 s, but at 120 s each estimated 1818 credits (over the 1500 per-track cap), so they were generated at **75 s** (charged 562.5 credits each). Loop them in-engine or regenerate longer if budget allows.
- The SFX model has a minimum output of ~0.5 s, so the very short sounds (`money_tick`, `unit_ack`) came back as 0.48 s clips and were silence-trimmed to 0.2-0.35 s.
- `dust_storm` and `repair` were generated as plain clips (model loop flag off); they are not trimmed so they can be looped, but the loop seam may need a short crossfade at runtime.

## Credits used

SFX 28 x 8.33 = ~233 (five of them, the first `ui_*` set, since replaced); voice 20 lines = 258.5; music 675 + 562.5 + 562.5 + 90 + 90 = 1980. **Total ~2472 credits.** No generation failed and none was retried.

## Prompts

### Sound effects

| id | file | ms | prompt |
|---|---|---|---|
| `building_collapse` | `/audio/sfx/building_collapse.mp3` | 2235 | Concrete and steel building collapse: groaning metal, crumbling masonry, heavy rubble falling, dust settling. Duration 3.0 seconds. |
| `construction_place` | `/audio/sfx/construction_place.mp3` | 611 | Placing a prefab building on the ground: heavy thud, hydraulic hiss, quick ratchet clank, satisfying and chunky. Duration 0.8 seconds. |
| `construction_complete` | `/audio/sfx/construction_complete.mp3` | 592 | Bright, satisfying completion chime: two rising clean synth tones with a soft mechanical latch click at the end. Friendly, rewarding. Duration 1.0 seconds. |
| `sell` | `/audio/sfx/sell.mp3` | 1000 | Selling a building: quick reverse mechanical clunk followed by a short bright coin-register jingle. Duration 1.0 seconds. |
| `repair` | `/audio/sfx/repair.mp3` | 2000 | Repair tool loop: wrench ratchets and light power-drill whirr with a soft electric hum. Seamless loop. Duration 2.0 seconds. |
| `harvester_unload` | `/audio/sfx/harvester_unload.mp3` | 2000 | Ore harvester unloading at refinery: heavy hydraulic tipper, rocks and gravel pouring into a hopper, machinery hum. Duration 2.0 seconds. |
| `money_tick` | `/audio/sfx/money_tick.mp3` | 196 | Quick light coin counter tick, bright metallic blip like a cash register digit. Duration 0.12 seconds. |
| `radar_online` | `/audio/sfx/radar_online.mp3` | 1235 | Radar powering up: electronic sweep rising, soft beeps, screen boot chirp. Duration 1.5 seconds. |
| `power_down` | `/audio/sfx/power_down.mp3` | 1401 | Electrical power failure: descending generator whine, relay clunk, lights buzzing out. Duration 1.5 seconds. |
| `alarm` | `/audio/sfx/alarm.mp3` | 1538 | Military base alert klaxon: two-tone rising and falling siren, urgent but not piercing, three cycles. Duration 2.0 seconds. |
| `superweapon_launch` | `/audio/sfx/superweapon_launch.mp3` | 4067 | Massive strategic weapon launch: deep rising charge-up hum, thunderous release, rumbling aftershock. Cinematic, original. Duration 5.0 seconds. |
| `dust_storm` | `/audio/sfx/dust_storm.mp3` | 10000 | Desert dust storm ambience: steady gusting wind, sand hissing against metal, low howl. Seamless loop. Duration 10.0 seconds. |
| `unit_ack` | `/audio/sfx/unit_ack.mp3` | 331 | Short military radio squelch blip: crisp two-tone click with light static. Duration 0.25 seconds. |

### Voice lines (spoken text)

| id | file | ms | prompt |
|---|---|---|---|
| `structure_online` | `/audio/voice/structure_online.mp3` | 1490 | Structure online. |
| `unit_ready` | `/audio/voice/unit_ready.mp3` | 1611 | Unit ready for orders. |
| `building` | `/audio/voice/building.mp3` | 1580 | Construction underway. |
| `insufficient_funds` | `/audio/voice/insufficient_funds.mp3` | 1428 | Not enough credits. |
| `low_power` | `/audio/voice/low_power.mp3` | 2175 | Power output below demand. |
| `base_under_attack` | `/audio/voice/base_under_attack.mp3` | 1658 | Our base is taking fire. |
| `harvester_under_attack` | `/audio/voice/harvester_under_attack.mp3` | 1574 | Harvester taking fire. |
| `unit_lost` | `/audio/voice/unit_lost.mp3` | 1240 | Unit lost. |
| `structure_lost` | `/audio/voice/structure_lost.mp3` | 1482 | Structure destroyed. |
| `superweapon_ready` | `/audio/voice/superweapon_ready.mp3` | 2730 | Strategic weapon charged and standing by. |
| `enemy_superweapon_detected` | `/audio/voice/enemy_superweapon_detected.mp3` | 3316 | Warning. Hostile strategic weapon detected. |
| `alliance_formed` | `/audio/voice/alliance_formed.mp3` | 1300 | Alliance confirmed. |
| `alliance_proposal` | `/audio/voice/alliance_proposal.mp3` | 1795 | Incoming alliance request. |
| `ally_leaving` | `/audio/voice/ally_leaving.mp3` | 2953 | An ally is withdrawing from the alliance. |
| `structure_captured` | `/audio/voice/structure_captured.mp3` | 1362 | Structure secured. |
| `reinforcements` | `/audio/voice/reinforcements.mp3` | 1675 | Reinforcements inbound. |
| `victory` | `/audio/voice/victory.mp3` | 3193 | Mission accomplished. The field is ours. |
| `defeat` | `/audio/voice/defeat.mp3` | 2956 | Command link lost. Mission failed. |
| `role_assigned` | `/audio/voice/role_assigned.mp3` | 1678 | Command role assigned. |
| `select_target` | `/audio/voice/select_target.mp3` | 1786 | Awaiting target coordinates. |

### Music

| id | file | ms | prompt |
|---|---|---|---|
| `menu_lobby_loop` | `/audio/music/menu_lobby_loop.mp3` | 90000 | Instrumental, original modern military-themed menu music: upbeat and inviting, steady mid-tempo 100 BPM, punchy electronic drums, warm synth pads, light orchestral strings and brass stabs, hopeful and adventurous, accessible casual-game energy rather than grim. Clean loop point. No vocals. Duration 90 seconds. (generated at duration_seconds=90) |
| `battle_a` | `/audio/music/battle_a.mp3` | 75000 | Instrumental, original modern military action music: driving 128 BPM, tight percussion and taiko hits, pulsing synth bass, staccato strings, bold brass motifs, energetic and focused, builds tension without being overwhelming. Seamless loop. No vocals. Duration 120 seconds. (generated at duration_seconds=75) |
| `battle_b` | `/audio/music/battle_b.mp3` | 75000 | Instrumental, original modern military combat music: intense 140 BPM, heavier electronic drums, distorted bass synth, urgent string ostinato, rising brass, high energy for large battles. Seamless loop. No vocals. Duration 120 seconds. (generated at duration_seconds=75) |
| `victory_sting` | `/audio/music/victory_sting.mp3` | 12000 | Instrumental, original triumphant victory fanfare: bright brass, big drums, rising strings resolving to a major chord, celebratory and uplifting. No vocals. Duration 12 seconds. (generated at duration_seconds=12) |
| `defeat_sting` | `/audio/music/defeat_sting.mp3` | 12000 | Instrumental, original somber defeat sting: slow low strings and muted brass, descending minor phrase, soft timpani roll, reflective not depressing. No vocals. Duration 12 seconds. (generated at duration_seconds=12) |

## Interface sounds

The eleven `ui_*` sounds are synthesised by `scripts/buildUiSounds.ts`, not generated by a model: filtered noise transients (contacts, latches) plus damped resonances at fixed frequencies (housings, plates). No pitch glides. The noise is seeded, so a run on the same ffmpeg build writes the same bytes. Format as above: mono, 44.1 kHz, 96 kbps mp3.

```sh
npx tsx scripts/buildUiSounds.ts               # writes public/audio/sfx/ui_*.mp3 and measures them
npx tsx scripts/buildUiSounds.ts --out <dir>   # another folder, to compare first
```

The script decodes each file again and fails on a peak at or above -1 dBFS, a DC offset, or a start or end that is not silent. Seven of the eleven are shorter than the 400 ms block LUFS needs, so all are balanced on the RMS of their loudest 50 ms instead.

| id | ms | character |
|---|---|---|
| `ui_click` | 106 | A keycap bottoming out, then its quieter release. |
| `ui_hover` | 42 | One light contact tick, very short and quiet. |
| `ui_confirm` | 240 | A switch thrown home: contact, then a firmer, brighter latch. |
| `ui_error` | 245 | A relay that chatters five times and never closes: dull and low. |
| `ui_notify` | 220 | An indicator flag dropping: contact and a small steel plate. |
| `ui_deploy` | 790 | A main breaker: the latch lifts, the bar slams home, the cabinet settles. |
| `ui_power_ready` | 530 | A contactor pulls in, a transformer hums under load, a lamp relay ticks twice. |
| `ui_unready` | 341 | A latch lets go, a gap, then a dull drop onto the stop. |
| `ui_talk` | 130 | A radio key pressed and let go: a message. |
| `ui_request` | 530 | Two knocks on a table and a small bell plate: somebody wants an answer. |
| `ui_alliance_broken` | 730 | A cable parts: a hard crack, then loose fittings fall at uneven intervals. |

Every alert of a battle has its sound in one table, `ALERT_TEXT` in `game/matchAudio.ts`: `cue` is required, and `null` says that it is only read (an idle harvester, ore running low, news of the map). `alert()` plays it once. News that must reach a copy without the generated files gets an interface sound: a building captured from you and the fall of an ally are `ui_alliance_broken`, the fall of an enemy `ui_notify`.

`playUi` skips `ui_notify` for 300 ms after `ui_deploy`, `ui_power_ready`, `ui_unready` or `ui_alliance_broken`: the toast about the same event would play it on top.

## Sound in the 3D world

`game3d/soundstage.ts` runs after every 3D frame. It moves the listener (`AudioEngine.setEar`) to the camera and plays only what `Frame` lets the local nation see. The 2D view has no listener and keeps the old screen-position panning.

- **Placement** (`src/app/audio/space.ts`): level by distance (each sound's `REACH` in `engine.ts` is where it is half as loud), a low-pass that closes with distance and, for a rider, behind the head, stereo side, and the delay of sound at 42 tiles a second, at most 2.4 s. From above, the near field reaches as far as the ground in mid-screen, so a general hears the fight he looks at.
- **Crack before thump**: a bullet that passes the listener cracks at 2.3 times the speed of sound, so it is there before the report of its gun.
- **Which gun** (`game/gunSounds.ts`): the warhead decides, as in the picture, then who carries it. Light guns of vehicles and ships are machine guns, every rocket is a rocket, and only shells sound like tank, naval or field guns. No unit has the `weapon_heli_gun` at present: helicopters fire missiles. Units with weapons of their own nation (`nativeArms`) take their report from `src/app/arsenal` instead: a recorded take at another pitch, cut dry, round by round in the rhythm of the shot, or a sound made in code.
- **Special weapons and calls for support of a nation with weapons of its own** (`src/app/arsenal/calls.ts`): what brings them, then each blow when it is seen. Iran's wave of drones holds `drone_engine` over the place until the damage ends. Four banks of World Crisis are fetched for such a match as well.
- **A dust storm** (Iran's superweapon): the recorded wind at 0.8 of its speed, held at the place of the storm for its 12 s, about -19 LUFS from above. It uses `wind_open`, which every copy of the repository has; `dust_storm.mp3` is not played. The 2D view, which has no listener, keeps a single blast.
- **Echo** (`echoField.ts`): every 0.6 s the soundstage looks for slopes in twelve directions; the three strongest answer each loud report after the way there and back, from their side. Buildings close by add the clatter of a street.
- **A near hit** (`blastInWorld`): rubble comes down, and for a rider the world goes dull and faint for about a second, with a faint ringing.
- **Before and after**: battles out of earshot roll as `barrage_far`; after a fierce fight the music stays low for 14 s. In first person the own radio calls every 22 to 48 s, every 7 to 18 s in a fight.
- **Made in code** (`recipes.ts`): tyres, petrol engine, servos, lift fans, hydraulics, steps, ricochet, bullet crack, shell whistle, hull hits, reloads, cases, a gas turbine, a two-bladed rotor, a racing boat, a silenced rifle, a missile's soft launch, its motor and its wire, a grenade launcher, Starstreak's darts, a tank's loader, and the marks a driver hears for a hit, a kill and a failing hull. The loops that recordings replaced are kept as stand-ins. Buffers are made when first heard, so a muted game makes none. `running.ts` says which unit uses which, how pitch and level follow speed, and how enclosed its seat is.
- **First person**: `setSurroundings` shuts the world out by the seat's `enclosed`; the own engine is heard past that filter, through the hull.
- **Music** (`setBattleHeat`): fighting in sight opens a low-pass and raises the level; when it is fierce the tense track fades in at once. The music of the end fades within a second when the player leaves or another scene begins.
- **Pause**: 0.4 s after the last tick everything that lasts falls silent: engines and wind in `soundstage.ts`, the repair workshop in `MatchAudio`.

## The mix, measured

`npm run test:sound` renders 112 s of a real AI battle (from above, first person, third person, a barrage of 22 reports a second, a missile strike between two ridges with a siren and a drone, two near hits beside a rider) through `AudioEngine`, `MatchAudio` and `Soundstage` on an `OfflineAudioContext`, with announcer lines and alerts on a script. It takes about 30 s, needs Chrome and no server, and fails when a limit in `scripts/sound/check.ts` is broken. `--out=<file.wav>` keeps the mix, `--loud` sets every volume to 100 %, `--arms` measures every nation's own weapons one by one instead: two nations of a slot must lie 4 dB apart over octaves and time. `--battle=` picks another battle: `map=deu&seed=3&t=500&nations=4` and `map=jpn&seed=11&t=420&nations=4` have twice as many guns.

It also compares the recorded sounds after decoding: the far takes must have their middle frequency at 0.6 of the near ones or lower, and no two near takes of a bank may lie closer together than 1.5 dB over octaves and time.

**These are numbers, not ears.** They find clipping, buried speech and sources out of proportion. Nobody has yet listened to the result: whether the ducking pumps, the voice sounds natural or the music pleases needs a person with headphones and one with laptop speakers.

| At default volumes | generated sounds | recordings (loop 124) | limit |
|---|---|---|---|
| Whole mix | -17.0 LUFS | -16.8 LUFS | -22 to -8 |
| Loudest three seconds | not measured | -14.8 LUFS | -10 |
| True peak | -1.9 dBTP | -1.9 dBTP | -1 |
| True peak, all volumes 100 % | -0.4 dBTP | -0.6 dBTP, none clipped | 0 |
| Worst spoken line (speech intelligibility index, 0..1) | 0.41 | 0.45 | 0.4 |
| The battlefield while nobody speaks: from above, first person, third person, barrage | -25.7, -25.8, -31.0, -17.8 LUFS | -25.0, -22.6, -27.4, -13.0 LUFS | |
| Siren over the guns, seconds in which it is heard | no siren | all | 80 % |
| Takes of a rifle, a tank gun, a large explosion (near + far) | 1, 1, 1 | 6 + 4, 5 + 4, 4 + 3 | 2 near |

What a match fetches with sound on went from 2.1 to 4.7 MB (guns and blasts first, music last), and World Crisis adds 1.6 MB; the menu fetches 30 kB as before, and nothing while sound is off, which is the default. Decoded, the recordings of a match take some 60 MB of memory, those of World Crisis another 30.

The loudness of the world and the music includes the ducking under a script that talks far more than a match does. What keeps the balance, all in `engine.ts`:

- While a line plays, alerts drop by 6 dB, the battlefield by 15 dB (and by another 10 dB around 2.4 kHz, where consonants are) and the music by 11 dB, starting 90 ms before the first word. A line nobody can hear (Voice muted or at 0) is not spoken at all and moves nothing. Sounds of the battlefield go through the `world` output, alerts through `sfx`: a new sound belongs on the one that fits.
- While an alert or a cue that tells something is heard, the battlefield steps back by 9 dB for as long as it lasts.
- **Ears** (`guard.ts`): when the whole game stays louder than -15.5 LUFS for a second or so, everything is turned down slowly, by 10 dB at most, whatever the volume settings are. Single blasts pass.
- A major attack in sight of the base has no line of its own: the announcer says the first word of `enemy_superweapon_detected`, "Warning." (cut at 0.74 s, in the pause), and the notice says who and from where.
- The voice is lifted by 4 dB around 3 kHz, and five lines recorded quieter than the rest are brought level.
- `ui_error`, `ui_notify`, `ui_power_ready` and `ui_confirm` are raised by 3 to 9 dB and `construction_complete` by 4 dB; in a barrage they were under the guns.
- Battle music is raised by 6 dB; the menu loop is unchanged.
- After the limiter a soft ceiling rounds off the first milliseconds of a blast that the limiter lets through.

Known to drown at times, by design: `money_tick` and `casing`.

## Regenerating an asset

1. Use the ElevenLabs Creative flow above (or any flow). Call `creative_get_model_guide` for the model first.
2. SFX: `creative_generate_in_flow` with `node_type: sfx`, `model_id: eleven_text_to_sound_v3`, `generations_count: 1`, prompt from the table. Voice: `creative_generate_speech` with `model_id: eleven_v4`, `voice_id: VsqG3QVn2x4pZWyY8nfb`, `generations_count: 1`. Music: create the node with `estimate_only`, set `duration_seconds` / `instrumental` via `creative_update_node`, estimate again with `creative_run_flow_nodes(estimate_only)`, then run.
3. Poll `creative_get_flow_run_status`, download the `media[].url` with curl, check with `file` (must be MPEG ADTS layer III).
4. Post-process with the same ffmpeg chain, e.g. sfx:
   ```sh
   ffmpeg -i raw.mp3 -af "silenceremove=start_periods=1:start_threshold=-55dB:start_silence=0.01,areverse,silenceremove=start_periods=1:start_threshold=-55dB:start_silence=0.03,areverse,loudnorm=I=-16:TP=-1.0:LRA=11,alimiter=limit=0.71:level=false" -ar 44100 -ac 1 -b:a 96k -map_metadata -1 public/audio/sfx/<id>.mp3
   ```
   Voice: same trim + `loudnorm=I=-16:TP=-1.0:LRA=7`, mono 96k. Music: `loudnorm=I=-18:TP=-1.5:LRA=11`, stereo 128k.
5. Update `durationMs` in `public/audio/manifest.json` (ffprobe the new file). Keep the whole `public/audio` folder under ~12 MB (currently ~6 MB).
6. Never generate the same asset twice to retry a running job: each call is charged. Retry only after a reported failure, with an adjusted prompt.

## When a sound does not arrive

A lost connection or an answer of 500 and above, 408, 425 or 429 is not final: `AudioEngine` asks again when the browser is online, or after 4 s, then twice as long each time, at most 60 s. Music asks for itself. A 404 and a file that cannot be decoded are final for that page; the few cues with a sound in `synth.ts` use it in both cases.

## Defaults and background play

- Sound starts **muted** (master bus). A saved choice in `fc:audio:v1` wins; M toggles master on every screen (the match handles its own M with a HUD notice), and the speaker button reads "Sound off" while muted.
- Bus defaults (`DEFAULT_SETTINGS` in `src/app/audio/settings.ts`): Master 80% (muted), Music 50%, Effects 80%, Voice 90%, Interface 60%. A legacy in-match mute choice (`rts:sfx-muted` = `0`) is honoured once as "sound on". Settings follow other tabs through the `storage` event.
- The engine suspends the AudioContext when the tab is hidden **or** the window loses focus (another app or window in front). "Play in background" in the mixer (`fc:audio:background`, default off) keeps a visible but unfocused window audible; a hidden tab is always suspended.
