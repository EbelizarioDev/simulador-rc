/**
 * The browser's one link to the core: the airframe, the strip, the air and the
 * instrument readings.
 *
 * This file holds **no physics**. Every motion the pilot sees comes from
 * `stepWithDamage()` at the core's fixed 1/250 s step (see `loop.ts` for the accumulator),
 * and every number the HUD shows is read back out of the state the core returned.
 * The viewer draws that state; it never integrates anything, so there is exactly
 * one trajectory in the viewer; the terminal demo uses the same aircraft without
 * opting into impact damage.
 *
 * It is a sibling of `tools/demo/flight.ts` and not a reuse of it: both read the
 * same airframe data — through `src/data/aircraft/registry.ts` now — but the demo's
 * reader and the browser's are separate entry points. The strip, the wind and the
 * readings are otherwise the same — the wind seed, the mean, the turbulence and the
 * lift-off threshold are copied, and `tests/render/readings.test.ts` holds the two
 * copies to the same numbers.
 *
 * **The airframe is a value, not a constant.** `AppFlight` holds the airframe it is
 * handed and `selectAircraft` swaps it, putting the new one back on the strip at
 * rest — so the model the owner picked is the model whose data, gear, HUD and
 * physics he gets (S6). `AIRCRAFT` below is the outermost edge's default (the page
 * opens on the registry's first entry); nothing inside reads it behind the
 * caller's back.
 *
 * The world frame is NED, so the ground is the plane `z = 0`, altitude is `-z`,
 * and the airframe starts at the origin with its nose along +X: north, heading
 * 360/000, the same strip the terminal demo uses.
 */

import { STILL_AIR, gustyAir, type Atmosphere } from '../core/atmosphere';
import { thrustAvailableNewtons, type Aircraft } from '../core/aircraft';
import { createDamageState, degradedAircraft, hasCriticalDamage, hasLostPropeller, stepWithDamage, type ImpactEvent } from '../core/damage';
import { NEUTRAL_CONTROLS, type ControlInputs } from '../core/forces';
import { DOWN, RIGHT, quatFromAxisAngle, vec3, type Vec3 } from '../core/frames';
import { restHeight, restingPitchRad } from '../core/ground';
import { initialState, type FlightState } from '../core/simulation';
import { defaultAircraft } from '../data/aircraft/registry';
import type { LessonStartPlacement } from '../lessons/lesson';
import { createTelemetryRecorder, type TelemetryRecorder } from '../sim/telemetry';
import { configurationEntryOf } from './configuration';
import { readingsFrom, type Readings } from './readings';

/**
 * The airframe the page opens with, loaded and frozen by the registry.
 *
 * This is the outermost edge's default and nothing more: every function and class
 * below takes the airframe it is given, so this constant is the model the viewer
 * starts on, never the one everything secretly flies.
 */
export const AIRCRAFT: Aircraft = defaultAircraft().aircraft;

/** The strip runs north: +X of the world frame, so the heading is 360/000. */
export const STRIP_HEADING_DEGREES = 0;

/** The same heading in the units the core and the diagnosis measure angles in: radians clockwise from north. */
export const STRIP_HEADING_RAD = (STRIP_HEADING_DEGREES * Math.PI) / 180;

/**
 * The wind the viewer offers: a steady 2.5 m/s from the west (toward east, world
 * +Y) with seeded gusts of 1.5 m/s RMS per axis, exactly as the terminal demo
 * offers it. Same seed every run, because `gustyAir` is a function of simulated
 * time and not of a hidden generator.
 */
export const WIND_SEED = 7;
export const WIND_MEAN: Vec3 = vec3(0, 2.5, 0);
export const WIND_TURBULENCE = 1.5;

/** The air when wind is on. */
export function windyAir(): Atmosphere {
  return gustyAir({ seed: WIND_SEED, mean: WIND_MEAN, turbulence: WIND_TURBULENCE });
}

/**
 * At rest on its wheels, at the origin, nose down the strip.
 *
 * The attitude is the gear's own rest pose rather than level: a tricycle rests
 * level and this is the identity rotation on the Ranger, while a taildragger rests
 * nose-up on its tail wheel and placed level would start with that wheel below the
 * strip — the ground solver then has a penetration to resolve and the airframe is
 * kicked off it. Derived from the stations, so the two cannot disagree.
 */
export function stripState(aircraft: Aircraft): FlightState {
  return initialState({
    position: vec3(0, 0, -restHeight(aircraft)),
    attitude: quatFromAxisAngle(RIGHT, restingPitchRad(aircraft)),
  });
}

/** One viewer flight: the core's state, the stick it is handed, and the air. */
export class AppFlight {
  /** The airframe being flown. Swapped by `selectAircraft`, never edited in place. */
  aircraft: Aircraft;

  state: FlightState;

  private zoneDamage = createDamageState();
  private stepImpacts: readonly ImpactEvent[] = [];
  private recorder: TelemetryRecorder;
  private thresholdScale: number;

  controls: ControlInputs = NEUTRAL_CONTROLS;

  brakes = 0;

  private air: Atmosphere = STILL_AIR;

  private windy = false;

