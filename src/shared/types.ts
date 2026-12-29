/**
 * Shared wire protocol for the RTS client (Next.js) and the relay server (/server).
 *
 * Rules:
 * - Pure types + constants only. No runtime deps, no React, no Node APIs.
 * - Deterministic lockstep: clients send player *intent* (commands), never unit
 *   positions or health. Every value in a command must be an integer or string so
 *   all peers simulate identical input.
 *
 * Lockstep contract
 * -----------------
 * 1. On START_MATCH the server immediately broadcasts empty TICKs 0..inputDelayTicks-1.
 * 2. A client may simulate tick N only after receiving TICK N.
 * 3. Right after simulating tick N, the client sends one SUBMIT_COMMANDS (an empty `commands` array is
 *    valid and required) for every tick up to N + D it has not submitted yet. D starts as
 *    inputDelayTicks; a TICK with `delay` changes it from that tick on. So a longer D is met with several
 *    submissions at once, a shorter one with none for a while. The simulation never reads D.
 * 4. The server broadcasts TICK N once every *connected* player has submitted for N.
 *    Disconnected players are no longer waited on. A seat whose socket dropped mid-match is still
 *    waited on for a short disconnect grace (M2.8): a REJOIN with its reconnect token inside the grace
 *    resumes lockstep under the same seat id. After the grace, while another human still plays, the
 *    seat is parked (playtest 6): no longer waited on, but a REJOIN still reclaims it for
 *    PARKED_HOLD_MS (server/relay.ts); after that (or at once otherwise) the relay injects SEAT_LEFT.
 * 5. Commands inside a TICK are already in canonical order (compareCommands).
 */

import type { AimId, AskId, FirePolicy, FlightKind, OpId, PeaceTerms, StateAct, StockId } from '../config/theatre/types';
import type { QuickId } from './talk';

/**
 * 29 (polish loop 46): ERROR carries `re` (the refused request) for REGROUP; regroup() relies on it.
 * 30 (polish loop 49): every refusal of a room move (ROOM_MOVE_TYPES) carries `re`; the client resumes
 * lockstep traffic it held during the move only on such an answer.
 * 31 (globe loop 7): the commands DRIVE, FIRE_AT and RELEASE_UNIT.
 * 32 (globe loop 26): the command USE_ABILITY.
 * 33 (globe loop 28): RoomSettings.mapEvents and MatchConfig.mapEvents.
 * 34: TICK may change the input delay (`delay`) and name the seat that holds the match back (`slow`).
 * 35 (globe loop 45): MatchConfig.airlift.
 * 36 (globe loop 46): MatchConfig.raids.
 * 37 (globe loop 62): MatchConfig.navies.
 * 38 (globe loop 77): MatchConfig.steadyWar.
 * 39 (globe loop 78): MatchConfig.longGuns.
 * 40 (globe loop 93): MatchConfig.spacing.
 * 41 (globe loop 94): MatchConfig.lastingOre.
 * 42 (globe loop 109): MatchConfig.bigFights.
 * 43 (globe loop 113): MatchConfig.finalRules.
 * 44 (globe loop 122): World Crisis (docs/theatre-design.md): MatchConfig.theatre, RoomSettings.theatre, vacant seats, every
 *     command of that mode, joining a running match with a side and a chair, chat to one chair and between Presidents, quick
 *     phrases, and marks on the map.
 * 45 (review round 1): World Crisis: ACCEPT_DEAL.
 * 46 (review of online play): LobbyPlayer.person, and `person` on chat lines and map pings.
 * 47 (loop 276): MatchConfig.nativeArms. A relay of before would start battles with the common weapons, while every menu names each nation's own.
 */
export const PROTOCOL_VERSION = 47;

/** Default disconnect grace: a dropped seat is held this long for REJOIN before SEAT_LEFT (server/relay.ts). */
export const DISCONNECT_GRACE_MS = 15_000;
/**
 * Default parked hold: after the grace, a seat may still REJOIN this long while the match goes on.
 * The client keeps redialling a dropped match for DISCONNECT_GRACE_MS + PARKED_HOLD_MS.
 */
