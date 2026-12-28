/** Public engine API. Pure TypeScript; safe to import from client components. */
export {
  Simulation,
  type BuildableStructureInfo,
  type BuildableUnitInfo,
  type ConstructionInfo,
  type PlacementPreview,
  type ProductionQueueInfo,
} from './Simulation';
export { LockstepLoop, ACK_INTERVAL_TICKS, SKIRMISH_SPEEDS_PCT, type LockstepTransport, type LocalCommand } from './LockstepLoop';
export * from './types';
export * from './constants';
export { Mulberry32 } from './prng';
export { isqrt } from './math';
export { activeAbility, aimedBy, mendsAlone, mendsIn, sideHit, coverBetween, coverOf, drivePose, driveSpeed, facingOfHeading, handWeapon, headingCos, headingOf, headingSin, predictDrive, rangedPct, TRIG_ONE, type Cover, type DriveAim, type DrivePose } from './drive';
export { chargesLeft, refillLeft, wasStopped } from './protection';
export { forecast, stepFlight, toContact, type Circle, type FlightEnd, type FlightState, type Forecast, type LaunchOrder, type Trouble } from './drones';
export { airliftRefusal, canFly, frontOf, landingSpot } from './airlift';
export { Pathfinder } from './pathfinding';
export { generateMap, spawnPoints, type GeneratedMap } from './map';
export { AIController, AI_DIFFICULTIES, aiDiplomacyStance, type AIDifficulty, type AIDiplomacyStance } from './ai/AIController';
export { SkirmishHost, type BattleDiary, type SkirmishBot } from './SkirmishHost';
export { LocalAIDriver, type LocalAISeat } from './ai/LocalAIDriver';
