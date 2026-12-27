/** How the view turns under the hand while a unit is ridden: with the mouse, a finger and a gamepad's stick alike. Kept on this device. */
import { localStore } from './localStore';

/** In percent of the usual speed. */
export const LOOK_SPEEDS = [25, 50, 75, 100, 125, 150, 200, 300] as const;
export type LookSpeed = (typeof LOOK_SPEEDS)[number];

export const lookSpeed = localStore<LookSpeed>('rts.lookSpeed', () => 100, (raw) => LOOK_SPEEDS.find((v) => v === raw) ?? null);
/** The next speed up or down; past the slowest and the fastest there is none. */
export function lookSpeedBy(step: 1 | -1, from: LookSpeed): LookSpeed {
  return LOOK_SPEEDS[LOOK_SPEEDS.indexOf(from) + step] ?? from;
}
/** Forward or up looks down, as in an aircraft. */
export const invertLook = localStore<boolean>('rts.invertLook', () => false, (raw) => (typeof raw === 'boolean' ? raw : null));

/** What the hand asks for, as this player wants it. Up is positive. */
export function lookBy(yaw: number, pitch: number, speedPct: number = lookSpeed.get(), inverted: boolean = invertLook.get()): [yaw: number, pitch: number] {
  const k = speedPct / 100;
  return [yaw * k, pitch * (inverted ? -k : k)];
}