export const PARKED_HOLD_MS = 45_000;
/**
 * Version of the simulation's rules (engine semantics, not wire format). Bump it whenever the sim
 * would produce different results from the same config + commands. It is folded into
 * SIM_CONTENT_HASH (src/shared/contentHash.ts), which also covers the config tables.
 * Changes to AIController logic (src/engine/ai) need a bump too: online AI nations run inside the
 * lockstep simulation on every client (M2.5), so AI behaviour is part of the simulation.
 * 10: units trapped by a new footprint are placed outside it; attack-move; AI first-attack timing.
 * 12: weapon warheads vs armour class; no auto-acquire of unreachable targets; AI skips unreachable
 *     targets; foundation refund by hp; CANCEL_QUEUE_ITEM resolved by unit type.
 * 13: new units exit onto a free tile on the producer's screen-down side (findExitTile), so they are
 *     visible in front of the building instead of on or behind it.
 * 14: victory ignores an alive nation serving its leave notice as part of its group (an alliance
 *     with a leaving member does not win until the notice ends or one side is defeated).
 * 15: seat guardrails count only active seats (a nation whose partners left is unguarded again);
 *     AI: base defence only counts intruders it can engage and still retargets stuck attackers,
 *     keeps producing (an MCV first) without a yard, and keeps damage powers off its own units.
 * 16: damage-over-time zones (superweapons) reveal their area to the owner's vision group like a
 *     recon zone; superweapon charge 6 -> 5 minutes; Easy AI waves capped at 8 units.
 * 17: a relay SEAT_LEFT with surrender: true (a deliberate LEAVE_ROOM) that empties its nation's
 *     active seats defeats the nation that tick (abandonment without ABANDON_GRACE); defeat counts
 *     only key entities (own structures, armed units, MCVs), and a defeated nation's leftover units
 *     are removed.
 * 18: AI: a spawn power (support or superweapon) aims at the nearest visible open tile to its
 *     front / staging point (it was refused on rock, water or own structures and never fired); the
 *     AI reserves the next structure's full price (no 1500 cap), so a hard AI can save for its
 *     superweapon site.
 * 19: an idle unit hit by a hostile unit attacks it back (with idle own units within 3 tiles), with
 *     the auto-target leash lifted for RETALIATE_TICKS (Entity.retaliateUntil, hashed when set); the
 *     AI no longer treats a defeated nation's inert structures as enemies (wave, retarget, defence
 *     and power targets).
 * 20: base defences (backlog F1): structures with a weapon (Gun Turret, Missile Emplacement; config
 *     structures.ts role 'defense') auto-target hostile units in range (Simulation.updateDefences;
 *     half rate on low power); defences are not build-zone anchors and claim no territory; a
 *     structure's armorClass scales incoming warheads (absent = 'structure'); idle units retaliate
 *     against a defence that shoots them; the AI builds a Gun Turret (all difficulties) and a
 *     Missile Emplacement (Normal / Hard) toward the nearest hostile spawn.
 * 21: a defence measures range from its footprint point nearest the target (like a unit's range to
 *     a structure), so an equal-range unit no longer outranges it; idle / attack-move auto-acquire
 *     skips a defeated nation's inert husks; an unarmed unit that is hit still alerts idle own units
 *     within RETALIATE_GROUP_TILES; an AI wave sends at most waveSize units unless the difficulty's
 *     waveTakesAll is set (Hard), the rest stay home.
 * 22: AI alliance awareness (backlog M4.4): AI seats run their subsystems by their current role mask,
 *     answer and (in 'open' play) make alliance proposals without RNG, keep damaging support powers
 *     off clusters with allied entities, and defend allied construction yards near their own.
 * 23: STOP command; idle auto-acquire beyond a unit's own sight needs the tile visible to its owner;
 *     an armed unit that cannot hit its attacker (a tank shot by a helicopter) alerts idle neighbours;
 *     an AI with no harvesters and no money sells a spare structure and reserves harvester money.
 * 24: (playtest 4) STOP holds position until the unit's next order (Entity.holdPosition, hashed when
 *     set): a holding unit only fires at what is in weapon range, never chases; a unit hit from beyond
 *     its target's sight (artillery in the fog) is revealed to the target's side for
 *     MUZZLE_REVEAL_TICKS (a 3x3 reveal zone); no repairs on structures inside a hostile
 *     damage-over-time field, and every DoT superweapon deals about twice the damage; AI waves take
 *     turns between hostile nations; Easy: a 3-unit probe at 4:30, then +1 per wave up to 6, every
 *     2.5 minutes.
 * 25: (playtest 4 batch 2) AI: Easy keeps at most 8 combat units in all (DifficultyProfile.maxArmy);
 *     an AI allied with a human-led nation whose build order is done spends credits above
 *     AI_ALLY_SURPLUS_CREDITS on units despite the Easy caps (a partner AI no longer hoards).
 * 26: (playtest 4 batch 3) abandonment: when every nation still manned is in one alliance (a 1v1's
 *     survivor), abandoned nations are defeated at once instead of after ABANDON_GRACE; the MCV is
 *     a light-armoured truck (armour 15, was heavy 30), so a lone MCV no longer outlasts a turret.
 * 27: AI economy collapse: only a live or paid-for harvester blocks selling (an unpaid queued one
 *     no longer deadlocks the AI); queued harvesters count toward the harvester target and two
 *     factories never commit the same credits in one think; no REPAIR while collapsed.
 * 28: (polish loop 21) a shelled structure alerts its owner's idle units within
 *     RETALIATE_GROUP_TILES of its footprint; STOP only pauses a harvester (it resumes harvesting);
 *     an AI that lost its harvester factory or every refinery rebuilds it (selling spares first).
 * 29: (polish loop 22) passengers sunk with their transport count as kills for its killer (stats and
 *     veterancy); a STOP hold ends only for units an order actually reorders (an ATTACK a held unit
 *     cannot carry out, or a LOAD it cannot board, leaves it holding).
 * 30: (polish loop 23) AI production holds its credit reserve across every factory queuing in one
 *     think: each queued unit spends from one running amount, so several idle factories no longer
 *     eat the money saved for the next structure.
 * 31: (playtest 5) remnant surrender: a nation with no own structure and no MCV left surrenders
 *     REMNANT_SURRENDER_TICKS (45 s) later (PlayerState.baseLostAtTick), so razing a base ends the
 *     war quickly instead of a minutes-long hunt for stragglers.
 * 32: (playtest 5 batch 2) an AI President proposes an alliance to one nation at a time: no new
 *     PROPOSE_ALLIANCE while one of its own offers is still live (it offered every eligible human in
 *     turn, so in a 3-nation game the first to click ACCEPT shut the other human out).
 * 33: (playtest 5 batch 3) an MCV no longer keeps a nation with no structures alive forever: the
 *     surrender timer (baseLostAtTick) starts when the last own structure falls and runs
 *     MCV_SURRENDER_TICKS (2 min) while an MCV is left (deploying it stops the clock), else
 *     REMNANT_SURRENDER_TICKS (45 s).
 * 34: (polish loop 25) river banks: group MOVE formation slots are only tiles connected to the
 *     target inside its 8-tile box (BFS order, then ring, y, x), so a river or lake beside the target
 *     no longer sends units round through a distant ford; a returning harvester with two or more
 *     refineries picks the one nearest on foot (BFS), not the nearest in a straight line.
 * 35: (polish loop 26) a MOVE aimed at an impassable tile (a narrow river) anchors its formation on
 *     the bank nearest on foot to the group's lead unit, not the west / north bank by scan order; a
 *     boarder heads for the land tile within reach of its transport nearest on foot; UNLOAD lands the
 *     whole load on the first rider's bank; the superweapon cannot fire in the tick its site is sold.
 * 36: (polish loop 27) AI: REPAIR spends only above the build-order reserve, and after 2 min saving
 *     for the same structure only half its price is reserved (a Hard AI under fire queued no army for
 *     10+ min); hostile units that hit an AI structure in the last 100 ticks count as base intruders
 *     however far out they stand; a wave wiped to the last unit shrinks the next by 2 x waveGrowth.
 * 37: (polish loop 28) AI: below the reserve it also calls off running repairs (they drained every
 *     credit under steady fire, so no unit price was met), and repairs at most 2 structures at once;
 *     attack waves and wave retargets are attack-moves to the target, not an explicit ATTACK (a wave
 *     never answered the defenders' fire and died shooting one building).
 * 38: (playtest 6 fix batch 1) AI: the staging / rally point moves to the nearest open tile when it
 *     falls on a structure (a partner's rally sat inside its own war factory), and idle home units
 *     stacked on one tile spread to free tiles nearby (41 partner units sat on one tile).
 * 39: (polish loop 30) a unit on an auto target that cannot hit back (a structure with no weapon,
 *     an unarmed unit) drops it for the armed attacker shooting it; defences prefer armed units in
 *     range over unarmed ones; AI base defenders attack-move to intruders, and home units chasing a
 *     non-intruder out of the base are recalled to the yard.
 * 40: (polish loop 31/32) a nation serving its leave notice has no veto over alliance proposals
 *     (cmdVetoProposal ignores it; vetoableWith leaves it out); a unit on an auto target drops it
 *     once the target's nation is defeated (abandoned / surrendered husks); AI: below the reserve a
 *     badly hit yard or refinery with no crew still gets one; Medium AI: no wave-size army cap, an
 *     army cap that grows 16 -> 40 (+4 every 2 min after the first attack), and a $3000+ bank buys
 *     the dearest combat unit on offer.
 * 41: (polish loop 33) STOP on a unit still standing on a new structure's footprint (its push-out
 *     walk not finished) moves it to the nearest free tile first instead of holding it inside.
 * 42: (polish loop 34) AI: Easy builds no combat unit with a weapon range above 6 tiles (no
 *     artillery outranging the newcomer's Gun Turret); a collapsed AI also sells its superweapon site
 *     (after support structures) and a spare refinery (keeping the one nearest the yard) to pay for a
 *     harvester; an AI without a construction yard, short only of funds for an MCV, sells its most
 *     valuable spare structure (never the MCV's producer or prerequisites) to buy one.
 * 43: (playtest 7 fix batch 1) a structure may not close the last gap around a small pocket of
 *     ground (placementError 'Would wall in your base'; a harvester, the MCV and infantry sat walled
 *     in); AI: in 'open' diplomacy the first offer goes to the weakest eligible nation, ties in a
 *     match-seed rotated order (not always the lowest index, the host); a partner AI (allied with a
 *     human) keeps a 4-unit home guard, its waves take the rest, and it sends spare units to its
 *     human ally's fight away from home.
 * 44: (playtest 7 fix batch 4) AI: a capped (Easy / Medium) AI allied with a human but at war with
 *     another human-led nation no longer spends its ally surplus past its army caps.
 * 45: (polish loop 36) a unit on an attack-move leg answers fire like an idle unit (artillery and
 *     Missile Emplacements outranging its acquire scan were never fired back at), then resumes its leg.
 * 46: (polish loop 37) an MCV deploy obeys the 'Would wall in your base' pocket rule; a Paratrooper
 *     Drop lands its squad only on ground connected on foot to the aim tile (the first trooper on it).
 * 47: (polish loop 38) push-out, STOP-on-footprint and spawn fallbacks keep a unit in its own ground /
 *     water region (never across a river); allies taking a checkpoint together keep its capture progress
 *     when the majority passes between them.
 * 48: (polish loop 39) a defeated alliance member keeps its frozen membership but fills no slot:
 *     PROPOSE / accept and the size cap count only living members (a survivor may take a new ally;
 *     the newcomer joins the survivor's group), and the AI's solo test counts only living members.
 * 49: (playtest 8) a partner AI's banked surplus lifts its army cap only to the profile's
 *     partnerMaxArmy, and a Recruit (Easy) partner sends no attack waves of its own.
 * 50: (playtest 8) units removed with a defeat (surrender, abandonment) count in unitsLost, and a
 *     shelled structure alerts its owner's idle units within BASE_ALERT_TILES (8) of its footprint
 *     (was RETALIATE_GROUP_TILES, 3).
 * 51: (polish loop 41, perf) A* searches are spread: a MOVE leg's first path, a chase path and a
 *     chase refresh share PATH_SEARCHES_PER_TICK (12) searches per tick in unit id order (the rest wait
 *     a tick); chase refreshes run on the unit's own (tick + id) slot, only when the target moved 2+
 *     tiles from the path goal, capped at PATH_MAX_EXPANSIONS (the old path is kept if the cap hits).
 * 52: (polish loop 42) an attack-moving unit that switches to 'attack' (its acquire scan, or firing
 *     back) drops its leg path, so it searches towards the target at once instead of walking the leg
 *     until its chase-refresh slot (a SIM 51 regression).
 * 53: (polish loop 43) a unit that drops an auto target (out of range or harmless) for the attacker
 *     firing on it also drops its old chase path, so it heads for the attacker at once instead of
 *     driving after the old target until its chase-refresh slot.
 * 54: (polish loop 44) a wiped AI wave shrinks the next only when the home army cannot field the
 *     current size; after the first wave a non-partner AI's wave takes its home army up to maxWave
 *     (keeping AI_PARTNER_HOME_GUARD at home); the retarget step skips units sent out in the same
 *     think, so a new wave keeps its rotated target.
 * 55: (playtest 9) a Recruit (Easy) AI queues no heavy-armour unit (tanks) before 9 minutes
 *     (DifficultyProfile.heavyArmorFromTick), so its early probes are infantry and light vehicles.
 * 56: (playtest 9) while an AI's own alliance offer is live, a bloc mate's direct proposal to it
 *     waits for that offer's answer or expiry (it was accepted at once, shutting out the human the
 *     AI had offered to).
 * 57: (polish loop 46) a unit already answering an attacker refreshes its retaliation window when
 *     that attacker fires again (it went idle halfway to outranging artillery); BASE_ALERT_TILES
 *     8 -> 12 (units at the factory exits answer a shelled hinted Superweapon Site); a produced unit
 *     walks to its rally as attack-move; superweapons ignore armour (ignoresArmor) and are tuned so a
 *     centred hit destroys a 2000 hp Construction Yard.
 * 58: (polish loop 47) an AI re-sends its factories' rally when its staging point is re-aimed (the
 *     nearest hostile nation fell or became an ally, or the base anchor moved); it was sent once per
 *     factory, so new units gathered toward a defeated nation. The 'ai' digest hashes (id, key) pairs.
 * 59: (polish loop 48) the AI's harvester reserve counts only a live or paid-for harvester (an unpaid
 *     queued one released its price, so a collapsed AI spent every sale on infantry) and a collapsed AI
 *     buys no combat unit; a wave unit firing at a repaired target that loses under 5% of its max hp in
 *     STUCK_ATTACK_TICKS is retargeted; a vital crew started below the reserve stays on up to 70% hp
 *     (it toggled at 40%). The 'ai' digest hashes the vital crews and the attackers' progress windows.
 * 60: (polish loop 49) an AI without a construction yard still defends its base (centred on its first
 *     completed structure); Emergency Repair goes to the hurt entity's tile covering the most hurt own
 *     entities (2+), not the lowest-id one; equal-distance enemy spawns are tie-broken by a hash of the
 *     match seed and both indexes, not the lowest index.
 * 61: (polish loop 52) an ATTACK skips units that cannot engage the target (no way to walk into range,
 *     e.g. land units ordered onto a ship offshore; they froze at the shore); a unit produced to a rally
 *     stops on the nearest tile no own unit holds or heads for (every rallied unit stacked on one tile).
 * 62: (polish loop 53) canEngage, the auto-acquire filter and the ordered-chase drop ask whether the
 *     attacker's ground / water region has a tile within weapon range of the target, not whether it can
 *     walk onto the target's tile (SIM 61 dropped a tank's ATTACK on a boat 2 tiles off its coast and a
 *     destroyer's on a rifleman on the shore).
 * 63: (playtest 11) an AI whose alliance offer ended waits AI_REPROPOSE_GAP_TICKS before it proposes
 *     again (it re-proposed 2 s after an ignored offer lapsed); its offer end is in the 'ai' digest.
 * 64: (polish loop 56) a unit on an explicit ATTACK of a target that cannot shoot back (a building, a
 *     harvester) answers an armed attacker, then goes back to the ordered target (Entity.resumeTargetId,
 *     hashed when set); it walked into the defenders unanswered. Regular (medium) AI no longer buys the
 *     dearest unit with a bank and fields only units of range <= 6 (it fielded only artillery and
 *     rocket troopers and beat Seasoned half the time); a collapsed AI cancels unpaid combat units
 *     queued earlier (a sale paid for that unit, not the harvester); an AI home unit answering fire is
 *     not recalled with a plain MOVE (it walked home without shooting back).
 * 65: (polish loop 57) Ruthless (hard) is Seasoned plus a faster think, surplus-buys-best, two extra
 *     harvesters per refinery and bigger waves (its all-in 30 s waves lost every mirror match to
 *     Seasoned); home repair leaves a nation with no live or paid-for harvester the price of one; an
 *     ATTACK-resume target is cleared only for a unit that actually gets a new order (a refused or
 *     skipped command kept the units from going back).
 * 66: (polish loop 58) home repair counts a nation as earning only with a harvester and a complete
 *     refinery; without a refinery it keeps the refinery's price (a harvester alone earns nothing).
 * 67: (polish loop 59) home repair also heals a harvester parked in its harvest cycle (unloading or
 *     waiting); its order is never 'idle', so the most-shot unit in the economy was never repaired.
 * 68: (playtest 12) Seasoned (normal) AI fires no superweapon before 12 minutes
 *     (DifficultyProfile.superweaponFromTick; it still builds and charges it): its Orbital Lance razed a
 *     newcomer's base at 8:45, a cliff right after a first Regular win. Ruthless keeps the early strike.
 * 69: (polish loop 61) a damaged harvester that unloads within reach of a home-repair depot stops
 *     there ('waiting', a repair step at a time) while each step heals it: parked only for the unload,
 *     it gained about 1% hp a trip.
 * 70: (polish loop 62) an idle unit that auto-acquires a target or answers fire remembers the tile it
 *     stood on (Entity.guardTile, hashed when set); it lets the chase go once it is more than its sight
 *     plus GUARD_LEASH_EXTRA_TILES from there and walks back (attack-move). A defender followed a
 *     retreating enemy (an AI recall) across the map into its base. Every explicit order clears it.
 * 71: (polish loop 63) guard leash follow-ups: a unit with a guard post acquires only targets it can
 *     shoot without breaking the leash, and the leash does not drop a target in weapon range (a unit
 *     shook at the leash edge forever against a parked target, searching A* every few ticks); an idle
 *     unit keeps its existing post when it fights again (the post crept a tile or two forward per
 *     fight); a queued MOVE replaces the automatic walk back to the post instead of going after it.
 * 72: (polish loop 64) LEAVE_ALLIANCE and VETO_PROPOSAL count only living members: a survivor whose
 *     only ally was defeated is solo, so it can neither leave (which locked it out of new alliances
 *     for the rejoin cooldown) nor veto.
 * 73: (polish loop 66) home repair skips a unit hit in the last REPAIR_UNDER_FIRE_TICKS (an attacker's
 *     damage was paid back from the bank until the unit died); a Naval Yard's ships exit only into the
 *     yard's own water body (they could spawn in a ford-cut river pocket and never move); superweapon
 *     strikes deal at most SUPERWEAPON_STRUCTURE_MAX_PCT of a structure's max hp; leaving an alliance
 *     sets a rejoin cooldown only against the former partners, not against every nation.
 * 74: (polish loop 67) superweapon damage fields also cap a structure at SUPERWEAPON_STRUCTURE_MAX_PCT
 *     of its max hp over the field's run (Iran's field removed every building, full-hp yard included);
 *     the strike cap is keyed on the superweapon, not on ignoresArmor.
 * 75: (polish loop 68) a superweapon damage field's per-tick structure share is
 *     floor(cap*(k+1)/T) - floor(cap*k/T), so the run adds up to exactly the cap (the floored even
 *     share dealt 30-56% instead of 60%); the procedural map paints every base field with radius 3,
 *     HOME_ORE_DIST tiles from its spawn, and
 *     scales it to the same HOME_ORE_TOTAL (bases started with 2-3x different home ore), and its extra
 *     fields land at least EXTRA_ORE_MIN_SPAWN_TILES from every spawn.
 * 76: (polish loop 69) the procedural map's extra ore fields also land at least
 *     EXTRA_ORE_MIN_HOME_FIELD_TILES from every base field's centre (an extra 16 tiles from a spawn
 *     could touch its home field, so harvesters saw one field of up to 2.4x the home ore); the
 *     four-spawn country maps (aus, bra, deu, gbr, jpn, usa) scale each base field's amountPerTile
 *     as --balanced-ore does, so every spawn's home ore matches within 1% (Brazil's slot 0, the
 *     skirmish human, had 900 against 1150).
 * 77: (globe loop 7) direct control: DRIVE steers one own unit per seat along an integer heading, FIRE_AT
 *     holds its trigger, RELEASE_UNIT gives it back. Matches without these commands play as before.
 * 78: (globe loop 10) a driven unit fights better (src/config/driving.ts): more range, sight and damage, a faster
 *     reload, less damage taken, and more again into a vehicle's flank or rear.
 * 79: (globe loop 26) skill over seat: the flat gains of 78 shrink to a tile of range and a slightly faster
 *     reload; standing still steadies the aim; an attacking vehicle's hull turns to its target at a limited
 *     rate, so its flank can be won; USE_ABILITY gives each class of unit an ability (ABILITIES); a
 *     driven unit brakes when its seat falls silent and looks after itself after DRIVE_ABANDON_TICKS.
 * 80: (globe loop 27) cover: rock and buildings stop a driven unit's straight shots, and automatic ones at a
 *     driven unit (shells that arc and aircraft fire over them), so an attacker comes round for a clear shot;
 *     a driven unit cannot drive through hostile vehicles and ships; driven heavy vehicles crush hostile soldiers.
 * 81: (globe loop 28) events on the map (MatchConfig.mapEvents, src/config/mapEvents.ts): supply drops, a downed
 *     satellite, an ore convoy and a corridor that pays its holder; the AI sends a squad for them. Matches
 *     without the setting play as before.
 * 82: (globe loop 35) room to stand and fire: an attacker that stopped inside another unit steps onto the nearest
 *     free tile it can still hit from (Entity.standTile), so an army no longer piles up in one spot; a driver's
 *     direct hits count for more on soldiers and on what carries no weapon (DRIVEN_BONUS), and soldiers hurt a
 *     driven soldier more; a driver pressed head-on against rock or a house is taken round it;
 *     the first event on the map comes after half a minute.
 * 83: (globe loop 45) the Airlift (MatchConfig.airlift, src/engine/airlift.ts): for credits and on a cooldown one
 *     unit flies from its nation's own land to the front; the AI reinforces its attacks with it. Matches without
 *     the setting play as before.
 * 84: (globe loop 46) early raids (MatchConfig.raids): each AI nation sends a few quick units to every hostile
 *     nation in turn, the first to arrive about three minutes in. Matches without the setting play as before.
 * 85: (globe loop 61) balance by numbers (npm run balance): the USA builds cheaper and faster, British units hit
 *     harder and the Highland Ranger is cheaper with an anti-materiel rifle; Iran's ore bonus and the building
 *     discounts of Russia and China shrink. Seasoned and Ruthless build an Airfield, and
 *     Regular's waves grow to 18.
 * 86: (globe loop 62) the war at sea (MatchConfig.navies): ships are cheaper and stronger (FLEET_MODIFIERS), and on the World, Japan and United Kingdom maps AI nations
 *     from Regular up build a Naval Yard and a fleet, attack along the coast and land troops by transport. Matches
 *     without the setting play as before.
 * 87: (globe loop 79) goals (MatchConfig.objective): one nation can also win by surviving, by holding buildings or by
 *     destroying a kind of building. Matches without one play as before.
 * 88: (globe loop 77) the steadier war (MatchConfig.steadyWar): harvesters dig more slowly, the four AI levels come in
 *     even steps (STEADY_AI_DIFFICULTIES), and Recruit makes one big attack that arrives together about nine minutes
 *     in. Matches without the setting play as before.
 * 89: (globe loop 78) longer guns (MatchConfig.longGuns, LONG_GUNS): every weapon reaches a tile further, and a gun
 *     that fires straight four more in a player's own hands, weaker with distance and weakest on buildings. Matches
 *     without the setting play as before.
 * 90: (globe loop 93) one place per vehicle (MatchConfig.spacing, src/engine/spacing.ts): ground units and ships no
 *     longer stand or drive inside each other, and each harvester digs and unloads on a tile of its own. Matches
 *     without the setting play as before.
 * 91: (globe loop 94) ore that lasts (MatchConfig.lastingOre): every start has the same, larger amount of ore near it,
 *     dug a little more slowly, and AI nations from Regular up spend what they earn and send fresh units after a wave
 *     that is still fighting (LASTING_AI_DIFFICULTIES). Matches without the setting play as before.
 * 92: (globe loop 100) where ore lasts, a Regular AI keeps two warships instead of three and lands no troops: its fleet
 *     decided nearly every match in Britain. Every other level and older matches play as before.
 * 93: (globe loop 109) bigger fights (MatchConfig.bigFights, src/config/bigFights.ts): larger armies that split their fire,
 *     keep their distance and hold a line, front armour, AI attacks that form up first, and for a driven unit heavy shells
 *     that can be dodged and field repair out of contact. Matches without the setting play as before.
 * 94: (globe loop 111) with bigFights a Regular AI brings up to three guns that fire in an arc from minute eight, and
 *     Seasoned decides more quickly and sends no trickle after a wave; every nation's bonuses changed by a few percent, so
 *     that they are even at Regular as well. Older matches play as before.
 * 95: (globe loop 112) with bigFights heavy shells are aimed ahead of a moving driver, also those fired by hand at the ground
 *     beside him; repair waits for the driver too; AI nations finish a
 *     beaten rival with everything they have; Seasoned and Ruthless attack every two minutes with larger armies. Older matches
 *     play as before.
 * 96: (globe loop 113) the final rules (MatchConfig.finalRules, src/config/finalRules.ts): gunners need time to find the range
 *     of a unit somebody drives, a driven unit out of contact is quicker, AI nations finish a rival that is clearly beaten
 *     or can train nothing any more,
 *     a nation left with buildings that cannot bring it back starts the 45 s clock of a lost base, buildings take more damage
 *     from minute 14 on, home fields hold 1,900 a tile, and the nations' bonuses are even at Regular and at Seasoned. Matches
 *     without the setting play as before.
 * 97: (globe loop 113, second review) with the final rules AI nations also send everything at a rival that has had no refinery
 *     or no harvester for three minutes and has no more units than they do. Older matches play as before.
 * 98: (globe loop 113, third review) with the final rules the first two nations on the UK and USA maps start at places that are
 *     worth the same (MapDefinition.starts). Older matches start where they did.
 * 99: (globe loop 113, third review) the same on the maps of Brazil, China, Japan and Russia.
 * 100: (globe loop 113, third review) the USA map keeps its first starting places after all, and those of Japan and Russia are
 *     others: measured with one duel to a seed, over 60 seeds and levels, the first place now wins 40-62% on each of the nine countries.
 * 101: (globe loop 122) World Crisis (MatchConfig.theatre, src/engine/theatre): eight chairs a side, one bot seat that holds what
 *     no person holds, purses, budgets, and bases that stand from the start. Matches without the setting play as before.
 * 102: (globe loop 126) World Crisis fights: launches from bases, ships and launchers, air defence with magazines, sensors and
 *     hidden units, minefields, the will to fight, war aims and peace. Other matches play as before.
 * 103: (globe loop 127) World Crisis has neighbours and spies: envoys, aid, pacts and warnings move how states stand, which opens
 *     and closes their sky and bases; raids, satellites, tracing, influence, false launchers and counter-spies. Losses take less
 *     will, 'disarm' and 'coalition' ask for less. Other matches play as before.
 * 104: (globe loop 130) World Crisis is balanced for every chair: neighbours that host the enemy cost will, more where his troops
 *     stand guard, and build their bases again; troops hold the shore of a sea lane, mend bases and spot raids; raids cost will,
 *     batteries hardly any, influence moves more. The bots wait with their ships, choose aims by what they can reach and keep their
 *     troops off ground where nobody asked them. Other matches play as before.
 * 105: (review round 1) World Crisis is less even and busier: neighbours start a little differently in every match, some would
 *     rather mediate, and all come with questions of money and goodwill; an alert for the batteries about one place, enemies that
 *     are marked for the missiles; an aim can be changed after three minutes; no orders beyond the limit on units. The bots spread
 *     their strikes, save up for a carrier, change an aim that is stuck, and do not give up for the people on their side. Air
 *     defence stops more. Other matches play as before.
 * 106: (review round 2) In a World Crisis ships hold the strait and mines only close it; interceptors and repairs have money of
 *     their own, and an alert is free; the homeland sends more and more weapons, so the war grows; each side buys the weapons it
 *     fights with; neighbours keep their bases open longer; debts are paid out of the income; hardly anything stops a hypersonic
 *     missile. Other matches play as before.
 * 107: (end of review round 2) World Crisis is more even: a lost command centre and other bases of the own soil weigh less, lent ones
 *     more; the enemy's troops at a neighbour and his aims against Iran take less; and the homeland of Iran sends more missiles and drones.
 *     Other matches play as before.
 * 108: (review round 3) In a World Crisis warships come with the reserves, cost less and go home sooner when damaged; each chair has
 *     decisions that cost nothing and come again (OpSpec.everyTicks): calls, convoys, digging in, volunteers, listening, engineers; one
 *     friend of each side falls out with it in every match; an aim can be changed after 90 seconds; a coalition of the USA takes five
 *     neighbours; only a team on the ground guides a strike; crews report what shot at them. The bots gather their ships, leave an
 *     aim that stands still for one that counts, buy launchers for missiles in store and leave places alone where raids failed.
 *     Other matches play as before.
 * 109: (review round 3) The bots of the Special Forces leave a place where raids failed alone for 6 minutes at most.
 * 110: (review round 3) World Crisis: drones, cruise missiles and jets whose target is gone go on to the nearest other one their
 *     side knows there; destroyers hunt submarines and submarines large ships (UnitDefinition.hunts); the Navy listens for
 *     submarines (RUN_OP sonar); launchers come with the reserves of Iran. Other matches play as before.
 * 111: (loops 165-172) eight faults found by attacking the rules: a Naval Yard never shuts its own ships in; a unit does not
 *     choose a target by itself that is a long way round; a
 *     MOVE queued during an attack, a capture or boarding comes after it; a harvester sent
 *     to its refinery with part of a load delivers it; a repair
 *     power with nothing to mend is not spent; a refinery sells without the price of its harvester while that lives;
 *     a building may close off one or two empty tiles; ATTACK needs a target that
 *     the nation sees, or a building that it has seen.
 * 112: a unit goes for a target on the other element (a ship, for a tank) by the nearest tile it can fire from.
 * 113: (loop 276) searches for a way share a budget in tiles (PATH_TILES_PER_TICK), not only in number, and whoever looked for a
 *     tile to fire from gets his way there in the same tick: of a large group sent far the last set off up to a second later.
 * 114: (loop 285) FPV drones (MatchConfig.drones, src/engine/drones.ts). Matches without the setting play as before.
 * 115: in a war of three nations or more a wave of the computer marches past the others to where it forms up, and its aircraft fly
 *     there first; Ruthless buys two extra harvesters there, not four; on the world map China starts elsewhere in such a war and one ore
 *     field holds less (fieldsOf).
 */
