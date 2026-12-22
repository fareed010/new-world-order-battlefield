/**
 * Golden baseline (backlog M1.0): fixed-seed per-part state hash sequences.
 *
 * Runs 3 seeds x 2 configs for ticks 0..GOLDEN_LAST_TICK, every player driven by an AIController
 * (stamped, seq'd and sorted exactly like SkirmishHost / the relay), and records
 * Simulation.stateHashParts() after every GOLDEN_STEP-th tick. `checkGolden()` asserts the recorded
 * sequences in golden.json are reproduced exactly; later "golden unchanged" steps rely on this.
 *
 * History: recorded in M1.0 with 5 parts; regenerated ONCE in M1.3 when the 'diplomacy' part was
 * appended, and ONCE in M1.5 when the 'derived' part was appended. GOLDEN_V1_FINGERPRINT pins the
 * M1.0 recording and GOLDEN_V2_FINGERPRINT the M1.3 one, so the check proves each regeneration left
 * every pre-existing part (core, players, zones, entities, ore; then diplomacy) byte-identical.
 * Polish loop 5 (SIM_VERSION 10) re-recorded every part on purpose, for two real-behaviour fixes:
 * units trapped inside a new 3x3 footprint are now placed outside it (an AI rifleman was trapped
 * in a war factory around tick 1000 of random-3p), and the difficulty curve's AI first-attack
 * timing (firstAttackTick / waveIntervalTicks).
 * Polish loop 7 (SIM_VERSION 12) re-recorded every part on purpose: damage now depends on the
 * target's armour class (weapon warheads, config WARHEAD_VS: there were no unit counters), units
 * no longer auto-acquire hostiles they can neither hit nor walk to, and the AI skips unreachable
 * wave targets and retargets stuck attackers.
 * Polish loop 10 (SIM_VERSION 13) re-recorded every part on purpose: new units (starting units,
 * free harvesters, every produced unit) now leave their producer onto a free tile on its screen-down
 * side (Simulation.findExitTile) instead of the first free ring tile in scan order, which was the
 * tile behind / on top of the building on screen (playtest: "new units park on or behind the
 * building that made them"). Every spawn position moves, so all parts change. The fingerprints
 * below pin that recording.
 * Polish loop 13 (SIM_VERSION 15) re-recorded every part on purpose, for an AI bug fix: an enemy
 * unit inside the AI's base that no AI unit can engage (an aircraft over a ground-only army, an
 * unarmed transport) no longer counts as an intruder, and the AI still retargets stuck or idle
 * attackers while it defends. Before, such a unit froze the AI's waves and retargeting for good
 * (random-3p/123456789 first diverges at tick 3600, deu-4p/987654321 at tick 4200 from the
 * intruder filter alone). The other loop-13 AI fixes (no-yard production, powers off own units)
 * and the active-seat guardrail leave every golden run unchanged on their own.
 *
 * Playtest 3 (SIM_VERSION 16) did NOT re-record: damage-over-time (superweapon) zones now reveal
 * their area to the firer, the superweapon charge is 5 minutes instead of 6, and Easy AI waves cap at
 * 8. No golden run fires a superweapon or reaches an Easy wave within GOLDEN_LAST_TICK, so every part
 * stays byte-identical (checked, not re-recorded).
 *
 * Playtest 3 fix batch 2 (SIM_VERSION 17) did NOT re-record: a relay SEAT_LEFT with surrender: true
 * (deliberate LEAVE_ROOM) by a nation's last active seat defeats it that tick instead of after
 * ABANDON_GRACE; and defeat counts only key entities (own structures, armed units, MCVs), so a lone
 * harvester or engineer no longer keeps a nation alive. Golden runs have no SEAT_LEFT and nobody is
 * defeated within GOLDEN_LAST_TICK, so every part stays byte-identical (checked, not re-recorded).
 *
 * Polish loop 15 (SIM_VERSION 18) re-recorded every part on purpose, for two AI bug fixes: "AI saves
 * for expensive structures" (the reserve for the next build-order structure is its full price, no
 * longer capped at 1500, so a hard AI can afford its 5000-credit superweapon site; this alone moves
 * random-3p/123456789 from tick 2100, as the AI now waits for dearer structures before buying units)
 * and "AI spawn-power targeting" (a spawn power aims at the nearest visible open tile, not rock /
 * water / its own buildings where the sim refused it).
 *
 * Polish loop 16 (SIM_VERSION 19) re-recorded every part on purpose: "idle units retaliate". An idle
 * unit hit by a hostile unit now attacks it back (with idle own units within 3 tiles), with the
 * auto-target leash lifted for RETALIATE_TICKS, so artillery no longer shells defenders that stand
 * still (random-3p/123456789 first diverges at tick 3600). The other loop-16 sim change (the AI
 * ignores a defeated nation's inert structures) leaves every golden run unchanged on its own
 * (checked): no golden nation is defeated within GOLDEN_LAST_TICK.
 *
 * Backlog F1 base defences (SIM_VERSION 20) re-recorded every part on purpose: the AI build orders
 * now include a Gun Turret (every difficulty, last on Easy) and a Missile Emplacement (Normal /
 * Hard), placed toward the nearest hostile spawn, and those defences fire on hostile units in range
 * (random-3p/123456789 first diverges at tick 1300, when the Hard AI queues its turret). The engine
 * change alone (defences, armour class, retaliation against defences, no tower creep) left every
 * golden run byte-identical (checked before the AI build orders changed): no structure had a weapon.
 *
 * Polish loop 17 (SIM_VERSION 21) re-recorded every part on purpose, for real bug fixes: a defence
 * now measures range from its footprint point nearest the target (an equal-range Rocket Trooper or
 * Destroyer outranged Gun Turrets / Missile Emplacements and won for free); idle / attack-move
 * auto-acquire skips a defeated nation's husks; an unarmed unit under fire alerts idle neighbours;
 * and an AI wave sends at most waveSize units (Normal's "first wave of 7" sent the whole 34-38
 * unit home army; Hard keeps waveTakesAll). Every run first diverges at tick 3200 (random-3p) or
 * 3700-4500 (deu-4p), from the sim fixes alone (checked with the old wave rule too).
 *
 * Polish loop 18 (SIM_VERSION 23) re-recorded every part on purpose, for real bug fixes: idle /
 * attack-move auto-acquire respects fog (a target beyond the unit's own sight needs its owner to see
 * the tile, so AI artillery no longer shells what it cannot see; random-3p/123456789 first diverges
 * at tick 4800 from this alone), and the AI keeps a harvester's price in reserve while short of
 * harvesters (and sells a spare structure when its economy has collapsed; it moves random-3p from
 * tick 5000 on its own). An armed unit that cannot hit its attacker now alerts idle neighbours too;
 * the new STOP command is never issued by a golden run.
 *
 * Playtest 4 fix batch 1 (SIM_VERSION 24) re-recorded every part on purpose, for real playtest bugs:
 * a unit hit from beyond its target's sight (artillery shelling a base out of the fog) is revealed
 * to the target's side for MUZZLE_REVEAL_TICKS (random-3p/123456789 first diverges at tick 3200, in
 * the zones part, from this alone); AI waves take turns between hostile nations (an AI's waves all
 * went to the nearest nation, so a player whose ally sat closer never saw one); Easy probes at 4:30
 * with 3 units, then +1 per wave up to 6 every 2.5 minutes; no repairs inside a hostile damage field
 * and every DoT superweapon deals about twice the damage; STOP holds position until the next order
 * (no golden run issues STOP or fires a superweapon).
 *
 * Playtest 4 fix batch 2 (SIM_VERSION 25) did NOT re-record: Easy keeps at most 8 combat units in all
 * (DifficultyProfile.maxArmy), and an AI allied with a human-led nation spends its surplus credits
 * despite the Easy caps. The only golden Easy AI (deu-4p p-foxtrot) never reaches 8 units within
 * GOLDEN_LAST_TICK, and golden runs pass no human nations to AIController, so every part stays
 * byte-identical (checked, not re-recorded).
 *
 * Playtest 4 fix batch 3 (SIM_VERSION 26) did NOT re-record: abandoned nations are defeated at once
 * when every nation still manned is in one alliance (a 1v1 no longer waits out ABANDON_GRACE), and
 * the MCV is light-armoured (armour 15, was heavy 30). Golden runs have no SEAT_LEFT and no MCV is
 * shot within GOLDEN_LAST_TICK, so every part stays byte-identical (checked, not re-recorded).
 *
 * Polish loop 20 (SIM_VERSION 27) re-recorded every part on purpose, for an AI deadlock fix: an
 * unpaid queued harvester no longer counts as "not collapsed" (an AI sat at 995 credits with no
 * harvester forever), queued harvesters count toward the harvester target and two idle factories
 * no longer queue harvesters from the same credits, and a collapsed AI skips REPAIR. Both the
 * collapse test and the production change move runs on their own (checked): random-3p/123456789
 * first diverges at tick 5000, random-3p/20261214 and deu-4p/987654321 at 5100; the other three
 * runs are unchanged.
 *
 * Polish loop 21 (SIM_VERSION 28) re-recorded every part on purpose, for one real bug fix: a
 * structure hit by a hostile unit or defence now alerts its owner's idle units within
 * RETALIATE_GROUP_TILES of its footprint (artillery shelling a base from beyond their sight went
 * unanswered). That alone moves every run: random-3p/123456789 first diverges at tick 3400,
 * random-3p/987654321 and random-3p/20261214 at 3300, deu-4p/123456789 at 3500, deu-4p/20261214 at
 * 3600 and deu-4p/987654321 at 4100. The other SIM_VERSION 28 changes (STOP only pauses harvesters;
 * an AI that lost its war factory or every refinery rebuilds instead of freezing) left every run
 * byte-identical (checked with the structure alert disabled): no golden run issues STOP or reaches
 * that collapse. The new Medium AI difficulty is not used by any golden run.
 *
 * Polish loop 23 (SIM_VERSION 30) re-recorded every part on purpose, for one AI bug fix: AI reserve
 * held across multiple producers in one think (each idle factory sized its combat pick against the
 * full surplus, so several factories together spent the credits saved for the next structure).
 * random-3p/123456789 first diverges at tick 2400, random-3p/20261214 at 2600, random-3p/987654321
 * at 3200, deu-4p/20261214 at 3800, deu-4p/123456789 at 5100 and deu-4p/987654321 at 5300.
 *
 * Playtest 5 fix batch 1 (SIM_VERSION 31) did NOT re-record: a nation with no own structure and no
 * MCV left surrenders REMNANT_SURRENDER_TICKS later (PlayerState.baseLostAtTick, hashed in 'players'
 * only once set). No golden nation loses its whole base within GOLDEN_LAST_TICK, so every part stays
 * byte-identical (checked, not re-recorded).
 *
 * Playtest 5 fix batch 2 (SIM_VERSION 32) did NOT re-record: an AI President in 'open' diplomacy
 * sends no new PROPOSE_ALLIANCE while one of its offers is still live. Golden runs use the default
 * diplomacy and never propose, so every part stays byte-identical (checked, not re-recorded).
 *
 * Playtest 5 fix batch 3 (SIM_VERSION 33) did NOT re-record: an MCV no longer keeps a nation with no
 * own structure alive forever; its surrender timer starts with the last structure and runs
 * MCV_SURRENDER_TICKS while an MCV is left. No golden nation loses every structure within
 * GOLDEN_LAST_TICK, so every part stays byte-identical (checked, not re-recorded).
 *
 * Polish loop 25 (SIM_VERSION 34) re-recorded every part on purpose, for one real bug fix: a
 * returning harvester with two or more refineries picks the one nearest on foot (BFS steps to its
 * ring), not the nearest by straight-line centre distance, which sent harvesters across a river to a
 * refinery much further away by walking. Every golden AI builds a second refinery, so all six runs
 * move (random-3p from tick 2100-2400, deu-4p from 3200). The other SIM_VERSION 34 change (group
 * MOVE formation slots stay connected to the target, not across a river or lake) leaves every golden
 * run unchanged on its own (checked).
 *
 * Polish loop 27 (SIM_VERSION 36) re-recorded every part on purpose, for AI bug fixes: REPAIR spends
 * only above the build-order reserve and the reserve halves after 2 minutes saving for one structure
 * (a Hard AI under fire repaired with every credit and queued no army for 10+ minutes), hostile units
 * that just hit an AI structure count as base intruders beyond AI_BASE_RADIUS_TILES (artillery
 * shelled a base from 18 tiles unanswered), and a wave wiped to the last unit shrinks the next.
 * random-3p/20261214 first diverges at tick 3400, random-3p/123456789 at 3800, deu-4p/20261214 at
 * 3800, deu-4p/987654321 at 3900, random-3p/987654321 at 4100 and deu-4p/123456789 at 5100.
 *
 * Polish loop 28 (SIM_VERSION 37) re-recorded every part on purpose, for two AI bug fixes: below the
 * build-order reserve the AI now also calls off running repairs and repairs at most 2 structures at
 * once (a shelled Hard AI's repairs drained every credit, so it bought no army while its harvesters
 * brought in 20,000+ credits), and attack waves (and wave retargets) are attack-moves to the target
 * instead of an explicit ATTACK (a wave never fired back at the defenders and died shooting one
 * building). Every run first diverges at tick 3100 (the first Hard wave) from the wave change; the
 * repair change alone moves five runs from tick 3700-3900 (deu-4p/123456789 unchanged).
 *
 * Playtest 6 fix batch 1 (SIM_VERSION 38) re-recorded every part on purpose, for an AI bug fix: a
 * partner AI's 41 units sat idle on one tile beside its War Factory (its staging point fell inside
 * the factory's footprint, and nothing spread units out). The staging / rally point now moves to the
 * nearest open tile, and idle home units stacked on one tile spread to free tiles within 4 tiles (at
 * most 12 moves per think). The spread moves every run: random-3p/123456789, random-3p/20261214 and
 * all three deu-4p runs first diverge at tick 1200, random-3p/987654321 at 1300. The staging change
 * alone moves the deu-4p runs from tick 1500 and leaves the random-3p runs unchanged (checked).
 *
 * Polish loop 30 (SIM_VERSION 39) re-recorded every part on purpose, reason: auto targets answer
 * armed attackers. A unit on an auto target that cannot hit back (a structure with no weapon, an
 * unarmed unit) now drops it for the armed unit shooting it (attack-move waves died shooting a power
 * plant while the turrets and tanks killed them), defences prefer armed units in range over unarmed
 * ones, and AI base defenders attack-move to intruders (with the auto-target leash) and are recalled
 * when they chase a non-intruder out of the base. random-3p/20261214 first diverges at tick 3200,
 * random-3p/987654321 at 3300, random-3p/123456789 at 3500 and the three deu-4p runs at 3900. The
 * walled-refinery A* skip in the same loop leaves every run unchanged (checked on its own).
 *
 * Polish loop 32 (SIM_VERSION 40) re-recorded every part on purpose, for an AI bug fix: below its
 * build-order reserve the AI now starts a repair crew on a badly hit (under 40% hp) construction
 * yard or refinery that has none (before it only kept crews already running, so a Hard AI saving for
 * its superweapon site watched its yard die). random-3p/123456789 first diverges at tick 4700,
 * random-3p/987654321 at 5300 and deu-4p/987654321 at 6000; the other runs are unchanged. The other
 * SIM 40 changes (no veto while serving a leave notice, an auto target dropped once its nation is
 * defeated, Medium's growing army cap and surplus spending) leave every run unchanged (checked:
 * golden uses no leave notice, no defeat and no Medium AI).
 *
 * Polish loop 34 (SIM_VERSION 42) re-recorded every part on purpose, for one AI fix: Easy no longer
 * builds combat units with a weapon range above 6 tiles (DifficultyProfile.maxUnitRangeTiles), so it
 * stops fielding artillery that outranges the Gun Turret Field Orders teach a newcomer. The only
 * golden Easy AI (deu-4p p-foxtrot) moves deu-4p/987654321 from tick 4600, deu-4p/123456789 from
 * 5000 and deu-4p/20261214 from 5200; random-3p is unchanged. The other SIM 42 changes (a collapsed
 * AI also sells its superweapon site / a spare refinery; a yardless AI sells for an MCV) leave every
 * run byte-identical (checked with the Easy limit off): no golden run reaches either state.
 *
 * Playtest 7 fix batch 1 (SIM_VERSION 43) did NOT re-record: placement now refuses a structure that
 * would close the last gap around a pocket of ground, an AI's first 'open' alliance offer goes to the
 * weakest eligible nation (ties seed-rotated), and a partner AI allied with a human sends its spare
 * army to that human's fights. Every golden run stays byte-identical (checked): no golden AI places a
 * pocket-sealing structure within 6000 ticks, the golden configs use no 'open' diplomacy (so no AI
 * offers) and no human nations (so no partner AI).
 *
 * Playtest 7 fix batch 4 (SIM_VERSION 44) did NOT re-record: a capped (Easy / Medium) AI allied with
 * a human and hostile to another human-led nation keeps its army caps (no ally surplus spending).
 * Every golden run stays byte-identical: the golden configs have no human nations, so the rule
 * never applies.
 *
 * Polish loop 36 (SIM_VERSION 45) re-recorded every part on purpose, for a real bug fix: a unit on an
 * attack-move leg now answers fire like an idle unit (retaliate), then resumes its leg. AI waves and
 * defenders are attack-moves, so they used to walk past artillery and Missile Emplacements that
 * outranged their acquire scan without firing back. random-3p/123456789 first diverges at tick 3200,
 * random-3p/20261214, random-3p/987654321 and deu-4p/20261214 at 3300, and deu-4p/123456789 and
 * deu-4p/987654321 at 3400.
 *
 * Playtest 8 fix batch 1 (SIM_VERSION 49) did NOT re-record: a partner AI's surplus lifts its army
 * cap only to partnerMaxArmy, and a Recruit partner sends no attack waves of its own (it defends and
 * joins its human ally's fights). Every golden run stays byte-identical: the golden configs have no
 * human nations, so no AI is a partner.
 *
 * Playtest 8 fix batch 3 (SIM_VERSION 50) re-recorded every part on purpose, for a real playtest bug:
 * a shelled structure now alerts its owner's idle units within BASE_ALERT_TILES (8) of its footprint,
 * not RETALIATE_GROUP_TILES (3), so an army parked elsewhere in the base answers a lone probe razing
 * a Radar Dome. random-3p/987654321 and random-3p/20261214 first diverge at tick 3300,
 * random-3p/123456789 at 3500, and every deu-4p run at 3900. The same version counts units removed
 * with a defeat in unitsLost, which alone leaves every golden run byte-identical (checked: no nation
 * is defeated within GOLDEN_LAST_TICK).
 *
 * Polish loop 41 (SIM_VERSION 51) re-recorded every part on purpose, for a performance fix (not a
 * behaviour bug): a 200-unit order ran 200 full A* searches in one tick and a chasing group re-pathed
 * together every CHASE_REPATH_TICKS, freezing every lockstep peer for 100-480 ms. MOVE legs now defer
 * their search (needsPath) and every deferrable search shares PATH_SEARCHES_PER_TICK per tick in id
 * order; chase refreshes run on the unit's own (tick + id) slot, only once the target moved 2+ tiles,
 * capped at PATH_MAX_EXPANSIONS. Path timing changes, so every run first diverges at tick 3100 (the
 * first AI waves).
 *
 * Polish loop 42 (SIM_VERSION 52) re-recorded every part on purpose, for a behaviour bug (a SIM 51
 * regression): an attack-moving unit that switched to 'attack' (its acquire scan, or firing back)
 * kept walking its old leg path, away from the target, until its chase-refresh slot. It now drops
 * the leg path and searches towards the target at once. Every run first diverges at tick 3200.
 *
 * Polish loop 43 (SIM_VERSION 53) re-recorded every part on purpose, for a behaviour bug: a unit
 * that dropped an auto target (out of range, or harmless) for the attacker firing on it kept its old
 * chase path until its chase-refresh slot, driving away from the attacker for up to 9 ticks. It now
 * drops that path in retaliate() and searches towards the attacker at once. random-3p/123456789
 * first diverges at tick 3300.
 *
 * Polish loop 44 (SIM_VERSION 54) re-recorded every part on purpose, for two AI behaviour bugs: a
 * wiped wave shrank the next one even with a full home army (a Normal AI ping-ponged 7 -> 9 -> 7
 * all match while 70+ units idled at home; now it shrinks only when the home army cannot field the
 * wave, and after the first wave a large home army goes out up to maxWave), and the retarget step
 * re-ordered a wave launched in the same think to each unit's nearest enemy, so it lost its rotated
 * nation and building target. random-3p/123456789 and every deu-4p run first diverge at tick 3700,
 * random-3p/987654321 at 3800 and random-3p/20261214 at 5600.
 *
 * Playtest 9 fix batch 1 (SIM_VERSION 55) re-recorded every part on purpose, for a real playtest
 * bug: a Recruit (Easy) probe led by a tank razed a newcomer who followed Field Orders (a Gun Turret and
 * Riflemen barely scratch heavy armour). Easy now queues no heavy-armour unit before 9 minutes
 * (DifficultyProfile.heavyArmorFromTick). Only deu-4p has an Easy AI (p-foxtrot); its runs diverge
 * where that AI would have bought a tank.
 *
 * Playtest 9 fix batch 2 (SIM_VERSION 56) did NOT re-record: an AI with a live alliance offer of its
 * own now holds a bloc mate's direct proposal until that offer is answered or expires. No golden run
 * has a proposal crossing a live AI offer that way, so every part stays byte-identical (checked, not
 * re-recorded); aiAlliance.ts checkOfferNotJumped covers the behaviour.
 *
 * Polish loop 46 (SIM_VERSION 57) re-recorded every part on purpose, for behaviour bugs: produced
 * units travel to the rally as attack-move (they crossed contested ground without firing back; every
 * AI producer has a rally), the retaliation window is refreshed while the attacker keeps firing (a
 * chaser went idle halfway to outranging artillery), BASE_ALERT_TILES 8 -> 12 (units at the factory
 * exits ignored a shelled Superweapon Site), and superweapons ignore armour with retuned damage (a
 * centred hit now destroys a Construction Yard). random-3p runs first diverge at tick 900, deu-4p
 * runs at tick 1000 (the first rally-bound AI units). baseDefence.ts covers each behaviour.
 *
 * Polish loop 48 (SIM_VERSION 59) re-recorded every part on purpose, for AI behaviour bugs: a vital
 * repair crew started below the build-order reserve stays on up to 70% hp (it was called off at 40%
 * and restarted after the next hit: random-3p/123456789 first diverges at tick 5700), and a wave unit
 * firing at a repaired target that loses no real hp is retargeted (it fired at an outhealed refinery
 * for 268 s: deu-4p/123456789 first diverges at tick 5500). The collapsed-AI harvester reserve fix
 * changes no golden run. aiRules.ts covers each behaviour.
 *
 * Polish loop 49 (SIM_VERSION 60) re-recorded every part on purpose, for an AI behaviour bug: Emergency
 * Repair goes to the hurt entity's tile that covers the most hurt own entities (it went to the lowest-id
 * hurt entity, usually a lone yard, wasting the cooldown while a hurt squad elsewhere got nothing).
 * random-3p/123456789 first diverges at tick 3400 and random-3p/987654321 at 3600; the other runs are
 * unchanged. The yardless base defence and the seeded tie-break between equidistant enemy spawns change
 * no golden run (checked with the repair change reverted). aiRules.ts covers the repair and defence fixes.
 *
 * Polish loop 52 (SIM_VERSION 61) re-recorded every part on purpose, for a production bug: every unit
 * produced to a rally point stopped on the rally tile itself, so a rallied army drew as one sprite; it now
 * stops on the nearest tile no own unit holds or heads for (every golden player is an AIController whose factories have rally points,
 * so its units stop apart; random-3p/123456789 first diverges at tick 1000). The ATTACK reachability change (units
 * that cannot reach the target skip the order) changes no golden run (checked with the rally reverted).
 * rallyAttack.ts covers both.
 * Polish loop 53 (SIM_VERSION 62) re-recorded every part on purpose, for an attack bug from SIM 61:
 * canEngage asked whether the attacker could walk onto the target's own tile, so a tank could not
 * engage a boat moored just off its coast nor a destroyer a unit on the shore. It now asks whether the
 * attacker's region has any tile within weapon range of the target (canReachFiringSpot). The AI picks
 * wave targets with canEngage, so a golden AI wave now takes such a target (random-3p/987654321 first
 * diverges at tick 4700, and still does with the acquireTarget and chase-drop parts reverted).
 * rallyAttack.ts covers it.
 * Playtest 11 (SIM_VERSION 63) did NOT re-record: an AI waits AI_REPROPOSE_GAP_TICKS after its alliance
 * offer ends before proposing again. No golden run plays 'open' diplomacy with a lapsing AI offer, so
 * every part stays byte-identical (checked, not re-recorded). aiAlliance.ts covers it.
 * Polish loop 56 (SIM_VERSION 64) re-recorded every part on purpose, for two behaviour bugs: an AI home
 * unit answering fire just outside its base is no longer recalled with a plain MOVE (it walked home
 * without shooting back: a raider could kite the defenders), and idle damaged units near an own
 * Construction Yard or War Factory are repaired (the "Pull back" order promised repairs nothing gave).
 * With both, random-3p/20261214 first diverges at tick 3500, random-3p/987654321 at 3600, deu-4p/20261214
 * at 4000, random-3p/123456789 at 4100 and the other deu-4p runs at 4200; the recall fix alone gives the
 * same ticks except deu-4p/20261214 (4100). The explicit-ATTACK resume, the collapsed AI cancelling
 * unpaid combat units and Regular's (medium) tuning change no golden run (checked with the recall and
 * repair reverted: byte-identical; golden runs no medium AI). threatTargets.ts and aiRules.ts cover them.
 * Polish loop 57 (SIM_VERSION 65) re-recorded every part on purpose, for a difficulty bug: Ruthless retune:
 * was below Seasoned (it won 0 of 8 mirror AI-vs-AI matches against it). Ruthless (hard) is now Seasoned's
 * profile and build order plus a faster think, surplus-buys-best, two extra harvesters per refinery and
 * bigger waves. Every golden run has a hard AI: random-3p/123456789 first diverges at tick 800, deu-4p
 * 987654321 and random-3p/987654321 at 1000, the others at 900. Home repair keeping a missing harvester's
 * price and the ATTACK-resume target surviving a refused or skipped command change no golden run (checked
 * with the old hard profile: byte-identical). aiRules.ts (checkNormalBelowHard) and threatTargets.ts cover them.
 * Polish loop 59 (SIM_VERSION 67) re-recorded on purpose, for a behaviour bug: home repair skipped every
 * harvester (its order is never 'idle'), so a damaged harvester was never healed at home. A harvester
 * parked in its harvest cycle (unloading or waiting) near an own Construction Yard / War Factory is now
 * repaired. deu-4p/987654321 and deu-4p/20261214 first diverge at tick 5900; the other four runs stay
 * byte-identical. threatTargets.ts (checkHomeRepairHarvester) covers it.
 * Playtest 12 (SIM_VERSION 68) did NOT re-record: Seasoned (normal) holds a charged superweapon until
 * 12 minutes (DifficultyProfile.superweaponFromTick). No golden run reaches that or charges a Seasoned
 * superweapon within GOLDEN_LAST_TICK, so every part stays byte-identical (checked, not re-recorded).
 * aiRules.ts (checkSeasonedHoldsSuperweapon) covers it.
 * Polish loop 61 (SIM_VERSION 69) re-recorded on purpose, for a behaviour bug in the SIM 67 fix: a
 * harvester was parked for home repair only while unloading (UNLOAD_TICKS, two repair steps a trip,
 * about 1% hp), so in real play it barely healed. A damaged harvester that unloads within reach of a
 * home-repair depot now waits there a repair step at a time while each step heals it. deu-4p/987654321
 * and deu-4p/20261214 first diverge at tick 5900 (the path SIM 67 changed); the other four runs stay
 * byte-identical. threatTargets.ts (checkHarvesterRepairStop) covers it.
 * Polish loop 62 (SIM_VERSION 70) re-recorded on purpose, for a behaviour bug: an idle unit that
 * auto-acquired a target retreating at its own speed chased it across the map into the enemy base (the
 * only leash was measured from the target). It now lets the chase go at its sight plus
 * GUARD_LEASH_EXTRA_TILES from where it stood and walks back (Entity.guardTile, hashed when set). AI
 * defenders auto-acquire too, so all six runs change once units first fight (ticks 4100 to 5700).
 * guardLeash.ts (checkGuardLeash) covers it.
 * Polish loop 63 (SIM_VERSION 71) re-recorded on purpose, for guard leash bugs: an idle unit that
 * fights again keeps its first post (the post crept a tile or two toward the enemy per fight); a unit
 * with a post acquires only what it can shoot inside its leash, and the leash does not drop a target in
 * weapon range (it shook at the leash edge forever against a parked target). The kept post changes the
 * three deu-4p runs from tick 4200; the random-3p runs stay byte-identical (the acquire and queued-MOVE
 * fixes alone change no run: checked). guardLeash.ts (checkGuardLeash) covers them.
 * Polish loop 66 (SIM_VERSION 73) re-recorded on purpose, for an AI fog cheat: AIController aimed its
 * damaging and reveal powers at the densest enemy structure cluster with no visibility check, so it hit
 * bases it had never scouted. It now counts only enemy structures on tiles it has explored (the rule
 * acquireTarget already follows). Every run changes when the first support power is aimed (tick 4000
 * on random-3p, 4200 on deu-4p). The other SIM 73 changes (home repair under fire, capped superweapon
 * strikes, naval yard exits, pair-only rejoin cooldown) change no run: checked with the AI change
 * alone reverted. aiRules.ts (checkPowersNeedScouting) covers it.
 * Polish loop 67 (SIM_VERSION 74) re-recorded on purpose, for the rest of that fog cheat: 'explored'
 * (vision 1) only means a tile was seen once, so structures built later under fog were still aimed at.
 * AIController now aims only at enemy structures it has seen (seenStructures: a footprint tile in full
 * vision at a think). random-3p/987654321 changes from tick 5100 and the three deu-4p runs from 5400 to
 * 5500; the other two random-3p runs stay byte-identical. The other SIM 74 change (superweapon damage
 * fields capped per structure, the strike cap keyed on the superweapon) changes no run: checked with
 * the AI change alone reverted. aiRules.ts (checkPowersNeedScouting) covers it.
 * Polish loop 68 (SIM_VERSION 75) re-recorded on purpose, for unfair procedural-map starts: every base
 * field had a random radius of 2 or 3 (about 13 or 29 tiles), so on the default 'random' map one base
 * could start with a third of another's home ore, and the extra fields could land beside one base. Every
 * base field is now radius 3, HOME_ORE_DIST tiles from its spawn and scaled to HOME_ORE_TOTAL; extras
 * keep EXTRA_ORE_MIN_SPAWN_TILES from every spawn. The three random-3p runs change from tick 0 (the map);
 * the deu-4p runs (a country map) stay byte-identical. The other SIM 75 change (superweapon field shares
 * add up to exactly the cap) changes no run: checked before the map change. maps.ts
 * (checkRandomMapHomeOre) and baseDefence.ts (checkFieldCapOnSmallStructures) cover them.
 * Polish loop 69 (SIM_VERSION 76) re-recorded on purpose, for two unfair-start fixes: on the 'random'
 * map an extra ore field could land 6 tiles from a base field and merge with it (seed 99: one base's
 * field held 2374 ore, the other's 1000), so extras now also keep EXTRA_ORE_MIN_HOME_FIELD_TILES from
 * every base field's centre; and the four-spawn country maps (deu among them) scale each base field's
 * amountPerTile so every spawn's home ore matches (Brazil's slot 0 had 900 against 1150). All six runs
 * change from tick 0 (the maps). maps.ts (checkRandomMapHomeOre over 300 seeds, flood-filled blobs;
 * checkCountryMapHomeOre) covers them.
 * Globe loop 35 (SIM_VERSION 82) re-recorded on purpose, for armies that piled up in one spot: an attacker that
 * stopped to fire inside another unit now steps onto a free tile it can still hit from. All six runs change
 * once units first fight side by side (ticks 4400 to 5200). standRoom.ts (checkStandRoom) covers it.
 *
 * Re-record (ONLY when a backlog step says the golden run is regenerated):
 *   npx tsx src/engine/__checks__/determinism.ts --record-golden
 */

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fnv1a32 } from '@/shared/contentHash';
import { compareCommands, SIM_HASH_PART_COUNT, STATE_HASH_PARTS, type GameCommand, type MatchConfig, type PlayerId } from '@/shared/types';
import { Simulation } from '../Simulation';
import { AIController, type AIDifficulty } from '../ai/AIController';
import golden from './golden.json';

