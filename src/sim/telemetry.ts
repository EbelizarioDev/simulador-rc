/**
 * The telemetry frame, and the ring buffer that records it.
 *
 * Shape follows `docs/plan.md` §3.4: a closed set of magnitudes, sampled from the
 * flight state and the air at 100 Hz into a 5 s ring buffer. The frame is
 * *closed* on purpose — ADR-0003 allows the diagnosis to cite only quantities
 * the frame carries, so a rule that wants a new number has to add it here and
 * have it produced by the core, not read it off a renderer or a closure.
 *
 * Every magnitude is computed from the state and from the core's own public
 * functions: nothing here reads a clock, a device or an animation frame. The
 * simulated time is the state's own clock (`FlightState.time`), so a frame
 * belongs to the flight and not to the machine that recorded it.
 *
 * **Sampling grid.** The core steps at 1/250 s and telemetry samples at 1/100 s,
 * and 100 does not divide 250: three telemetry boundaries fall on 2.5 physics
 * steps. The recorder keeps a grid of absolute simulated boundary times
 * (`n / 100` s) and takes the *first step at or past* each one, stamping the
 * frame with the boundary time. The magnitudes in that frame therefore come from
 * a state that is up to one step (4 ms) ahead of the stamp, never from an
 * interpolation and never from a variable timestep. `TELEMETRY_MAX_STALENESS_SECONDS`
 * states that bound, and `tests/unit/telemetry.test.ts` pins it through the
 * public interface. A caller that observes once per physics step sees at most
 * one frame per observation.
 *
 * Damage-aware callers supply the current zones and step impacts. Impacts between
 * grid boundaries are carried to the next sample with their own timestamps.
 * A terminal observation can add a final off-grid sample. Callers that omit
 * these inputs still get `{ modelled: false }` and an empty contact list.
 */

import { STILL_AIR, type Atmosphere } from '../core/atmosphere';
import type { Aircraft } from '../core/aircraft';
import { degradedAircraft, type DamageState as ZoneDamage, type ImpactEvent } from '../core/damage';
import { aerodynamicForce, type ControlInputs } from '../core/forces';
import {
  add,
  angleOfAttack,
  magnitude,
  rotateWorldToBody,
  sideslipAngle,
  sub,
  vec3,
  type Quat,
  type Vec3,
} from '../core/frames';
import { FIXED_STEP_SECONDS, type FlightState } from '../core/simulation';
import { G } from '../core/units';

/** Samples per simulated second. */
export const TELEMETRY_RATE_HZ = 100;

/** Sampling period: 10 ms. */
export const TELEMETRY_PERIOD_SECONDS = 1 / TELEMETRY_RATE_HZ;

/** How much history the buffer keeps, in seconds. */
export const TELEMETRY_WINDOW_SECONDS = 5;

/** Frames the buffer holds: 5 s at 100 Hz. */
export const TELEMETRY_CAPACITY = TELEMETRY_WINDOW_SECONDS * TELEMETRY_RATE_HZ;

/**
 * The most a frame's stamped time can lag the state it was sampled from: one
 * core step, 4 ms, because a boundary is taken at the first step at or past it.
 */
export const TELEMETRY_MAX_STALENESS_SECONDS = FIXED_STEP_SECONDS;

/**
 * Slack for comparing an accumulated simulated time with a boundary. Stepping
 * adds `1/250` a quarter of a million times an hour, and the sum drifts by about
 * 6e-8 s over that hour; a tenth of a millisecond absorbs the drift while
 * staying far below a step (4 ms), so it can never pull a boundary one step
 * early. The same tolerance resolves input-script times in `replay.ts`.
 */
export const TIME_TOLERANCE_SECONDS = 1e-4;

/**
 * The four channel outputs, as applied. The stick axes are -1..+1, the throttle
 * 0..1, and out-of-range or non-finite commands are clamped the way the core
 * clamps them at use (`forces.ts`), so the frame always carries a legal output.
 */
export interface ChannelOutputs {
  readonly aileron: number;
  readonly elevator: number;
  readonly rudder: number;
  readonly throttle: number;
}

/** A caller did not supply damage observations. */
export interface DamageNotModelled {
  readonly modelled: false;
}

/** Whether damage is measured, with an immutable snapshot of the four zones if so. */
export type DamageState = DamageNotModelled | { readonly modelled: true; readonly zones: ZoneDamage };

/** The one damage state v1 can report. Shared and frozen: it carries no data. */
export const DAMAGE_NOT_MODELLED: DamageNotModelled = Object.freeze({ modelled: false });

/** A timed contact; recorded structural impacts include zone, energy and point. */
export interface ContactEvent extends Partial<ImpactEvent> {
  /** Simulated time of the contact, seconds. */
  readonly time: number;
}