export const SIM_VERSION = 115;

/** Simulation rate shared by server, engine and config (all *Ticks stats assume this). */
export const TICK_RATE_HZ = 20;
/** Longest chat line the relay accepts. */
export const CHAT_MAX_LENGTH = 200;
/** Per-connection limit shared by chat lines and map pings: at most CHAT_MAX_PER_WINDOW in any CHAT_WINDOW_MS. */
export const CHAT_WINDOW_MS = 5000;
export const CHAT_MAX_PER_WINDOW = 5;
/** Every client hashes its simulation state on ticks that are multiples of this and acks it. */
export const STATE_HASH_INTERVAL_TICKS = 100;
/** The relay discards acks older than this many ticks behind its broadcast frontier (clients do not send them). */
export const ACK_WINDOW_TICKS = 600;
/**
 * A resuming seat's submission at most this many ticks behind the room's next tick is live play, not
 * replay (playtest 11): the relay rejoins it to the lockstep at once (see Room.lateShift). Older ones
 * are moot, and the client does not send them (polish loop 63: a backlog stepped at up to 600 ticks a
 * second tripped the relay's inbound frame budget).
 */
export const RESUME_LATE_SLACK_TICKS = 20;
/**
 * Order of the per-section hashes in TickAckMsg.parts (lets a desync name what diverged).
 * 'derived' (M1.5) covers visibility (vis === 2 per nation) and the territory grid.
 * 'ai' (M2.5) digests the private state of the AI seats every client runs locally (LocalAIDriver).
 * It is the LAST part and present only in matches with explicit AI seats (MatchConfig.seats with
 * kind 'ai'); every other match (skirmish, human-only rooms) hashes the first SIM_HASH_PART_COUNT
 * parts exactly as before.
 */
export const STATE_HASH_PARTS = ['core', 'players', 'zones', 'entities', 'ore', 'diplomacy', 'derived', 'ai'] as const;
export type StateHashPart = (typeof STATE_HASH_PARTS)[number];
/** Parts every match hashes (all but the trailing 'ai'). */
export const SIM_HASH_PART_COUNT = STATE_HASH_PARTS.length - 1;
/** AI difficulty levels (engine profiles in src/engine/ai/AIController.ts AI_DIFFICULTIES). */
export const AI_DIFFICULTY_IDS = ['easy', 'medium', 'normal', 'hard'] as const;
export type AIDifficultyId = (typeof AI_DIFFICULTY_IDS)[number];
export function isAIDifficultyId(v: unknown): v is AIDifficultyId {
  return (AI_DIFFICULTY_IDS as readonly unknown[]).includes(v);
}
/** The least a match plans ahead; the relay takes more for far-away players, also during a match (inputDelayFor in server/relay.ts). */
export const DEFAULT_INPUT_DELAY_TICKS = 3;
/**
 * Max commands in one SUBMIT_COMMANDS. The server rejects larger submissions (it then records
 * an empty submission for that tick so the match cannot deadlock); clients must split
 * their pending commands across ticks.
 */
export const MAX_COMMANDS_PER_TICK = 64;
/**
 * Per-seat budget of one SUBMIT_COMMANDS besides the command count (polish loop 31): the total
 * length of all id lists (unitIds / structureIds / transportIds / sourceIds) and the serialized size
 * (JSON.stringify of the command list) of the commands. Without it one seat could fill every
 * peer's downlink with 64 KiB TICK frames at 20 Hz. The relay treats an over-budget submission
 * like a malformed one (the tick is recorded empty); clients split pending commands so they never
 * go over (LockstepLoop).
 */
