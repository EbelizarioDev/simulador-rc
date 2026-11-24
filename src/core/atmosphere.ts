/**
 * The air the airframe is flying in: density, a mean wind, and gusts.
 *
 * Wind is expressed as a *function of simulated time* rather than a value, which
 * is what keeps a flight reproducible: there is no hidden generator state, so
 * `windAt(t)` returns the same air on every run, and a replay that starts at
 * fifty seconds sees exactly the wind the first run saw at fifty seconds.
 *
 * The gust field is a sum of seeded sinusoids per axis. It is not a Dryden or
 * von Karman turbulence spectrum — that needs filter states and a white-noise
 * source, and it is overkill for a trainer whose gusts the owner will judge by
 * feel. What matters here is the properties a flight model actually uses:
 * a bounded amplitude, a continuous time series, a mean that holds, and a
 * turbulence level in metres per second that can be dialled.
 *
 * Nothing here touches the DOM, a renderer or the clock.
 */

import { vec3, type Vec3 } from './frames';
import { SEA_LEVEL_DENSITY } from './units';

/** Air density and the wind it is moving with. */
export interface Atmosphere {
  /** Air density in kg/m^3. */
  readonly density: number;
  /** Air-mass velocity in the world frame at a simulated instant, m/s. */
  readonly windAt: (time: number) => Vec3;
}

/** Sea-level ISA still air. */
export const STILL_AIR: Atmosphere = {
  density: SEA_LEVEL_DENSITY,
  windAt: () => vec3(0, 0, 0),
};

/** A steady wind: the same vector at every instant. */
export function constantWind(
  wind: Vec3,
  density: number = SEA_LEVEL_DENSITY,
): Atmosphere {
  return { density, windAt: () => wind };
}

/**
 * mulberry32: a 32-bit seeded generator. Small, fast and deterministic, which is
 * all a seeded gust field needs — it never touches a key or a secret.
 */
function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/** How many sinusoids each axis sums. */
const COMPONENTS_PER_AXIS = 4;

/** Gust components live between these frequencies, in hertz. */
const MIN_FREQUENCY_HZ = 0.05;
const MAX_FREQUENCY_HZ = 1;

/** A wind to build: a mean, a roughness, and the seed that fixes the phases. */
export interface GustProfile {
  /** Fixes the frequencies and phases; the same seed is the same air. */
  readonly seed: number;
  /** The steady wind the gusts ride on, in the world frame, m/s. */
  readonly mean: Vec3;
  /**
   * RMS gust speed *per axis*, in m/s. The three axes are independent, so the
   * total RMS of the gust vector is sqrt(3) times this. Zero gives a steady wind.
   */
  readonly turbulence: number;
}

/**
 * Air with gusts from a seeded generator.
 *
 * Each axis sums `COMPONENTS_PER_AXIS` sinusoids of equal amplitude and random
 * frequency and phase. The amplitude is `turbulence * sqrt(2 / n)`, which makes
 * the sum carry exactly the requested RMS: the variance of `a sin` is `a^2 / 2`,
 * so `n` of them give `n a^2 / 2 = turbulence^2`. Because every component shares
 * that amplitude, the largest speed a single axis can reach is
 * `turbulence * sqrt(2 n)` — a bound a test can check, instead of trusting the
 * generator to be well behaved.
 */
export function gustyAir(
  profile: GustProfile,
  density: number = SEA_LEVEL_DENSITY,
): Atmosphere {
  const random = createRandom(profile.seed);
  const amplitude = profile.turbulence * Math.sqrt(2 / COMPONENTS_PER_AXIS);

  type Component = { readonly omega: number; readonly phase: number };
  const axis = (): Component[] => {
    const components: Component[] = [];
    for (let index = 0; index < COMPONENTS_PER_AXIS; index += 1) {
      const frequencyHz =
        MIN_FREQUENCY_HZ + random() * (MAX_FREQUENCY_HZ - MIN_FREQUENCY_HZ);
      components.push({
        omega: 2 * Math.PI * frequencyHz,
        phase: random() * 2 * Math.PI,
      });
    }
    return components;
  };

  const [east, north, down] = [axis(), axis(), axis()];

  const gustOn = (components: readonly Component[], time: number): number => {
    let total = 0;
    for (const { omega, phase } of components) {
      total += amplitude * Math.sin(omega * time + phase);
    }
    return total;
  };

  return {
    density,
    windAt: (time: number) =>
      vec3(
        profile.mean.x + gustOn(east, time),
        profile.mean.y + gustOn(north, time),
        profile.mean.z + gustOn(down, time),
      ),
  };
}