/** The empty contact list v1 records. Frozen, so a reader cannot append to it. */
export const NO_CONTACTS: readonly ContactEvent[] = Object.freeze([]);

/**
 * One telemetry sample. Units are SI, angles in radians, and frames follow the
 * core: world NED for position and velocity, body X forward / Y right / Z down
 * for the rates.
 */
export interface TelemetryFrame {
  /**
   * The 10 ms sampling boundary this frame belongs to, in simulated seconds.
   * The magnitudes below come from the first state at or past it, so they are at
   * most one core step (4 ms) newer than this stamp.
   */
  readonly time: number;
  /** Position in the world frame (NED), metres. */
  readonly position: Vec3;
  /** Velocity in the world frame (NED), m/s. */
  readonly velocity: Vec3;
  /** Body-to-world attitude. */
  readonly attitude: Quat;
  /** Body angular rates p, q, r in rad/s. */
  readonly rates: Vec3;
  /**
   * Velocity of the air mass in the world frame (NED) at the state's own instant,
   * m/s. Recorded so a diagnosis can cite the wind (ADR-0003) instead of inferring
   * it from the difference between ground speed and airspeed.
   */
  readonly wind: Vec3;
  /** Speed through the air mass, m/s. Never the ground speed. */
  readonly airspeed: number;
  /** Angle of attack, radians, positive with the nose above the flight path. */
  readonly angleOfAttack: number;
  /** Sideslip, radians, positive with the relative wind coming from the right. */
  readonly sideslip: number;
  /**
   * Throttle as applied, 0..1. Recorded in its own right because §3.4 names it
   * as a pilot magnitude; it is the same applied value as `channels.throttle`.
   */
  readonly throttle: number;
  /** The four channel outputs, as applied. */
  readonly channels: ChannelOutputs;
  /** Motor thrust actually produced, newtons. */
  readonly thrust: number;
  /**
   * Normal load factor in g: `-F_z / (m g)` over the non-gravitational force in
   * the body frame (aerodynamics plus thrust). Positive in a normal pull, about
   * +1 in level flight, negative in a pushover.
   */
  readonly loadFactor: number;
  /** Damage measured at the sampled state, if provided by the caller. */
  readonly damage: DamageState;
  /** Impacts observed since the previous sample, in observation order. */
  readonly contacts: readonly ContactEvent[];
}

/** What the recorder needs to turn a state into frames. */
export interface TelemetrySource {
  readonly aircraft: Aircraft;
  /** The air the airspeed and load factor are measured against; still air if omitted. */
  readonly atmosphere?: Atmosphere;
}

/** Optional information from a damage-aware observer. */
export interface TelemetryObservation {
  readonly damage?: ZoneDamage;
  /** Only the impacts from the step that produced the observed state. */
  readonly impacts?: readonly ImpactEvent[];
  /** Preserve the last state and any pending contacts even before the next grid boundary. */
  readonly terminal?: boolean;
}

/**
 * The always-on 5 s recorder. Call `observe` once per physics step, after the
 * step; the recorder drops the oldest frame when the ring is full and never
 * fabricates a frame for a boundary the caller skipped past.
 */
export interface TelemetryRecorder {
  /** Sample `state` at the next 10 ms boundary or on terminal observation. */
  observe(state: FlightState, controls: ControlInputs, observation?: TelemetryObservation): void;
  /** The retained frames, oldest first. A copy: mutating it cannot corrupt the ring. */
  frames(): readonly TelemetryFrame[];
  /** The newest frame, or `undefined` before the first sample. */
  latest(): TelemetryFrame | undefined;
  /** How many frames are retained, 0..`TELEMETRY_CAPACITY`. */
  size(): number;
}

/** A stick axis, held inside +-1. A non-finite input becomes centred. */
function stickOutput(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(1, Math.max(-1, value));
}

/** The throttle, held inside 0..1. A non-finite input becomes closed. */
function leverOutput(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(1, Math.max(0, value));
}

/** The applied channel outputs: the ones the core flies and the frame records. */
function appliedChannels(controls: ControlInputs): ChannelOutputs {
  return {
    aileron: stickOutput(controls.aileron),
    elevator: stickOutput(controls.elevator),
    rudder: stickOutput(controls.rudder),
    throttle: leverOutput(controls.throttle),
  };
}