export const MAX_COMMAND_IDS_PER_TICK = 512;
export const MAX_COMMAND_BYTES_PER_TICK = 8 * 1024;
/** Total id-list entries of one command (what MAX_COMMAND_IDS_PER_TICK counts). */
export function commandIdCount(c: object): number {
  const r = c as Record<string, unknown>;
  let n = 0;
  for (const k of ['unitIds', 'structureIds', 'transportIds', 'sourceIds']) {
    const v = r[k];
    if (Array.isArray(v)) n += v.length;
  }
  return n;
}

// ---------------------------------------------------------------------------
// Primitive identifiers
// ---------------------------------------------------------------------------

/** Opaque player id assigned by the server on connect. */
export type PlayerId = string;
/** Key into COUNTRIES in /src/config/countries.ts. Kept as string so config stays data-driven. */
export type CountryId = string;
/** Key into unit blueprints in /src/config/units.ts (or a country's exclusive units). */
export type UnitTypeId = string;
/** Key into structure blueprints in /src/config/structures.ts. */
export type StructureTypeId = string;
/** Starting bloc id (data in src/config; opaque to the sim). */
export type BlocId = string;
/**
 * 'open': everyone starts solo and alliances may change; 'blocs': nations start grouped by blocId
 * and alliances may change; 'locked': nations start grouped by blocId and alliances never change.
 */
export const DIPLOMACY_MODES = ['open', 'blocs', 'locked'] as const;
export type DiplomacyMode = (typeof DIPLOMACY_MODES)[number];
/**
 * Room diplomacy setting (backlog M2.4): 'off' (the default) is today's free-for-all: the start config
 * carries no diplomacy and no blocIds, and the relay drops diplomacy commands. Otherwise the mode is
 * copied into MatchConfig.diplomacy and each nation gets its blocId from src/config/blocs.ts.
 */
export const ROOM_DIPLOMACY_SETTINGS = ['off', ...DIPLOMACY_MODES] as const;
export type RoomDiplomacy = (typeof ROOM_DIPLOMACY_SETTINGS)[number];
/** The partner value meaning DOMESTIC_GRANT ("Domestic Supply Chains", src/config/blocs.ts). */
export const DOMESTIC_PARTNER = 'domestic';
/**
 * A nation's partner (design (e), backlog M2.9): a country with a partner grant (PARTNER_GRANTS in
 * src/config/countries.ts) or DOMESTIC_PARTNER. Its grant is merged into the nation's tech tree as a
 * third passive (getCountryTechTree).
 */
export type PartnerId = CountryId | typeof DOMESTIC_PARTNER;
/**
 * Room partner setting (backlog M2.9): 'off' (the default, today's play: the start config carries no
 * partnerIds) or 'bonus' (each nation's President may SELECT_PARTNER; unpicked nations, AI nations
 * included, get DOMESTIC_PARTNER).
 */
export const PARTNER_MODES = ['off', 'bonus'] as const;
export type PartnerMode = (typeof PARTNER_MODES)[number];
/** A theatre of World Crisis (src/config/theatre). 'proving' is the small test field, never offered to players. */
export const THEATRE_IDS = ['gulf', 'proving'] as const;
export type TheatreId = (typeof THEATRE_IDS)[number];
/** Deterministic entity id allocated by the simulation (integer). */
export type EntityId = number;
/** Simulation tick (integer, starts at 0). */
export type Tick = number;

/** Integer grid tile coordinate. Never fractional. */
export interface TilePos {
  x: number;
  y: number;
}

// ---------------------------------------------------------------------------
// Deterministic game commands
// ---------------------------------------------------------------------------

export const COMMAND_TYPES = [
  'MOVE',
  'BUILD_UNIT',
  'BUILD_STRUCTURE',
  'ATTACK',
  'SET_RALLY',
  'REPAIR',
  'SELL',
  'LOAD',
  'UNLOAD',
  'USE_POWER',
  'PROPOSE_ALLIANCE',
  'RESPOND_ALLIANCE',
  'CANCEL_PROPOSAL',
  'VETO_PROPOSAL',
  'LEAVE_ALLIANCE',
  'ASSIGN_ROLE',
  'CLAIM_VACANT_ROLE',
  'CANCEL_QUEUE_ITEM',
  'STOP',
  'DRIVE',
  'FIRE_AT',
  'RELEASE_UNIT',
  'USE_ABILITY',
  'SEAT_LEFT',
  'SEAT_JOINED',
  'RELEASE_ROLE',
  'PRESENT',
  'ASK_CHAIR',
  'SET_BUDGET',
  'GRANT_FUNDS',
  'SET_PRIORITY',
  'BUY',
  'LAUNCH',
  'LAY_MINES',
  'SET_FIRE_POLICY',
  'SET_AIM',
  'OFFER_PEACE',
  'ANSWER_PEACE',
  'ASK_STATE',
  'TRADE_PACT',
  'SEND_AID',
  'RUN_OP',
  'ACCEPT_DEAL',
] as const;
export type CommandType = (typeof COMMAND_TYPES)[number];

/**
 * Sender id the relay uses for commands it injects itself (design (b) step 0). Never a seat or
 * nation id: the sim rejects seats with this id, and accepts only RELAY_COMMAND_TYPES from it.
 */
export const RELAY_SEAT_ID = '#relay';
/** Commands only the relay may issue (as RELAY_SEAT_ID). Relays reject them from clients. */
export const RELAY_COMMAND_TYPES = ['SEAT_LEFT', 'SEAT_JOINED'] as const satisfies readonly CommandType[];
export type RelayCommandType = (typeof RELAY_COMMAND_TYPES)[number];
/**
 * Diplomacy commands (design (b)). The relay drops them in rooms whose diplomacy setting is 'off'
 * (today's free-for-all), so no client can form alliances there.
 */
export const DIPLOMACY_COMMAND_TYPES = [
  'PROPOSE_ALLIANCE',
  'RESPOND_ALLIANCE',
  'CANCEL_PROPOSAL',
  'VETO_PROPOSAL',
  'LEAVE_ALLIANCE',
] as const satisfies readonly CommandType[];

interface CommandBase<T extends CommandType> {
  type: T;
  /**
   * Issuing SEAT id (design (a)); a nation id for implicit seats (configs without `seats`).
   * Server overwrites this with the socket's real id; RELAY_SEAT_ID for relay-injected commands.
   */
  playerId: PlayerId;
  /** Tick this command executes on. Server overwrites with the submission tick. */
  tick: Tick;
  /** Per-player monotonically increasing sequence number, used for stable ordering. */
  seq: number;
}

export interface MoveCommand extends CommandBase<'MOVE'> {
  unitIds: EntityId[];
  target: TilePos;
  /** Append to existing waypoints instead of replacing (shift-click). */
  queue?: boolean;
  /** Attack-move: armed units engage hostiles they meet on the way, then continue. */
  attackMove?: boolean;
}

export interface BuildUnitCommand extends CommandBase<'BUILD_UNIT'> {
  /** Production structure (barracks, war factory, ...). */
  producerId: EntityId;
  unitTypeId: UnitTypeId;
  /** Integer >= 1. Defaults to 1. */
  count?: number;
}

export interface BuildStructureCommand extends CommandBase<'BUILD_STRUCTURE'> {
  structureTypeId: StructureTypeId;
  /** Top-left anchor tile of the footprint. */
  position: TilePos;
}

export interface AttackCommand extends CommandBase<'ATTACK'> {
  unitIds: EntityId[];
  targetId: EntityId;
}

/**
 * Set (or clear with target: null) the rally point of the player's own production
 * structures (barracks, war factory, airfield). Newly produced units move there.
 */
export interface SetRallyCommand extends CommandBase<'SET_RALLY'> {
  structureIds: EntityId[];
  target: TilePos | null;
}

/** Start (enabled: true) or stop repairing own damaged structures; repair costs credits over time. */
export interface RepairCommand extends CommandBase<'REPAIR'> {
  structureIds: EntityId[];
  enabled: boolean;
}

/**
 * Remove one `unitTypeId` item from the production queue of own structure `producerId` (0 = the
 * item in progress). Allowed to the seat that queued the item, or to the Premier / President. A
 * paid item in progress is refunded in full; unpaid items cost nothing. The item is resolved when
 * the command runs (inputDelayTicks after it was issued): `index` is used only while it still holds
 * `unitTypeId`, otherwise the last item of that type this seat may cancel goes; none -> no-op.
 * Without `unitTypeId` (legacy scripts) `index` is taken as is.
 */
export interface CancelQueueItemCommand extends CommandBase<'CANCEL_QUEUE_ITEM'> {
  producerId: EntityId;
  index: number;
  unitTypeId?: string;
}

/** Sell an own structure for a partial refund (cancel with full refund while under construction). */
export interface SellCommand extends CommandBase<'SELL'> {
  structureId: EntityId;
}

/** Ground units board an own transport (they walk to it; it should wait at the shore). */
export interface LoadCommand extends CommandBase<'LOAD'> {
  unitIds: EntityId[];
  transportId: EntityId;
}

/**
 * Units drop their current order (move, attack, chase, attack-move, waypoints) and hold where they
 * stand (SIM_VERSION 23). Harvesters keep their harvest assignment.
 */
export interface StopCommand extends CommandBase<'STOP'> {
  unitIds: EntityId[];
}

// --- Direct control (SIM_VERSION 77). One unit per seat; the seat needs the unit's duty, as for MOVE. ---

/**
 * Take the controls of own unit `unitId` (releasing the unit the seat drove before) and hold this input
 * until the next DRIVE or a release. A unit another seat drives is refused. Driven units ignore every
 * group order, except a LOAD by their driver that names only them (they board and are released).
 */
export interface DriveCommand extends CommandBase<'DRIVE'> {
  unitId: EntityId;
  /** 0..255 clockwise from east (64 = south); null = keep the current heading. */
  heading: number | null;
  /** 1 = forward, -1 = reverse at half speed, 0 = stand. */
  throttle: -1 | 0 | 1;
}

/**
 * Hold (or with aim null let go) the trigger of `unitId`; an aim takes the controls like DRIVE. The unit
 * fires whenever its weapon is ready:
 * - at an entity id: that hostile, while it is in range and visible (the unit never walks to it);
 * - at a point { x, y } in SUBTILES: the visible hostile in range nearest the line from the unit towards
 *   it, else the point itself (at most the weapon's range away; splash weapons do their splash there).
 */
export interface FireAtCommand extends CommandBase<'FIRE_AT'> {
  unitId: EntityId;
  aim: { x: number; y: number } | EntityId | null;
}

/** Leave the controls: the unit guards where it stands (a harvester goes back to harvesting). */
export interface ReleaseUnitCommand extends CommandBase<'RELEASE_UNIT'> {
  unitId: EntityId;
}

/** Use the ability of `unitId` (src/config/driving.ts), taking the controls like DRIVE. Ignored while it is not ready. */
export interface UseAbilityCommand extends CommandBase<'USE_ABILITY'> {
  unitId: EntityId;
}

/** Transports drop all passengers onto land next to them (only when touching the shore). */
export interface UnloadCommand extends CommandBase<'UNLOAD'> {
  transportIds: EntityId[];
}

/** Fire a ready support power or the country superweapon (by its id) at a tile. */
export interface UsePowerCommand extends CommandBase<'USE_POWER'> {
  powerId: string;
  target: TilePos;
}

// --- Diplomacy (design (b)). Ignored in 'locked' matches. Targets are nation (player) ids. ---

/**
 * Propose an alliance to nation `to` (or, if `to` is in a group, to that group's lead). Exactly one
 * side must be solo. A live proposal from the other side makes this an acceptance (crossed propose).
 */
export interface ProposeAllianceCommand extends CommandBase<'PROPOSE_ALLIANCE'> {
  to: PlayerId;
}

/** Accept or decline the live proposal from nation `from` to the issuer. Declining sets a pair cooldown. */
export interface RespondAllianceCommand extends CommandBase<'RESPOND_ALLIANCE'> {
  from: PlayerId;
  accept: boolean;
}

/** Withdraw the issuer's own live proposal to `to` (short pair cooldown). */
export interface CancelProposalCommand extends CommandBase<'CANCEL_PROPOSAL'> {
  to: PlayerId;
}

/** Any member of a group cancels a live proposal between its lead and `to` (either direction). */
export interface VetoProposalCommand extends CommandBase<'VETO_PROPOSAL'> {
  to: PlayerId;
}

/** Start the leave notice; the issuer becomes solo when it ends. */
export type LeaveAllianceCommand = CommandBase<'LEAVE_ALLIANCE'>;

/**
 * President only (never from an AI seat): move the single role bit `role` to `seat`, an active seat
 * of the issuer's nation (giving away PRES is allowed). Applied through reduceRoles (shared/roles.ts).
 */
export interface AssignRoleCommand extends CommandBase<'ASSIGN_ROLE'> {
  seat: PlayerId;
  role: number;
}

/**
 * Any active seat of the nation: take the single role bit `role` when its holder is inactive or has
 * issued no command for VACANT_ROLE_IDLE ticks. Applied through reduceRoles (shared/roles.ts).
 */
export interface ClaimVacantRoleCommand extends CommandBase<'CLAIM_VACANT_ROLE'> {
  role: number;
}

/**
 * Relay only (playerId === RELAY_SEAT_ID): seat `seat` left the match and becomes inactive. Applied
 * even when its nation is defeated. Dropped from any other sender.
 */