export const GOLDEN_LAST_TICK = 6000;
export const GOLDEN_STEP = 100;
export const GOLDEN_SEEDS = [123456789, 987654321, 20261214] as const;
/** Parts recorded by M1.0 (the first five of STATE_HASH_PARTS); M1.3 only appended 'diplomacy'. */
const GOLDEN_V1_PARTS = 5;
/** fnv1a32 of the first five parts (see partsFingerprint); M1.0 value 6e1a4daf, re-pinned in polish loops 5, 7, 10, 13, 15, 16, backlog F1, polish loops 17 and 18, playtest 4, polish loops 20, 21, 23, 25, 27 and 28, playtest 6, polish loops 30, 32, 34 and 36, playtest 8, polish loops 41, 42, 43 and 44, playtest 9 and polish loops 46, 48, 49, 52, 53, 56, 57, 59, 61, 62, 63, 66, 67, 68 and 69, and globe loops 35 and 61. */
const GOLDEN_V1_FINGERPRINT = '89cfedc8';
/** Parts recorded by M1.3 (the first six); M1.5 only appended 'derived'. */
const GOLDEN_V2_PARTS = 6;
/** fnv1a32 of the first six parts; M1.3 value eb8b9392, re-pinned in polish loops 5, 7, 10, 13, 15, 16, backlog F1, polish loops 17 and 18, playtest 4, polish loops 20, 21, 23, 25, 27 and 28, playtest 6, polish loops 30, 32, 34 and 36, playtest 8, polish loops 41, 42, 43 and 44, playtest 9 and polish loops 46, 48, 49, 52, 53, 56, 57, 59, 61, 62, 63, 66, 67, 68 and 69, and globe loops 35 and 61. */
const GOLDEN_V2_FINGERPRINT = '6f26aa31';