/** Build the frame for one state, stamped with the sampling boundary it serves. */
function sampleFrame(
  aircraft: Aircraft,
  atmosphere: Atmosphere,
  state: FlightState,
  controls: ControlInputs,
  boundary: number,
  damage: DamageState,
  contacts: readonly ContactEvent[],
): TelemetryFrame {
  // Airspeed is relative to the air mass at the state's own instant; the air is
  // a function of simulated time, so a replay meets the same gust here.
  const wind = atmosphere.windAt(state.time);
  const airspeedBody = rotateWorldToBody(state.attitude, sub(state.velocity, wind));
  const channels = appliedChannels(controls);
  const nonGravityBody = add(
    aerodynamicForce(aircraft, airspeedBody, atmosphere.density),
    vec3(state.thrust, 0, 0),
  );

  return {
    time: boundary,
    position: state.position,
    velocity: state.velocity,
    attitude: state.attitude,
    rates: state.rates,
    wind,
    airspeed: magnitude(airspeedBody),
    angleOfAttack: angleOfAttack(airspeedBody),
    sideslip: sideslipAngle(airspeedBody),
    throttle: channels.throttle,
    channels,
    thrust: state.thrust,
    loadFactor: -nonGravityBody.z / (aircraft.mass.allUpMass * G),
    damage,
    contacts,
  };
}

/** The first grid index at or after `time`, on the 10 ms sampling grid. */
function boundaryIndexFor(time: number): number {
  const index = Math.ceil(time * TELEMETRY_RATE_HZ - TIME_TOLERANCE_SECONDS * TELEMETRY_RATE_HZ);
  return Math.max(0, index);
}

/**
 * Create a recorder for one flight. The grid is absolute simulated time
 * (`n / 100` s from the state's clock), so an initial state that starts off the
 * grid gets its first sample at the next boundary, exactly as a mid-flight
 * observer would.
 */
export function createTelemetryRecorder(source: TelemetrySource): TelemetryRecorder {
  const { aircraft } = source;
  const atmosphere = source.atmosphere ?? STILL_AIR;
  const slots: (TelemetryFrame | undefined)[] = new Array<TelemetryFrame | undefined>(
    TELEMETRY_CAPACITY,
  ).fill(undefined);

  let retained = 0;
  /** Index of the oldest retained frame once the ring is full. */
  let oldest = 0;
  /** The next 10 ms boundary to serve, or -1 before the first observation. */
  let nextBoundary = -1;
  let pendingContacts: ContactEvent[] = [];

  const push = (frame: TelemetryFrame): void => {
    if (retained < TELEMETRY_CAPACITY) {
      slots[(oldest + retained) % TELEMETRY_CAPACITY] = frame;
      retained += 1;
      return;
    }
    // Full: the new frame takes the oldest slot and the window rolls forward.
    slots[oldest] = frame;
    oldest = (oldest + 1) % TELEMETRY_CAPACITY;
  };

  return {
    observe(state, controls, observation) {
      if (observation?.impacts !== undefined) {
        for (const impact of observation.impacts) pendingContacts.push({ ...impact, time: state.time });
      }
      if (nextBoundary < 0) {
        nextBoundary = boundaryIndexFor(state.time);
      }

      let boundary = nextBoundary / TELEMETRY_RATE_HZ;
      // An observation that jumped past a whole step means the caller skipped
      // steps: realign to the grid at this state instead of emitting a burst of
      // stale frames for boundaries no state exists for.
      if (state.time + TIME_TOLERANCE_SECONDS > boundary + TELEMETRY_MAX_STALENESS_SECONDS) {
        nextBoundary = boundaryIndexFor(state.time);
        boundary = nextBoundary / TELEMETRY_RATE_HZ;
      }

      const reachedBoundary = state.time + TIME_TOLERANCE_SECONDS >= boundary;
      if (!reachedBoundary && !observation?.terminal) return;

      const zones = observation?.damage;
      const damage: DamageState = zones === undefined ? DAMAGE_NOT_MODELLED : { modelled: true, zones };
      const effective = zones === undefined ? aircraft : degradedAircraft(aircraft, zones);
      const contacts = pendingContacts.length === 0 ? NO_CONTACTS : pendingContacts;
      push(sampleFrame(effective, atmosphere, state, controls, reachedBoundary ? boundary : state.time, damage, contacts));
      if (pendingContacts.length > 0) pendingContacts = [];
      if (reachedBoundary) nextBoundary += 1;
    },

    frames() {
      const ordered: TelemetryFrame[] = [];
      for (let index = 0; index < retained; index += 1) {
        const frame = slots[(oldest + index) % TELEMETRY_CAPACITY];
        if (frame !== undefined) {
          ordered.push(frame);
        }
      }
      return ordered;
    },

    latest() {
      if (retained === 0) {
        return undefined;
      }
      return slots[(oldest + retained - 1) % TELEMETRY_CAPACITY];
    },

    size() {
      return retained;
    },
  };
}