export interface SeatLeftCommand extends CommandBase<'SEAT_LEFT'> {
  seat: PlayerId;
  /**
   * True when the seat left on purpose (LEAVE_ROOM), not by a disconnect timeout (SIM_VERSION 17).
   * If it was its nation's last active seat, the nation surrenders at once (defeated this tick)
   * instead of waiting out ABANDON_GRACE.
   */
  surrender?: boolean;
}

// --- World Crisis (MatchConfig.theatre; docs/theatre-design.md, section 14). No effect in any other match. ---

/**
 * Relay only: a person sits down on the inactive seat `seat` of a running match, with those of `roles` that the bot holds
 * now, or another chair when it holds none of them (reduceRoles).
 */
export interface SeatJoinedCommand extends CommandBase<'SEAT_JOINED'> {
  seat: PlayerId;
  name: string;
  roles: number;
}
/** Give one chair of the issuer back to the bot. */
export interface ReleaseRoleCommand extends CommandBase<'RELEASE_ROLE'> {
  role: number;
}
/** "I am still here": keeps the issuer's chairs from passing to the bot (VACANT_ROLE_IDLE). */
export type PresentCommand = CommandBase<'PRESENT'>;
/** Ask the holder of `chair`, person or bot, for something at a place. */
export interface AskChairCommand extends CommandBase<'ASK_CHAIR'> {
  chair: number;
  ask: AskId;
  target: TilePos;
}
/** Percent of the income for defence, ground, navy, air, special, intel; together at most 100, the rest goes to the treasury. */
export interface SetBudgetCommand extends CommandBase<'SET_BUDGET'> {
  shares: number[];
}
export interface GrantFundsCommand extends CommandBase<'GRANT_FUNDS'> {
  chair: number;
  amount: number;
}
/** Whose production runs faster: Ground, Navy, Air, or 0 for nobody's. */
export interface SetPriorityCommand extends CommandBase<'SET_PRIORITY'> {
  chair: number;
}
export interface BuyCommand extends CommandBase<'BUY'> {
  item: StockId;
  count: number;
}
export interface LaunchCommand extends CommandBase<'LAUNCH'> {
  sourceIds: EntityId[];
  weapon: FlightKind;
  count: number;
  target: TilePos;
  targetId?: EntityId;
  via?: TilePos;
  /** Arrive together with this own flight. */
  withId?: number;
}
export interface LayMinesCommand extends CommandBase<'LAY_MINES'> {
  unitIds: EntityId[];
  target: TilePos;
}
export interface SetFirePolicyCommand extends CommandBase<'SET_FIRE_POLICY'> {
  policy: FirePolicy;
}
export interface SetAimCommand extends CommandBase<'SET_AIM'> {
  aim: AimId;
}
export interface OfferPeaceCommand extends CommandBase<'OFFER_PEACE'> {
  terms: PeaceTerms;
}
export interface AnswerPeaceCommand extends CommandBase<'ANSWER_PEACE'> {
  accept: boolean;
}
export interface AskStateCommand extends CommandBase<'ASK_STATE'> {
  stateId: string;
  act: StateAct;
}
export interface TradePactCommand extends CommandBase<'TRADE_PACT'> {
  stateId: string;
  on: boolean;
}
export interface SendAidCommand extends CommandBase<'SEND_AID'> {
  stateId: string;
  tier: number;
}
export interface RunOpCommand extends CommandBase<'RUN_OP'> {
  op: OpId;
  stateId?: string;
  targetId?: EntityId;
  target?: TilePos;
}
/** World Crisis: yes to what a neighbour asks (TheatreView.deals). */
export interface AcceptDealCommand extends CommandBase<'ACCEPT_DEAL'> {
  dealId: number;
}
export type TheatreCommand =
  | SeatJoinedCommand
  | ReleaseRoleCommand
  | PresentCommand
  | AskChairCommand
  | SetBudgetCommand
  | GrantFundsCommand
  | SetPriorityCommand
  | BuyCommand
  | LaunchCommand
  | AcceptDealCommand
  | LayMinesCommand
  | SetFirePolicyCommand
  | SetAimCommand
  | OfferPeaceCommand
  | AnswerPeaceCommand
  | AskStateCommand
  | TradePactCommand
  | SendAidCommand
  | RunOpCommand;

export type GameCommand =
  | TheatreCommand
  | MoveCommand
  | BuildUnitCommand
  | BuildStructureCommand
  | AttackCommand
  | SetRallyCommand
  | RepairCommand
  | SellCommand
  | LoadCommand
  | UnloadCommand
  | UsePowerCommand
  | ProposeAllianceCommand
  | RespondAllianceCommand
  | CancelProposalCommand
  | VetoProposalCommand
  | LeaveAllianceCommand
  | AssignRoleCommand
  | ClaimVacantRoleCommand
  | CancelQueueItemCommand
  | StopCommand
  | DriveCommand
  | FireAtCommand
  | ReleaseUnitCommand
  | UseAbilityCommand
  | SeatLeftCommand;

/** What a client submits: server fills in playerId and tick. */
export type GameCommandInput = DistributiveOmit<GameCommand, 'playerId' | 'tick'>;

// ---------------------------------------------------------------------------
// Lobby state
// ---------------------------------------------------------------------------

export type LobbyPhase = 'waiting' | 'in_game' | 'finished';

export interface RoomSettings {
  /** Human seats the room admits (1..8, at most the map's spawns times maxSeatsPerNation). */
  maxPlayers: number;
  /**
   * Seats one nation may hold (backlog M2.6), 1..MAX_SEATS_PER_NATION (src/shared/roles.ts), default 4.
   * A nation's seats share its spawn and split its roles (LobbyPlayer.roles).
   */
  maxSeatsPerNation: number;
  /** Map id from src/config/maps/catalog.ts ('random' = procedural skirmish map). */
  mapId: string;
  /** Diplomacy for the match (default 'off' = today's free-for-all; see RoomDiplomacy). */
  diplomacy: RoomDiplomacy;
  /**
   * AI-controlled nations (backlog M2.5), in the order they take the lowest spawn slots left free by
   * the human nations at start. Each is a playable country no human seat has joined; humans plus AI
   * nations never exceed the map's spawns. Every client runs these seats locally (LocalAIDriver).
   */
  aiNations: AINationSetting[];
  /** Partner grants (backlog M2.9; default 'off' = today's play; see PartnerMode). */
  partnerMode: PartnerMode;
  /** Events on the map: supply drops, a satellite, convoys (default on; MatchConfig.mapEvents). */
  mapEvents: boolean;
  /**
   * Listed in the public open-match list (docs/player-flows.md D5): opt-in by the host. Default false
   * for CREATE_ROOM, true for QUICK_PLAY rooms. Listings never carry the room code (an opaque listingId).
   */
  listed: boolean;
  /** Made by QUICK_PLAY (read-only: UPDATE_SETTINGS ignores it). Clients show the quick-play layout. */
  quickPlay: boolean;
  /** A room for World Crisis: its map, sides, seats and rules follow from the theatre (matchConfigFor). null = an ordinary battle. */
  theatre: TheatreId | null;
}

export interface AINationSetting {
  countryId: CountryId;
  difficulty: AIDifficultyId;
}

export interface LobbyPlayer {
  id: PlayerId;
  /**
   * The person, for muting: in a World Crisis a seat goes from one to another, and one who leaves and comes back gets another
   * seat, but keeps this.
   */
  person: string;
  name: string;
  /** The joined nation's spawn slot (0-based); -1 while the seat has joined no nation. */
  slot: number;
  /**
   * The nation this seat joined (SELECT_COUNTRY = "join the nation of this country"; the nation's id is
   * nationIdOf(countryId)). Null until the seat joins one.
   */
  countryId: CountryId | null;
  /**
   * Roles this seat claimed with CLAIM_ROLES (src/shared/roles.ts bitmask; 0 = no claim). Claims are
   * disjoint within a nation and reset when the seat leaves or switches nation (backlog M2.6).
   */
  claimedRoles: number;
  /**
   * Effective roles (effectiveRoles over the nation's claims in join order): what this seat will hold
   * at start. Every role of a nation has exactly one holder. 0 while the seat has joined no nation.
   */
  roles: number;
  /** Join order within the nation (0 = first seat, who may LOCK_NATION); -1 without a nation. */
  order: number;
  ready: boolean;
  isHost: boolean;
  connected: boolean;
  /** Round-trip time to the relay in ms as last reported by the client (null = unknown). */
  pingMs: number | null;
}

export interface LobbyState {
  /** Room code; also used as the match id in /play/[matchId]. */
  matchId: string;
  /** Least nations (human + AI) the relay starts a match with (its MIN_PLAYERS; docs/player-flows.md D15). */
  minNations: number;
  hostId: PlayerId;
  phase: LobbyPhase;
  settings: RoomSettings;
  players: LobbyPlayer[];
  /**
   * Starting-bloc preview (backlog M2.4), null unless diplomacy is 'blocs' or 'locked'. Uses the
   * sim's rule: in slot order a nation joins its bloc's group while the group is below `cap`;
   * otherwise (the highest-slot excess members) it starts solo.
   */
  blocPreview: BlocPreview | null;
  /**
   * Nations whose first seat closed them to new seats (LOCK_NATION, backlog M2.6). Only locked nations
   * are listed; the lock ends when the nation's last seat leaves.
   */
  nationLocked: Partial<Record<CountryId, boolean>>;
  /**
   * Partner picks (SELECT_PARTNER, backlog M2.9) by nation. Only nations whose President picked are
   * listed; any other nation gets DOMESTIC_PARTNER at start when partnerMode is 'bonus'. A pick ends
   * when the nation's last seat leaves. Ignored (and cleared) while partnerMode is 'off'.
   */
  partners: Partial<Record<CountryId, PartnerId>>;
  /**
   * The room's own listing id while it is listed (polish loop 69), so a member's Matches page shows
   * that card as 'Your briefing' instead of a stranger's room with Join. Members already hold the code.
   * Absent or null while unlisted.
   */
  listingId?: string | null;
}

export interface BlocPreview {
  /** Alliance size cap: (nations + 1) >> 1, as the sim computes maxAllianceSize. */
  cap: number;
  /** Joined nations by slot with their starting bloc (null = none). */
  nations: Array<{ countryId: CountryId; slot: number; blocId: BlocId | null }>;
  /** Nations that have a bloc but start solo because the bloc is over the cap, in slot order. */
  solo: CountryId[];
}

/** A goal that wins the match for one nation and its allies, besides defeating every rival (src/engine/objective.ts). */
export type MatchObjective = { nationId: PlayerId } & (
  | { kind: 'survive'; ticks: number }
  /** The nation and its allies hold at least `count` such buildings, no hostile unit beside them, for `ticks` in all. */
  | { kind: 'hold'; structureId: string; count: number; ticks: number }
  /** No hostile nation has a building of this role left. */
  | { kind: 'destroy'; role: 'construction' }
);