/** Digest of the first `parts` parts of every sample, runs in sorted key order. */
function partsFingerprint(data: GoldenData, parts: number): string {
  const keys = Object.keys(data).sort();
  return fnv1a32(keys.map((k) => k + ':' + data[k].map((x) => x.split('.').slice(0, parts).join('.')).join(',')).join(';'));
}

interface GoldenConfig {
  name: string;
  config: Omit<MatchConfig, 'matchSeed'>;
  difficulties: Record<PlayerId, AIDifficulty>;
}

export const GOLDEN_CONFIGS: readonly GoldenConfig[] = [
  {
    // Today's default: random map, 3 nations, everyone hostile.
    name: 'random-3p',
    config: {
      matchId: 'GOLDEN-A',
      tickRateHz: 20,
      inputDelayTicks: 3,
      mapId: 'random',
      players: [
        { id: 'p-alpha', name: 'Alpha', slot: 0, countryId: 'usa' },
        { id: 'p-bravo', name: 'Bravo', slot: 1, countryId: 'germany' },
        { id: 'p-charlie', name: 'Charlie', slot: 2, countryId: 'australia' },
      ],
    },
    difficulties: { 'p-alpha': 'hard', 'p-bravo': 'normal', 'p-charlie': 'hard' },
  },
  {
    // Country map, 4 nations, mixed difficulties.
    name: 'deu-4p',
    config: {
      matchId: 'GOLDEN-B',
      tickRateHz: 20,
      inputDelayTicks: 3,
      mapId: 'deu',
      players: [
        { id: 'p-delta', name: 'Delta', slot: 0, countryId: 'china' },
        { id: 'p-echo', name: 'Echo', slot: 1, countryId: 'united_kingdom' },
        { id: 'p-foxtrot', name: 'Foxtrot', slot: 2, countryId: 'japan' },
        { id: 'p-golf', name: 'Golf', slot: 3, countryId: 'brazil' },
      ],
    },
    difficulties: { 'p-delta': 'hard', 'p-echo': 'normal', 'p-foxtrot': 'easy', 'p-golf': 'hard' },
  },
];