  /**
   * Start on `aircraft` — the viewer's own by default, which is the outermost
   * edge's choice — in the air the caller asked for.
   */
  constructor(windOn = false, aircraft: Aircraft = AIRCRAFT) {
    this.aircraft = aircraft;
    this.windy = windOn;
    this.air = windOn ? windyAir() : STILL_AIR;
    this.state = stripState(aircraft);
    this.thresholdScale = configurationEntryOf(aircraft)?.damageThresholdProxy ?? 1;
    this.recorder = this.startRecording();
  }

  get damage() { return this.zoneDamage; }

  /** Impacts of the last integrated step (the terminal step is retained on crash). */
  get impacts(): readonly ImpactEvent[] { return this.stepImpacts; }

  get crashed(): boolean { return hasCriticalDamage(this.zoneDamage); }

  get propellerLost(): boolean { return hasLostPropeller(this.zoneDamage); }

  get telemetry(): Pick<TelemetryRecorder, 'frames' | 'latest' | 'size'> { return this.recorder; }

  private startRecording(): TelemetryRecorder {
    const recorder = createTelemetryRecorder({
      aircraft: this.aircraft,
      // Still and gusty air use the same density; follow wind toggles mid-flight.
      atmosphere: { density: this.air.density, windAt: (time) => this.air.windAt(time) },
    });
    recorder.observe(this.state, this.controls, { damage: this.zoneDamage });
    return recorder;
  }

  get windOn(): boolean {
    return this.windy;
  }

  /** The air the airframe is flying through right now. */
  get atmosphere(): Atmosphere {
    return this.air;
  }

  setWind(on: boolean): void {
    this.windy = on;
    this.air = on ? windyAir() : STILL_AIR;
  }

  /** Back to the strip, at rest, sticks centred: what `R` does. */
  reset(): void {
    this.begin(stripState(this.aircraft));
  }

  /**
   * Start in the air at the placement a lesson declares: level, on its heading, at its speed over the
   * ground (still air), sticks centred, no damage — and a **fresh telemetry recording** that begins
   * there, so the attempt's first recorded frame is the placement at t = 0, never the strip.
   *
   * A placement that declares a `throttle` starts the aircraft **already trimmed at cruise**: the lever
   * is handed to the core on the first frame and the state's thrust is the steady value that lever
   * commands at the start speed (`thrustAvailableNewtons`), not 0 spooling up with the motor's lag. So
   * the aircraft does not sag for the first fraction of a second of an attempt whose lesson begins at
   * cruise power, and the pilot corrects rather than finds the lever. A placement with no throttle
   * keeps the old start exactly: lever at 0 and no thrust, which is how lessons 3 and 4 begin.
   */
  startAt(start: LessonStartPlacement): void {
    const heading = start.headingDeg * Math.PI / 180;
    const throttle = start.throttle ?? 0;
    const controls: ControlInputs = { ...NEUTRAL_CONTROLS, throttle };
    this.begin(
      initialState({
        position: vec3(start.northM, start.eastM, -start.heightM),
        velocity: vec3(start.airspeedMs * Math.cos(heading), start.airspeedMs * Math.sin(heading), 0),
        attitude: quatFromAxisAngle(DOWN, heading),
        thrust: thrustAvailableNewtons(this.aircraft, throttle, start.airspeedMs),
      }),
      controls,
    );
  }

  /**
   * The state a flight begins from: the controls it begins with (centred by default), brakes off, no
   * damage, a new recording. The recording starts after the controls are applied, so its first frame
   * carries the lever the flight actually begins at.
   */
  private begin(state: FlightState, controls: ControlInputs = NEUTRAL_CONTROLS): void {
    this.state = state;
    this.controls = controls;
    this.brakes = 0;
    this.zoneDamage = createDamageState();
    this.stepImpacts = [];
    this.recorder = this.startRecording();
  }

  /**
   * Fly another airframe, and put it back on the strip at rest to start.
   *
   * Selecting an aircraft is not a reskin: the state the previous one was in is
   * the previous one's, so none of it is carried across. The reset runs *after* the
   * swap, which is what puts the new airframe on **its own** gear at its own rest
   * attitude — a taildragger rests nose-up where the Ranger rests level — with the
   * sticks centred and the flaps up. A lever position the new aircraft does not
   * declare is therefore never handed to it.
   */
  selectAircraft(aircraft: Aircraft): void {
    this.aircraft = aircraft;
    this.thresholdScale = configurationEntryOf(aircraft)?.damageThresholdProxy ?? 1;
    this.reset();
  }

  /** One core step, at the core's own fixed step. The viewer's whole physics path. */
  stepOnce(): void {
    if (this.crashed) return;
    const { state, damage, impacts } = stepWithDamage(
      this.aircraft, this.state, this.controls, this.zoneDamage, this.air, this.brakes, this.thresholdScale,
    );
    this.state = state;
    this.zoneDamage = damage;
    this.stepImpacts = impacts;
    this.recorder.observe(state, this.controls, { damage, impacts, terminal: this.crashed });
  }

  /** The instruments, read off the state the core just returned. */
  readings(): Readings {
    return readingsFrom(degradedAircraft(this.aircraft, this.zoneDamage), this.state, this.controls, this.brakes, this.air);
  }
}