/** Final, immutable setup every client needs to start an identical simulation. */
export interface MatchConfig {
  matchId: string;
  /** Seed for the deterministic PRNG (uint32). */
  matchSeed: number;
  tickRateHz: number;
  /** Commands are scheduled this many ticks in the future to hide latency; fixed at the start, from the pings then. */
  inputDelayTicks: number;
  /** Map id from src/config/maps/catalog.ts ('random' = procedural from matchSeed). */
  mapId: string;
  /**
   * Nations, sorted by slot. `blocId` is the nation's starting bloc (an opaque id; the sim never
   * reads BLOCS): with diplomacy 'blocs' or 'locked', nations sharing a blocId start allied (up to
   * the alliance size cap, in slot order). Absent, null or '' = no bloc (starts solo).
   */
  players: Array<
    Pick<LobbyPlayer, 'id' | 'name' | 'slot'> & {
      countryId: CountryId;
      blocId?: BlocId | null;
      /**
       * Partner grant merged into the nation's tech tree (backlog M2.9): a country with a grant or
       * DOMESTIC_PARTNER. Absent, null or unknown = no grant (today's tree, byte-identical). The sim
       * never checks eligibility (the relay does; it never reads partnerMode or BLOCS).
       */
      partnerId?: PartnerId | null;
      /** 'ai' = an AI nation (online: its seat in `seats` has kind 'ai'); absent = 'human'. */
      control?: 'human' | 'ai';
      /** Difficulty of an AI nation's controller (default 'normal'). */
      aiDifficulty?: AIDifficultyId;
    }
  >;
  /** Diplomacy mode (default 'open': everyone starts solo, as in today's free-for-all; alliances may form). */
  diplomacy?: DiplomacyMode;
  /** Events on the map (src/config/mapEvents.ts). Absent = none, as in every match before SIM_VERSION 81. */
  mapEvents?: boolean;
  /** Every nation has the Airlift (src/engine/airlift.ts). Absent = no, as in every match before SIM_VERSION 83. */
  airlift?: boolean;
  /** AI nations raid each enemy early (src/config/ai.ts, raidUnits). Absent = no, as in every match before SIM_VERSION 84. */
  raids?: boolean;
  /**
   * The war at sea: every nation's ships are cheaper and stronger (FLEET_MODIFIERS), and AI nations build them where
   * the sea matters (src/config/ai.ts, AI_NAVAL_MAPS). Absent = no, as in every match before SIM_VERSION 86.
   */
  navies?: boolean;
  /**
   * The steadier war: harvesters dig more slowly (STEADY_HARVEST_INTERVAL_TICKS), so income is about what the factories
   * can spend, and AI levels follow STEADY_AI_DIFFICULTIES. Absent = no, as in every match before SIM_VERSION 88.
   */
  steadyWar?: boolean;
  /**
   * Longer guns (LONG_GUNS): every weapon reaches a tile further, and a player who aims a straight-firing gun by hand
   * hits further still, with less effect (aimedPct). Absent = no, as in every match before SIM_VERSION 89.
   */
  longGuns?: boolean;
  /** Ground units and ships keep apart (src/engine/spacing.ts). Absent = no, as in every match before SIM_VERSION 90. */
  spacing?: boolean;
  /**
   * Ore that lasts: HOME_ORE_LASTING units near every start, dug every LASTING_HARVEST_INTERVAL_TICKS, and AI levels that
   * follow LASTING_AI_DIFFICULTIES. Absent = no, as in every match before SIM_VERSION 91.
   */
  lastingOre?: boolean;
  /**
   * Bigger fights (src/config/bigFights.ts): more and tougher units, fire split between targets, distance kept, front armour,
   * and AI levels that follow BIG_AI_DIFFICULTIES. Absent = no, as in every match before SIM_VERSION 93.
   */
  bigFights?: boolean;
  /**
   * The final rules (src/config/finalRules.ts): gunners need time to find a driver's range, a driven unit is quick on the road,
   * and AI levels follow FINAL_AI_DIFFICULTIES. Absent = no, as in every match before SIM_VERSION 96.
   */
  finalRules?: boolean;
  /** Every nation builds its own weapons (ARSENALS in src/config/arsenal). Absent = the common ones, as in every match before loop 276. */
  nativeArms?: boolean;
  /** FPV drones, their teams and what stops them (src/config/arsenal/drones.ts, src/engine/drones.ts). Absent = none, as in every match before SIM_VERSION 114. */
  drones?: boolean;
  /**
   * World Crisis in this theatre (docs/theatre-design.md); such a config comes from matchConfigFor (src/config/theatre/match.ts).
   * Absent = none of its rules apply, as in every match before SIM_VERSION 101.
   */
  theatre?: TheatreId;
  /** A goal that wins besides defeating every rival. Absent = none, as in every match before SIM_VERSION 87. */
  objective?: MatchObjective;
  /**
   * Seats (design (a)): who may issue commands for which nation. Validated identically by every sim
   * (invalid entries are dropped, see Simulation). Every nation left without a valid seat gets an
   * implicit seat {id: nationId, roles: ALL_ROLES, order: 0}; absent = all implicit (today's behaviour).
   */
  seats?: MatchSeat[];
  /**
   * SIM_CONTENT_HASH (src/shared/contentHash.ts) every peer in the room was verified to share
   * (relay matches only clients with the same hash). A client refuses a START_MATCH whose hash
   * differs from its own. Absent in local skirmish (single build). The sim never reads it.
   */
  contentHash?: string;
}

export type SeatKind = 'human' | 'ai';

/** One human socket or AI controller commanding (part of) a nation. */
export interface MatchSeat {
  /** Unique across seats and nations; not '' and not RELAY_SEAT_ID. Commands carry it as playerId. */
  id: PlayerId;
  name: string;
  /** The nation (MatchConfig.players[].id) this seat commands. */
  nationId: PlayerId;
  /** Role bitmask of the match's role set (src/shared/roles.ts roleSetOf). A nation's seats must partition the set's roles. */
  roles: number;
  /** Join order within the nation (integer >= 0; ties broken by id). */
  order: number;
  kind: SeatKind;
  /** World Crisis: nobody sits here yet. The seat starts inactive and without roles; SEAT_JOINED fills it. */
  vacant?: true;
}

/** Online nation id of a country's nation (design (a)); skirmish keeps 'human' / 'ai-N'. */
export function nationIdOf(countryId: CountryId): PlayerId {
  return `n-${countryId}`;
}

/** Seat id of an online AI nation's controller (never a relay-issued id, never a nation id). */
export function aiSeatIdOf(countryId: CountryId): PlayerId {
  return `ai-${countryId}`;
}

/**
 * TickAckMsg.parts length for a match: SIM_HASH_PART_COUNT, plus the trailing 'ai' part when the
 * config declares AI seats (the sim appends it exactly then; see Simulation.stateHashParts).
 */
export function hashPartCount(config: Pick<MatchConfig, 'seats'>): number {
  return config.seats?.some((s) => s?.kind === 'ai') ? STATE_HASH_PARTS.length : SIM_HASH_PART_COUNT;
}

/**
 * The nation a seat commands: its MatchConfig.seats entry's nationId, else the id itself (implicit
 * seats, i.e. skirmish and configs without `seats`, where the seat id is the nation id).
 */
export function nationOfSeat(config: Pick<MatchConfig, 'seats'>, seatId: PlayerId): PlayerId {
  return config.seats?.find((s) => s.id === seatId)?.nationId ?? seatId;
}

// ---------------------------------------------------------------------------
// Client -> Server messages
// ---------------------------------------------------------------------------

export interface CreateRoomMsg {
  type: 'CREATE_ROOM';
  protocolVersion: number;
  /** The client's SIM_CONTENT_HASH; the room only admits clients with the same hash. */
  contentHash: string;
  name: string;
  settings?: Partial<RoomSettings>;
  /**
   * Reopen a room lost to a relay restart under its old code (its guests still hold it). The relay
   * honours it only when no room or finished match has that code; otherwise the room gets a new one.
   */
  reopen?: string;
}

/** Where somebody who joins a World Crisis wants to sit; ignored for any other room. Absent or taken: the relay chooses. */
export interface SeatWish {
  countryId?: CountryId;
  /** One chair bit. */
  chair?: number;
}

export interface JoinRoomMsg extends SeatWish {
  type: 'JOIN_ROOM';
  protocolVersion: number;
  /** Must equal the room's content hash (else VERSION_MISMATCH). */
  contentHash: string;
  matchId: string;
  name: string;
}

export interface LeaveRoomMsg {
  type: 'LEAVE_ROOM';
}

/** Host only, lobby phase only. */
export interface UpdateSettingsMsg {
  type: 'UPDATE_SETTINGS';
  settings: Partial<RoomSettings>;
}

/**
 * Join the nation of `countryId` (a playable country), or leave the current nation with null.
 * Switching leaves the old nation first. The first seat of a nation takes the lowest free spawn slot;
 * the last seat to leave frees it. A nation holds up to RoomSettings.maxSeatsPerNation seats (M2.6);
 * joining resets the seat's role claim. Errors: UNKNOWN_COUNTRY, NOT_PLAYABLE, NATION_FULL, NATION_LOCKED,
 * NO_SPAWN.
 */
export interface SelectCountryMsg {
  type: 'SELECT_COUNTRY';
  countryId: CountryId | null;
}

/**
 * Host only, lobby phase only (backlog M2.4): reassign the joined nations' spawn slots. `order` lists
 * every joined nation's countryId exactly once; the slots currently in use are handed out in that
 * order (lowest slot first). Seats whose slot changed are unreadied. Errors: NOT_HOST, WRONG_PHASE,
 * BAD_MESSAGE (not a permutation of the joined nations).
 */
export interface ReorderSlotsMsg {
  type: 'REORDER_SLOTS';
  order: CountryId[];
}

/**
 * Claim roles in the seat's nation (backlog M2.6): `roles` is a role bitmask (0 = drop the claim).
 * Lobby only, while not ready and in a nation. It must be disjoint from the other seats' claims
 * (else ROLE_TAKEN), hold at most maxClaimable(seats in the nation) roles and leave at least one
 * unclaimed role for every other seat without a claim (else ROLE_LIMIT; anti-hoarding). Seats whose
 * effective roles change are unreadied.
 */
export interface ClaimRolesMsg {
  type: 'CLAIM_ROLES';
  roles: number;
}

/**
 * Pick the seat's nation's partner (backlog M2.9): a country with a partner grant eligible for the
 * nation (eligiblePartners in src/config/blocs.ts), DOMESTIC_PARTNER, or null to drop the pick (the
 * default, DOMESTIC_PARTNER, then applies). Lobby only, only while partnerMode is 'bonus', and only
 * the nation's effective President (LobbyPlayer.roles) may send it, while not ready. Partners are
 * non-exclusive: several nations may pick the same one. A changed pick unreadies the nation's seats.
 * Errors: WRONG_PHASE, NOT_READY (no nation), FORBIDDEN_ROLE (not the President), BAD_MESSAGE,
 * PARTNER_INELIGIBLE (partners off, not a partner, or not eligible for this nation).
 */
export interface SelectPartnerMsg {
  type: 'SELECT_PARTNER';
  partnerId: PartnerId | null;
}

/**
 * Close (or reopen) the seat's nation to new seats (backlog M2.6). Only the nation's first seat
 * (order 0) may send it, in the lobby. Joining a locked nation fails with NATION_LOCKED.
 */
export interface LockNationMsg {
  type: 'LOCK_NATION';
  locked: boolean;
}

/**
 * Host only, lobby only (backlog M2.6): remove seat `seat` from the room. The kicked socket gets
 * ERROR KICKED and may not rejoin that room. In a running World Crisis anybody may send it: the host's word counts at once for
 * his own side and for a line that keeps breaking off, anybody else's is a vote (server/crisis.ts). In a room that strangers could
 * find, a side of three or more people wants a second voice of its own.
 */
export interface KickMsg {
  type: 'KICK';
  seat: PlayerId;
}

/** Match starts automatically once every player is ready. */
export interface SetReadyMsg {
  type: 'SET_READY';
  ready: boolean;
}

/** One per client per tick (see lockstep contract). */
export interface SubmitCommandsMsg {
  type: 'SUBMIT_COMMANDS';
  tick: Tick;
  commands: GameCommandInput[];
}

/** Sent after simulating a tick; lets the server detect desyncs. */
/**
 * "Continue without them": a playing seat stops waiting for the waited-on seats that are silent (a
 * frozen tab) or already dropped and inside their reconnect grace. Accepted once the room has been
 * blocked on `tick` for STOP_WAITING_AFTER_MS; those seats are released at once (parked: a REJOIN can
 * still take a seat back while the battle goes on). Seats still replaying a REJOIN are left alone.
 */
export interface StopWaitingMsg {
  type: 'STOP_WAITING';
  /** The tick the sender is held on (a stale request for an earlier block is ignored). */
  tick: Tick;
}

/** How long a match must be held on one tick before a player may continue without the waited-on seats. */
export const STOP_WAITING_AFTER_MS = 10_000;
/**
 * How long a match must be held on a seat still replaying a REJOIN (a page reload) before the others
 * may continue without it (polish loop 39). It keeps its socket and rejoins the lockstep once it has
 * caught up and submits a tick not yet broadcast.
 */
export const CATCH_UP_STOP_WAITING_AFTER_MS = 30_000;

export interface TickAckMsg {
  type: 'TICK_ACK';
  tick: Tick;
  /** Hash of simulation state after `tick` (uint32). */
  checksum: number;
  /** Per-section uint32 hashes in STATE_HASH_PARTS order (hashPartCount(config) of them). */
  parts?: number[];
}

export interface PingMsg {
  type: 'PING';
  clientTime: number;
  /** The client's latest measured round trip (ms), shown to the room. */
  rttMs?: number;
  /**
   * While replaying a REJOIN (a page reload): the last tick its rebuilt sim has stepped. The relay
   * keeps a seat whose replay moves on from being stall-dropped (playtest 8, slow devices).
   */
  replayedTick?: number;
}

/**
 * Chat channel (M2.8). 'all' (the default): everyone in the room. 'nation': the seats of the sender's
 * nation. `{to}`: a direct message to every seat of nation `to` (a countryId), plus the sender's own
 * nation's seats (used for diplomacy). 'nation' and `{to}` need the sender to be in a nation.
 * World Crisis only: `{chair}` is whoever holds that chair of the own side, plus the sender; 'presidents' is the holders of
 * both President chairs, and only a President may write there.
 */
export type ChatChannel = 'all' | 'nation' | { to: CountryId } | { chair: number } | 'presidents';

/** Room chat line (trimmed to CHAT_MAX_LENGTH, rate limited by the server). */
export interface ChatSendMsg {
  type: 'CHAT';
  text: string;
  /** Absent = 'all'; in World Crisis 'nation'. */
  channel?: ChatChannel;
  /** A ready phrase (src/shared/talk.ts): the relay ignores `text` and fills in its words. */
  quick?: QuickId;
}

/** What a mark on the map means. */
export const MAP_MARKS = ['look', 'attack', 'defend', 'danger', 'land'] as const;
export type MapMark = (typeof MAP_MARKS)[number];

/** Largest map ping coordinate (tiles) the relay accepts. */
export const MAP_PING_MAX_COORD = 4096;

/**
 * In game only (M2.8): a map ping ("Directive") at tile (x, y), integers in 0..MAP_PING_MAX_COORD.
 * Render-only: the relay forwards it like chat (same channels, default 'nation') and it never enters
 * the sim. Rate limited like chat.
 */