/** Per run key `${config}/${seed}`: one entry per sampled tick, parts as 8-digit hex joined by '.'. */
export type GoldenData = Record<string, string[]>;

const hex = (n: number) => (n >>> 0).toString(16).padStart(8, '0');

export function goldenKey(cfg: GoldenConfig, seed: number): string {
  return `${cfg.name}/${seed}`;
}

/** Runs one golden match and returns its sampled hash part sequence. */
export function runGolden(cfg: GoldenConfig, seed: number): string[] {
  const sim = new Simulation({ ...cfg.config, matchSeed: seed });
  // Players in slot order so AI update order (and per-player seq) never depends on config order.
  const ids = [...cfg.config.players].sort((x, y) => x.slot - y.slot).map((p) => p.id);
  const bots = ids.map((id) => new AIController(sim, id, cfg.difficulties[id] ?? 'normal'));
  const seq: number[] = ids.map(() => 0);
  const out: string[] = [];
  let pending: GameCommand[] = [];
  for (let t = 0; t <= GOLDEN_LAST_TICK; t++) {
    sim.step(pending);
    if (t % GOLDEN_STEP === 0) out.push(sim.stateHashParts().map(hex).join('.'));
    // Like SkirmishHost: bots think on the state after tick t; orders execute on tick t + 1.
    pending = [];
    bots.forEach((bot, i) => {
      for (const c of bot.update()) pending.push({ ...c, seq: seq[i]++, playerId: bot.playerId, tick: t + 1 } as GameCommand);
    });
    pending.sort(compareCommands);
  }
  return out;
}

