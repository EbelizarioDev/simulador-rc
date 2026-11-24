/**
 * Units, conventions and physical constants for the flight core.
 *
 * SI everywhere: metres, kilograms, seconds, radians, newtons, kelvin.
 * Nothing in `src/core` may import the DOM, a renderer or the wall clock.
 *
 * Frames (pinned by `tests/unit/frames.test.ts`):
 *
 * - World frame — NED: +X north, +Y east, +Z down.
 * - Body frame — X forward, Y right, Z **down**, right-handed (X x Y = Z).
 *   Deliberately aligned with NED at zero attitude, so level flight is the
 *   identity rotation and positive pitch about +Y is nose-up.
 * - Angle of attack: alpha = atan2(w, u) over the body velocity, positive when
 *   the nose is above the flight path (w > 0 means the relative wind comes
 *   from below).
 * - Sideslip: beta = asin(v / |V|), positive when the velocity has a component
 *   toward the right wing (+Y).
 * - Positive pitch moment about +Y is nose-up: rotation about +Y takes +X
 *   toward -Z, and with Z down that is up.
 * - Lift acts along body -Z (up) when the aircraft is upright with alpha > 0.
 */

/** Standard gravity (CGPM / ISO 80000-3), m/s^2. */
export const G = 9.80665;

/** ISA sea-level air density, kg/m^3. */
export const SEA_LEVEL_DENSITY = 1.225;

/** Convert an angle in degrees to radians. */
export function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

/** Convert an angle in radians to degrees. */
export function radToDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

/** Convert a speed in km/h to m/s. */
export function kmhToMs(kmh: number): number {
  return kmh / 3.6;
}

/** Convert a speed in m/s to km/h. */
export function msToKmh(ms: number): number {
  return ms * 3.6;
}

/**
 * Convert a wing loading in g/dm^2 to kg/m^2.
 *
 * 1 g/dm^2 = 0.001 kg / 0.01 m^2 = 0.1 kg/m^2.
 */
export function gPerDm2ToKgPerM2(gPerDm2: number): number {
  return gPerDm2 / 10;
}

/** Convert a wing loading in kg/m^2 to g/dm^2. */
export function kgPerM2ToGPerDm2(kgPerM2: number): number {
  return kgPerM2 * 10;
}