export interface MapPingSendMsg {
  type: 'MAP_PING';
  x: number;
  y: number;
  channel?: ChatChannel;
  /** Absent = 'look'. */
  mark?: MapMark;
}

/**
 * Reclaim a seat after the socket dropped mid-match (M2.8), sent on a fresh connection (after its
 * WELCOME). `seat` and `token` come from the dropped connection's WELCOME / START_MATCH / REJOINED.
 * Accepted only while the relay still holds the seat (the disconnect grace, before SEAT_LEFT).
 * `lastTick`: the highest TICK the client received (-1 = none); the relay resends the later ones.
 * A page reload rejoins with lastTick -1 (the client rebuilds its sim from the start config and
 * replays the whole history; the relay keeps up to its tick-history cap of the match).
 * `submittedThrough`: the highest tick the client sent SUBMIT_COMMANDS for (lost ones count as empty;
 * -1 = unknown, e.g. after a reload: nothing is filled and REJOINED.heldThrough says what is held).
 * Errors: REJOIN_FAILED (unknown room or seat, bad token, grace over, ticks no longer held).
 */
export interface RejoinMsg {
  type: 'REJOIN';
  protocolVersion: number;
  contentHash: string;
  matchId: string;
  seat: PlayerId;
  token: string;
  lastTick: Tick;
  submittedThrough: Tick;
}

// ---------------------------------------------------------------------------
// Public live feed (homepage)
// ---------------------------------------------------------------------------

/** Most events one REPORT_EVENT may carry. */
export const MAX_REPORTED_EVENTS = 32;

/**
 * Version of the public feed schema (FEED_SNAPSHOT / FEED_EVENT / FEED_BATTLES), documented in
 * docs/feed-schema.md and validated by src/shared/feedSchema.ts on both ends. Independent of
 * PROTOCOL_VERSION: the feed is read-only and must keep working across relay / client deploys.
 * A subscriber names the newest version it understands in SUBSCRIBE_FEED.schema (absent = 1); the
 * relay sends min(that, its own) and stamps every feed message with it (a v1 message has no stamp).
 * Changes within the feed are additive only (new optional fields); readers ignore unknown fields.
 *  1: the original feed (no `schema` field).
 *  2: backlog M5.2: battle and event players are nations, each with `commanders` (its human call
 *     signs); `winners` on finished battles and match_won events (winner = winners[0]).
 */
export const FEED_SCHEMA_VERSION = 2;

/**
 * A notable moment a client observed in its own simulation. Every client simulates the same
 * match, so the relay publishes an event only once more than half of the connected players
 * reported it identically (keyed by `feedEventKey`). Ids are entity / player ids, never names.
 */
export type ReportedEvent =
  | { kind: 'structure_destroyed'; entityId: number; ownerId: PlayerId; structureType: StructureTypeId; byId: PlayerId | null }
  /** `count` = how many times this structure has changed hands this match (1, 2, ...). */
  | { kind: 'structure_captured'; entityId: number; byId: PlayerId; structureType: StructureTypeId; count: number }
  /** `count` = how many times this player has fired it this match (1, 2, ...). */
  | { kind: 'superweapon_fired'; playerId: PlayerId; count: number }
  | { kind: 'player_defeated'; playerId: PlayerId }
  /**
   * `winnerIds`: every winning nation (an alliance victory names each member), sorted, unique;
   * `winnerId` is the sim's lowest-index winner. The relay normalises a report without winnerIds
   * to `[winnerId]` (or `[]` on a draw).
   */
  | { kind: 'match_over'; winnerId: PlayerId | null; winnerIds?: PlayerId[] };

/** Identity of a reported event: reports with the same key describe the same moment. */
export function feedEventKey(e: ReportedEvent): string {
  switch (e.kind) {
    case 'structure_destroyed':
      return `destroyed:${e.entityId}`;
    case 'structure_captured':
      return `captured:${e.entityId}:${e.count}`;
    case 'superweapon_fired':
      return `superweapon:${e.playerId}:${e.count}`;
    case 'player_defeated':
      return `defeated:${e.playerId}`;
    case 'match_over':
      return 'match_over';
  }
}

/** In-game client -> relay: events seen since the last report. */
export interface ReportEventMsg {
  type: 'REPORT_EVENT';
  events: ReportedEvent[];
}

/** Any socket (no room needed) -> relay: start receiving the public live feed. */
export interface SubscribeFeedMsg {
  type: 'SUBSCRIBE_FEED';
  /** Newest feed schema the subscriber understands (FEED_SCHEMA_VERSION); absent = 1 (older clients). */
  schema?: number;
}

/**
 * Public open-match list (docs/player-flows.md 4.3): waiting rooms whose host listed them, with this
 * client's content hash. Any socket, no room needed; rate limited (its own bucket, not the lobby's).
 */
export interface ListMatchesMsg {
  type: 'LIST_MATCHES';
  protocolVersion: number;
  contentHash: string;
}

/**
 * Invite landing (playtest 6): would JOIN_ROOM with this code succeed right now? Any socket, no room
 * needed, no seat taken; spends a LIST_MATCHES token. Answered with CODE_STATUS.
 */
export interface CheckCodeMsg {
  type: 'CHECK_CODE';
  protocolVersion: number;
  contentHash: string;
  code: string;
}

/** Join a listed room by its opaque listing id (never by code). Spends a lobby token. */
export interface JoinListedMsg extends SeatWish {
  type: 'JOIN_LISTED';
  protocolVersion: number;
  contentHash: string;
  listingId: string;
  name: string;
}

/** Join the best open quick-play room, or create a listed quick-play room (atomic on the relay). */
export interface QuickPlayMsg extends SeatWish {
  type: 'QUICK_PLAY';
  /** World Crisis in this theatre: a running match with a free seat, else a waiting room, else a new one. Absent = an ordinary battle. */
  theatre?: TheatreId;
  protocolVersion: number;
  contentHash: string;
  name: string;
  /**
   * A waiting-briefing seat this tab held before a page reload (seat id + its token). If the relay still
   * holds it (inside the disconnect grace), QUICK_PLAY hands that seat back instead of seating a copy.
   */
  held?: { matchId: string; seat: PlayerId; token: string };
}

/**
 * After the match finished (phase 2 of docs/player-flows.md): open (or reuse) a fresh waiting room with
 * the same settings and offer it to every still-connected human seat of this room (REGROUP_OFFER).
 */
export interface RegroupMsg {
  type: 'REGROUP';
  /**
   * Only from a connection in no room (its socket dropped after the match finished and it
   * reconnected plainly): the finished match, the old seat id and that seat's last REJOIN token.
   */
  matchId?: string;
  seat?: PlayerId;
  token?: string;
  /**
   * With matchId / seat / token (protocol 27): do not regroup, only register this roomless connection
   * for the squad's REGROUP_OFFER (sent at once when a squadmate already regrouped). Sent by the
   * plain reconnect after a post-finish drop; never answered with an error.
   */
  watch?: true;
}

export type ClientMessage =
  | CreateRoomMsg
  | JoinRoomMsg
  | LeaveRoomMsg
  | UpdateSettingsMsg
  | SelectCountryMsg
  | ReorderSlotsMsg
  | ClaimRolesMsg
  | LockNationMsg
  | SelectPartnerMsg
  | KickMsg
  | SetReadyMsg
  | SubmitCommandsMsg
  | TickAckMsg
  | StopWaitingMsg
  | PingMsg
  | ChatSendMsg
  | MapPingSendMsg
  | RejoinMsg
  | ReportEventMsg
  | SubscribeFeedMsg
  | ListMatchesMsg
  | JoinListedMsg
  | QuickPlayMsg
  | CheckCodeMsg
  | RegroupMsg;

// ---------------------------------------------------------------------------
// Server -> Client messages
// ---------------------------------------------------------------------------

export interface WelcomeMsg {
  type: 'WELCOME';
  playerId: PlayerId;
  /** Secret for REJOIN (M2.8): reclaims this seat if the socket drops mid-match. Never shown to others. */
  reconnectToken: string;
}

export interface LobbyStateMsg {
  type: 'LOBBY_STATE';
  lobby: LobbyState;
  /**
   * In a running match: the seats the relay parked (out of contact, the battle goes on without them)
   * with the ms left of their rejoin window, relative to this message so clock skew does not matter
   * (playtest 11: only a fading chat line said so, then the win came out of nowhere). Absent when none.
   */
  parked?: { id: PlayerId; rejoinMsLeft: number }[];
  /**
   * In a quick-play room where somebody is ready: the seats that are not, with the ms until the others go on
   * without them, relative to this message. Absent when nobody is waited for, and from older relays.
   */
  heldUp?: { id: PlayerId; msLeft: number }[];
}

export interface StartMatchMsg {
  type: 'START_MATCH';
  config: MatchConfig;
  /** This seat's reconnect token (M2.8; sent per seat, so each socket only sees its own). */
  reconnectToken?: string;
}

/**
 * REJOIN accepted (M2.8): this connection is seat `playerId` again. The relay then resends every TICK
 * after the REJOIN's lastTick and lockstep resumes. `reconnectToken` replaces the old token.
 */
export interface RejoinedMsg {
  type: 'REJOINED';
  playerId: PlayerId;
  reconnectToken: string;
  config: MatchConfig;
  lobby: LobbyState;
  /** The next tick the relay will broadcast. */
  nextTick: Tick;
  /**
   * The relay holds this seat's submissions for every tick up to here, in the client's own
   * submission numbering (>= nextTick - 1, except for a late-shifted seat whose submissions the
   * relay stamps a few ticks later: there it can be lower). The client must not submit ticks <=
   * heldThrough again (the relay would refuse them as already submitted / already broadcast), and
   * must submit every later one (polish loop 64: skipping through nextTick - 1 lost a shifted
   * seat's orders).
   */
  heldThrough?: Tick;
  /** The answer to a JOIN_ROOM, JOIN_LISTED or QUICK_PLAY that led into a running World Crisis: a new seat, and every tick from 0 follows. */
  joined?: true;
}

/**
 * Lockstep heartbeat. Clients may simulate tick `tick` once received.
 * `commands` are every command executing on that tick, in canonical order.
 */
export interface TickMsg {
  type: 'TICK';
  tick: Tick;
  commands: GameCommand[];
  /** From this tick on, clients submit this many ticks ahead (the lines got slower or faster). */
  delay?: number;
  /** The match runs below real time, and this seat's submissions are what it waits for. */
  slow?: PlayerId;
}

/** Sent when a tick has been blocked for a while, so clients can show "waiting for…". */
export interface WaitingMsg {
  type: 'WAITING';
  tick: Tick;
  waitingFor: PlayerId[];
  /**
   * The waited-on seats that are in their disconnect grace, with the ms left of it (relative, so
   * clock skew does not matter): only these are released on a timer. Absent from older relays.
   */
  away?: { id: PlayerId; graceMsLeft: number }[];
  /** How long (ms) the room has been blocked on `tick`. Absent from older relays. */
  blockedMs?: number;
  /**
   * Ms until the relay's stall timeout drops the waited-on seats that are connected but silent (a
   * frozen tab): they then enter their disconnect grace (`away`). Absent when the timeout is off.
   */
  stallMsLeft?: number;
  /**
   * The waited-on seats that reconnected and are still replaying the match to catch up (inside their
   * REJOIN allowance): busy, not frozen, and not on the stall timer. Absent from older relays.
   */
  catchingUp?: PlayerId[];
}

/**
 * A state-hash mismatch. When a strict majority of the voting nations agree on a checksum (a nation
 * votes only if all its connected seats report the same one), only the seats that differ from it get
 * this message (M2.8); without such a majority it goes to everyone.
 */
export interface DesyncMsg {
  type: 'DESYNC';
  tick: Tick;
  checksums: Record<PlayerId, number>;
  /** Sections whose hashes differ between players (empty if a client sent no parts). */
  divergedParts: StateHashPart[];
}