function fail(msg: string): never {
  console.error(`FAIL: ${msg}`);
  process.exit(1);
}

export function recordGolden(): void {
  const data: GoldenData = {};
  for (const cfg of GOLDEN_CONFIGS) for (const seed of GOLDEN_SEEDS) data[goldenKey(cfg, seed)] = runGolden(cfg, seed);
  const file = join(process.cwd(), 'src/engine/__checks__/golden.json');
  writeFileSync(file, JSON.stringify(data, null, 1) + '\n');
  console.log(`golden: recorded ${Object.keys(data).length} runs to ${file}`);
}

export function checkGolden(): void {
  const data = golden as GoldenData;
  const started = Date.now();
  const samples = GOLDEN_LAST_TICK / GOLDEN_STEP + 1;
  const keys = new Set(Object.keys(data));
  for (const cfg of GOLDEN_CONFIGS) {
    for (const seed of GOLDEN_SEEDS) {
      const key = goldenKey(cfg, seed);
      const want = data[key];
      if (!want) fail(`golden: no recorded run for ${key} (re-record with --record-golden)`);
      keys.delete(key);
      if (want.length !== samples) fail(`golden: ${key} has ${want.length} samples, expected ${samples}`);
      const got = runGolden(cfg, seed);
      for (let i = 0; i < samples; i++) {
        if (got[i] === want[i]) continue;
        const g = got[i].split('.');
        const w = want[i].split('.');
        const names = STATE_HASH_PARTS.map((n, k) => (g[k] === w[k] ? null : `${n} ${w[k]} -> ${g[k]}`)).filter(Boolean);
        if (g.length !== w.length) names.push(`part count ${w.length} -> ${g.length}`);
        fail(`golden: ${key} diverged at tick ${i * GOLDEN_STEP}: ${names.join(', ')}`);
      }
    }
  }
  if (keys.size > 0) fail(`golden: unexpected recorded runs ${[...keys].sort().join(', ')}`);
  const fp = partsFingerprint(data, GOLDEN_V1_PARTS);
  if (fp !== GOLDEN_V1_FINGERPRINT) fail(`golden: the pre-diplomacy parts differ from the M1.0 recording (${fp} != ${GOLDEN_V1_FINGERPRINT})`);
  const fp2 = partsFingerprint(data, GOLDEN_V2_PARTS);
  if (fp2 !== GOLDEN_V2_FINGERPRINT) fail(`golden: the pre-derived parts differ from the M1.3 recording (${fp2} != ${GOLDEN_V2_FINGERPRINT})`);
  for (const k of Object.keys(data)) {
    // Golden configs have no AI seats, so no trailing 'ai' part (M2.5).
    for (const x of data[k]) if (x.split('.').length !== SIM_HASH_PART_COUNT) fail(`golden: ${k} has a sample with the wrong part count`);
  }
  const distinct = new Set(Object.values(data).map((s) => s[samples - 1]));
  if (distinct.size !== GOLDEN_CONFIGS.length * GOLDEN_SEEDS.length) fail('golden: runs are not distinct');
  console.log(`golden: ${GOLDEN_CONFIGS.length * GOLDEN_SEEDS.length} runs x ${samples} samples match; pinned parts unchanged (${Date.now() - started} ms)`);
}