export type ErrorCode =
  | 'BAD_MESSAGE'
  | 'PROTOCOL_MISMATCH'
  /** The client's SIM_CONTENT_HASH differs from the relay's / room's (different game data or rules). */
  | 'VERSION_MISMATCH'
  | 'ROOM_NOT_FOUND'
  | 'ROOM_FULL'
  | 'NOT_HOST'
  | 'NOT_READY'
  | 'WRONG_PHASE'
  | 'NOT_IN_ROOM'
  | 'UNKNOWN_COUNTRY'
  /** The country exists but is not offered to players. */
  | 'NOT_PLAYABLE'
  /** The nation already has as many seats as it may hold. */
  | 'NATION_FULL'
  /** The nation's first seat closed it to new seats (LOCK_NATION). */
  | 'NATION_LOCKED'
  /** CLAIM_ROLES: another seat of the nation already claimed one of these roles. */
  | 'ROLE_TAKEN'
  /** CLAIM_ROLES: more roles than the seat may claim (anti-hoarding). */
  | 'ROLE_LIMIT'
  /** The host removed this seat from the room (KICK); it may not rejoin that room. */
  | 'KICKED'
  /** Joining would create a nation the map has no spawn for. */
  | 'NO_SPAWN'
  /** Everyone is ready, but fewer nations than the relay's minimum were joined. */
  | 'NOT_ENOUGH_NATIONS'
  /** The map has fewer spawns than the room has nations. */
  | 'MAP_TOO_SMALL'
  /**
   * In game (M2.7): the relay dropped a command because none of the seat's current roles may issue
   * it (COMMAND_ROLE_MASK). Rate-limited per seat; the sim would have dropped it too. In the lobby
   * (M2.9): SELECT_PARTNER from a seat that is not its nation's President.
   */
  | 'FORBIDDEN_ROLE'
  /** SELECT_PARTNER: partners are off, the value is no partner, or it is not eligible for the nation. */
  | 'PARTNER_INELIGIBLE'
  /** Too many chat lines, map pings or lobby mutations (10 per 5 s per client, M2.8). */
  | 'RATE_LIMITED'
  /** REJOIN refused: the seat is no longer held (grace over / SEAT_LEFT injected) or the token is wrong. */
  | 'REJOIN_FAILED'
  /**
   * REJOIN refused for now: the seat's current connection is still alive (answers heartbeats), e.g.
   * a duplicated tab. Not fatal: a half-open socket fails the heartbeat within seconds and a retry
   * then succeeds.
   */
  | 'SEAT_IN_USE'
  /** JOIN_LISTED: the listing is unknown, stale, unlisted, started or full (one code: reveals nothing). */
  | 'LISTING_GONE';

/** A seat's result of a finished match: its nation among the winners, beaten, or a draw (no winner). */
export type MatchOutcome = 'win' | 'loss' | 'draw';

/**
 * The host alone, the host and a second person of the own side, most of the others, or somebody because the line held the match up.
 * 'wait': not ready in a quick-play room when the wait of the others was over (LobbyStateMsg.heldUp).
 */
export type RemovedBy = 'host' | 'side' | 'others' | 'line' | 'wait';

export interface ErrorMsg {
  type: 'ERROR';
  code: ErrorCode;
  message: string;
  /**
   * REJOIN_FAILED only: the seat was released while away and the match has since ended. The seat's
   * token still proves it for REGROUP {matchId, seat, token}, so the client offers Regroup.
   */
  matchEnded?: true;
  /** REJOIN_FAILED with matchEnded: how the battle ended for this seat's nation (absent from older relays). */
  outcome?: MatchOutcome;
  /**
   * REJOIN_FAILED only: the seat proved itself, but it was released while away and the battle is still
   * running without it (playtest 10: the card guessed 'the server may have restarted').
   */
  dropped?: true;
  /**
   * REJOIN_FAILED only: the relay has no such match at all (polish loop 56): it restarted or was
   * redeployed, so the battle is gone for everyone. Same lookup-miss gate as an unknown room code.
   */
  gone?: true;
  /** KICKED out of a running World Crisis, or out of a quick-play room for the wait: who wanted it (absent from older relays). */
  removedBy?: RemovedBy;
  /**
   * The request this refuses, where a client waits on that answer (protocol 29, polish loop 46): REGROUP
   * refusals and the lobby-action rate limit; since protocol 30 every room move's refusal (ROOM_MOVE_TYPES). regroup() ignores any other ERROR (a chat RATE_LIMITED
   * arriving in the regroup window failed it though the socket had moved).
   */
  re?: ClientMessage['type'];
}

/** How a RATE_LIMITED starts when a full room may not start, because as many battles run from one network as may. */
export const TOO_MANY_BATTLES = 'Too many battles are running from your network';

/**
 * Requests that move a socket into another room. The relay tags every ERROR it sends while handling
 * one with `re` (protocol 30), so a client can tell the move's own refusal from an unrelated error.
 */
export const ROOM_MOVE_TYPES: ReadonlySet<ClientMessage['type']> = new Set<ClientMessage['type']>(['REGROUP', 'JOIN_ROOM', 'CREATE_ROOM', 'JOIN_LISTED', 'QUICK_PLAY']);

export interface PongMsg {
  type: 'PONG';
  clientTime: number;
  serverTime: number;
}

/** A chat line in the current room; fromId null = system notice (joins / leaves). */
export interface ChatMessage {
  type: 'CHAT_MESSAGE';
  /** Per-room increasing id. */
  id: number;
  fromId: PlayerId | null;
  /** Lines of a person: who wrote it (LobbyPlayer.person). */
  person?: string;
  name: string;
  text: string;
  serverTime: number;
  /** Absent = 'all' (M2.8). Only 'all' lines are kept in the room's history. */
  channel?: ChatChannel;
  /**
   * System lines (fromId null) about one seat ('X joined', 'X reconnected', 'X is back and catching
   * up'...): that seat. Its own client leaves the line out (playtest 10: a player read its own
   * connection events in the third person). Absent from older relays.
   */
  aboutId?: PlayerId;
  /**
   * The seats the line is addressed to in the second person ('X chose to continue without Y'), and
   * how they read it ('X chose to continue without you'): those seats' clients show `youText` instead
   * (playtest 12: a player back from a freeze read about itself by name). Absent from older relays.
   */
  youIds?: PlayerId[];
  youText?: string;
}

/** A forwarded map ping (M2.8; render-only). */
export interface MapPingMessage {
  type: 'MAP_PING';
  fromId: PlayerId;
  /** LobbyPlayer.person of the sender. */
  person: string;
  name: string;
  x: number;
  y: number;
  channel: ChatChannel;
  serverTime: number;
  /** Absent = 'look'. */
  mark?: MapMark;
}

/**
 * A side on the public feed. In a started match this is a NATION: `name` is its display name (its
 * human seats' call signs joined with ' & ', or the AI nation's name), `countryId` its country.
 */
export interface FeedPlayer {
  name: string;
  countryId: CountryId | null;
  /**
   * Feed schema 2: the call signs of the nation's human seats in join order ([] = an AI-held
   * nation). Absent from schema 1 messages (older relays): render `name` alone.
   */
  commanders?: string[];
}

/** A room as the public feed shows it. `id` is an opaque feed id, never the room code. */
export interface FeedBattle {
  id: string;
  mapId: string;
  phase: 'lobby' | 'in_game' | 'finished';
  players: FeedPlayer[];
  maxPlayers: number;
  /** Server ms; null while in the lobby. */
  startedAt: number | null;
  finishedAt: number | null;
  /** Set when finished; null on a draw or while running. Always winners[0] when winners is present. */
  winner: FeedPlayer | null;
  /**
   * Feed schema 2: every winning nation (an alliance victory names each member), winner first, then
   * slot order; [] on a draw or while running. Absent from schema 1: readers use [winner].
   */
  winners?: FeedPlayer[];
}

export type FeedEventKind =
  | 'match_started'
  | 'structure_destroyed'
  | 'structure_captured'
  | 'superweapon_fired'
  | 'player_defeated'
  | 'player_left'
  | 'match_won'
  | 'match_drawn';

export interface FeedEvent {
  /** Increasing per relay process. */
  id: number;
  /** Server ms. */
  at: number;
  battleId: string;
  mapId: string;
  kind: FeedEventKind;
  /** Who did it (attacker, capturer, firer, winner, leaver); null if unknown. */
  actor: FeedPlayer | null;
  /** Who it happened to (owner of a destroyed structure, defeated player). */
  target: FeedPlayer | null;
  structureType?: StructureTypeId;
  /** match_started: every nation in the match (slot order). */
  players?: FeedPlayer[];
  /** Feed schema 2, match_won only: every winning nation, `actor` first (actor = winners[0]). */
  winners?: FeedPlayer[];
}

export interface FeedStats {
  battlesInProgress: number;
  openLobbies: number;
  /** Players in an in-progress match (connected). */
  commandersInBattle: number;
  /** Sockets connected to the relay, not counting feed-only viewers. */
  commandersOnline: number;
  /** Structures destroyed since 00:00 UTC (since relay start, if later). */
  structuresRazedToday: number;
  /**
   * Per playable nation (src/config PLAYABLE_COUNTRY_IDS order): aggregate counts only, never names
   * or ids. Optional so an older relay's stats still parse.
   */
  nations?: FeedNationTally[];
}

/** One playable nation on the public feed (backlog M5.1). Counts only: nothing identifies a player. */
export interface FeedNationTally {
  countryId: CountryId;
  /** Matches this nation started in since 00:00 UTC (AI-held nations included). */
  battlesToday: number;
  /** Agreed wins since 00:00 UTC (alliance victories credit every member; solo-voter rooms excluded). */
  winsToday: number;
  /** Connected human seats of this nation in in-progress matches right now. */
  activeCommanders: number;
}

export interface FeedSnapshotMsg {
  type: 'FEED_SNAPSHOT';
  /** Feed schema of this message (absent = 1). */
  schema?: number;
  serverTime: number;
  stats: FeedStats;
  battles: FeedBattle[];
  /** Newest last. */
  events: FeedEvent[];
}

export interface FeedEventMsg {
  type: 'FEED_EVENT';
  /** Feed schema of this message (absent = 1). */
  schema?: number;
  event: FeedEvent;
  stats: FeedStats;
}

export interface FeedBattlesMsg {
  type: 'FEED_BATTLES';
  /** Feed schema of this message (absent = 1). */
  schema?: number;
  serverTime: number;
  stats: FeedStats;
  battles: FeedBattle[];
}

/**
 * One listed open match (docs/player-flows.md 4.3). Never carries the room code, the feed id or any
 * player id: only what a discovery card shows.
 */
export interface OpenMatch {
  /** Opaque, regenerated whenever the room is re-listed. */
  listingId: string;
  /** Map id ('random' = procedural). */
  mapId: string;
  /** 'off' = free-for-all; anything else plays with blocs / alliances. */
  diplomacy: RoomDiplomacy;
  quickPlay: boolean;
  /** Seated humans. */
  humans: number;
  maxPlayers: number;
  /** Joined human nations, then AI nations, in slot order. */
  nations: CountryId[];
  aiNations: number;
  /** The host's call sign (sanitised; already public in the feed). */
  hostName: string;
  /** Median of the seats' reported round trips, rounded to 10 ms; null when unknown. */
  pingMs: number | null;
  /** Seconds since the room was created. */
  ageS: number;
  /** World Crisis: which theatre, whether the match runs already (it can still be joined), and the people on each side. */
  theatre?: TheatreId;
  running?: true;
  people?: Record<CountryId, number>;
}

export interface MatchListMsg {
  type: 'MATCH_LIST';
  serverTime: number;
  matches: OpenMatch[];
}

/** The answer to CHECK_CODE: 'OPEN' when a JOIN_ROOM would seat this connection, else JOIN_ROOM's error code. */
export type CodeStatus = 'OPEN' | 'ROOM_NOT_FOUND' | 'WRONG_PHASE' | 'ROOM_FULL' | 'KICKED';

export interface CodeStatusMsg {
  type: 'CODE_STATUS';
  /** The code as checked (trimmed, upper case). */
  code: string;
  status: CodeStatus;
  /**
   * With 'OPEN' for a briefing still forming: who invites and what it is, for the invite card
   * (playtest 11: it showed only 'You have been called up.'). Absent from older relays.
   */
  briefing?: CodeBriefing;
}

/** What an invite card shows about the briefing behind a code (only to a holder of the code). */
export interface CodeBriefing {
  /** The host's call sign (sanitised). */
  hostName: string;
  mapId: string;
  /** Seated humans. */
  humans: number;
  maxPlayers: number;
  aiNations: number;
}

/** REGROUP (phase 2): a squadmate opened room `code` for the next match; accepting is a JOIN_ROOM. */
export interface RegroupOfferMsg {
  type: 'REGROUP_OFFER';
  code: string;
  /** Who regrouped (call sign). */
  name: string;
}

export type ServerMessage =
  | WelcomeMsg
  | LobbyStateMsg
  | StartMatchMsg
  | TickMsg
  | WaitingMsg
  | DesyncMsg
  | ErrorMsg
  | PongMsg
  | ChatMessage
  | MapPingMessage
  | RejoinedMsg
  | FeedSnapshotMsg
  | FeedEventMsg
  | FeedBattlesMsg
  | MatchListMsg
  | CodeStatusMsg
  | RegroupOfferMsg;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Omit that distributes over unions, keeping each command variant intact. */
export type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** Commands that set a held state, so of several in one tick only the last matters. */
export const HELD_COMMAND_TYPES = ['DRIVE', 'FIRE_AT'] as const satisfies readonly CommandType[];

/** `commands` of one seat without the DRIVE and FIRE_AT commands a later one (by seq) replaces. */
export function keepLatestHeld<T extends { type: CommandType; seq: number }>(commands: T[]): T[] {
  const held = commands.filter((c) => (HELD_COMMAND_TYPES as readonly CommandType[]).includes(c.type));
  if (held.length < 2) return commands;
  const last = HELD_COMMAND_TYPES.map((type) => held.filter((c) => c.type === type).reduce<T | null>((a, c) => (a && a.seq > c.seq ? a : c), null));
  return commands.filter((c) => !held.includes(c) || last.includes(c));
}

/** Canonical command order within a tick. Must be identical on every peer. */
export function compareCommands(a: GameCommand, b: GameCommand): number {
  if (a.playerId !== b.playerId) return a.playerId < b.playerId ? -1 : 1;
  return a.seq - b.seq;
}
