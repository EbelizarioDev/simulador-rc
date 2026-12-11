import { describe, expect, it } from 'vitest';

import { maxStaticThrust } from '../../src/core/aircraft';
import {
  createDamageState,
  degradedAircraft,
  hasCriticalDamage,
  recordImpact,
  stepWithDamage,
} from '../../src/core/damage';
import { NEUTRAL_CONTROLS } from '../../src/core/forces';
import { quatFromAxisAngle, rotateBodyToWorld, vec3 } from '../../src/core/frames';
import { restHeight } from '../../src/core/ground';
import { initialState, step } from '../../src/core/simulation';
import { aircraftById, defaultAircraft } from '../../src/data/aircraft/registry';
import zones from '../../src/data/damage/zones.json';

const { aircraft } = defaultAircraft();

describe('structural impact damage', () => {
  it.each(['wing', 'gear', 'motorMount', 'propeller', 'tail'] as const)(
    '%s has its own energy threshold, accumulates above it, and saturates',
    (zone) => {
      const intact = createDamageState();
      const threshold = zones[zone].thresholdJ;
      expect(recordImpact(intact, zone, threshold)).toBe(intact);
      expect(recordImpact(intact, zone, threshold / 2)).toBe(intact);
      expect(recordImpact(intact, zone, Infinity)).toBe(intact);
      const damaged = recordImpact(intact, zone, 1.5 * threshold);
      expect(damaged).toEqual({ ...intact, [zone]: expect.closeTo(0.5, 12) });
      const twice = recordImpact(damaged, zone, 1.25 * threshold);
      expect(twice).toEqual({ ...intact, [zone]: expect.closeTo(0.75, 12) });
      const broken = recordImpact(twice, zone, 5 * threshold);
      expect(broken).toEqual({ ...intact, [zone]: 1 });
      expect(hasCriticalDamage(broken)).toBe(zone === 'motorMount');
      expect(hasCriticalDamage(damaged)).toBe(false);
      expect(createDamageState()).toEqual({
        wing: 0,
        gear: 0,
        propeller: 0,
        motorMount: 0,
        tail: 0,
      });
    },
  );

  it('scales the energy threshold for more brittle structures', () => {
    const intact = createDamageState();
    const impactJ = zones.wing.thresholdJ;
    expect(recordImpact(intact, 'wing', impactJ)).toBe(intact);
    expect(recordImpact(intact, 'wing', impactJ, 0.7).wing).toBeCloseTo(1 / 0.7 - 1);
  });

  it('derives power, lift, drag and ground degradation from the pristine airframe', () => {
    const intact = createDamageState();
    expect(degradedAircraft(aircraft, intact)).toBe(aircraft);
    const worn = degradedAircraft(aircraft, { wing: 0.5, gear: 0.5, propeller: 0.5, motorMount: 0.5, tail: 0 });
    expect(maxStaticThrust(worn)).toBeLessThan(maxStaticThrust(aircraft));
    expect(worn.lift.clMax).toBeLessThan(aircraft.lift.clMax);
    expect(worn.drag.cd0).toBeGreaterThan(aircraft.drag.cd0);
    expect(worn.gear.rollingResistanceCoefficient).toBeGreaterThan(aircraft.gear.rollingResistanceCoefficient);
    expect(worn.mass).toBe(aircraft.mass);
    for (const zone of ['propeller', 'motorMount'] as const) {
      expect(maxStaticThrust(degradedAircraft(aircraft, { ...intact, [zone]: 1 }))).toBe(0);
    }
    expect(degradedAircraft(aircraft, intact)).toBe(aircraft);
  });

  /**
   * The fifth zone's parameter deltas, and nothing else: a damaged tail is a bent elevator and
   * rudder hinge line, so what it costs is **control effectiveness** — the derivatives the model
   * already builds from `elevatorEffectiveness` and `rudderEffectiveness`.
   *
   * It must not leak into the four zones' numbers: the wings, the gear, the prop and the motor
   * mount are untouched by a tail strike, and the mass distribution does not move (no debris, no
   * departure of a surface, per plan R5's «parameter deltas only, per flight»).
   */
  it('costs elevator and rudder effectiveness when the tail is damaged, and nothing else', () => {
    const bent = degradedAircraft(aircraft, { ...createDamageState(), tail: 0.5 });
    expect(bent.derivatives.elevatorEffectiveness).toBeLessThan(
      aircraft.derivatives.elevatorEffectiveness,
    );
    expect(bent.derivatives.rudderEffectiveness).toBeLessThan(
      aircraft.derivatives.rudderEffectiveness,
    );
    // Half severity is half the loss, and the loss is the zone's own declared fraction.
    expect(bent.derivatives.elevatorEffectiveness).toBeCloseTo(
      aircraft.derivatives.elevatorEffectiveness * (1 - 0.5 * zones.tail.degradation.elevatorLoss),
      12,
    );
    // Everything a tail strike does not touch is the pristine airframe.
    expect(bent.lift).toStrictEqual(aircraft.lift);
    expect(bent.drag).toStrictEqual(aircraft.drag);
    expect(bent.thrust).toStrictEqual(aircraft.thrust);
    expect(bent.gear).toStrictEqual(aircraft.gear);
    expect(bent.pointMasses).toStrictEqual(aircraft.pointMasses);
    expect(bent.mass).toBe(aircraft.mass);
    expect(hasCriticalDamage({ ...createDamageState(), tail: 1 })).toBe(false);
  });

  it('reduces actual thrust with a damaged prop and removes residual thrust and slipstream when lost', () => {
    const intact = createDamageState();
    const partial = recordImpact(intact, 'propeller', zones.propeller.thresholdJ * 1.5);
    const lost = recordImpact(partial, 'propeller', 10);
    const start = initialState({ position: vec3(0, 0, -20), velocity: vec3(8, 0, 0), thrust: maxStaticThrust(aircraft) });
    const open = { ...NEUTRAL_CONTROLS, throttle: 1, elevator: 0.2 };
    const healthy = stepWithDamage(aircraft, start, open, intact);
    const worn = stepWithDamage(aircraft, start, open, partial);
    expect(worn.state.thrust).toBeGreaterThan(0);
    expect(worn.state.thrust).toBeLessThan(healthy.state.thrust);
    expect(stepWithDamage(aircraft, start, open, lost).state).toEqual(
      step(aircraft, { ...start, thrust: 0 }, { ...open, throttle: 0 }),
    );
  });

  it('preserves the old step result when airborne or rolling without an impact', () => {
    const intact = createDamageState();
    for (const z of [-20, -restHeight(aircraft)]) {
      const flight = initialState({ position: vec3(0, 0, z), velocity: vec3(3, 0, 0) });
      expect(stepWithDamage(aircraft, flight, NEUTRAL_CONTROLS, intact)).toEqual({
        state: step(aircraft, flight, NEUTRAL_CONTROLS),
        damage: intact,
        impacts: [],
      });
    }
  });

  it.each([0.5, 5])('resolves a direct nose contact at %s m/s without confusing it with the propeller', (speed) => {
    const flight = initialState({
      position: vec3(0, 0, speed < 1 ? -0.523 : -0.53),
      attitude: quatFromAxisAngle(vec3(0, 1, 0), -Math.PI / 2),
      velocity: vec3(0, 0, speed),
      thrust: 2,
    });
    const intact = createDamageState();
    const result = stepWithDamage(aircraft, flight, NEUTRAL_CONTROLS, intact);
    expect(result.impacts.map(({ zone }) => zone)).toEqual(['motorMount']);
    expect(result.impacts[0]?.point.z).toBe(0);
    expect(result.state.velocity.z).toBeLessThan(step(aircraft, flight, NEUTRAL_CONTROLS).velocity.z);
    expect(result.damage).toEqual({ ...intact, motorMount: speed < 1 ? 0 : 1 });
    expect(hasCriticalDamage(result.damage)).toBe(speed > 1);
    expect(result.state.thrust === 0).toBe(speed > 1);
  });

  it('scores a hard wheel touchdown without applying a second wheel impulse', () => {
    const flight = initialState({
      position: vec3(0, 0, -restHeight(aircraft) - 0.006),
      velocity: vec3(0, 0, 5),
    });
    const intact = createDamageState();
    const result = stepWithDamage(aircraft, flight, NEUTRAL_CONTROLS, intact);
    expect(result.impacts.map(({ zone }) => zone)).toEqual(['gear']);
    expect(result.impacts[0]?.energyJ).toBeGreaterThan(zones.gear.thresholdJ);
    expect(result.damage).toEqual({ ...intact, gear: 1 });
    expect(result.state).toEqual(step(aircraft, flight, NEUTRAL_CONTROLS));
  });
});

/**
 * A tail strike: the fifth zone, scored at the point the aft fuselage actually reaches.
 *
 * The Ranger declares a tail hard point (S10), so `step` resolves a contact there and the damage
 * model scores the same event the wheels are scored on: the normal approach lost between the two
 * steps at that point, through the full inertia tensor. The energy scales with the square of the
 * approach speed, so a strike and a touch are far apart — which is the whole test below.
 */
describe('a tail strike', () => {
  /** Level, with the aft-fuselage hard point `gapM` above the plane, arriving at `sinkMs`. */
  function tailArrival(gapM: number, sinkMs: number) {
    const point = aircraft.tailHardPoint;
    if (point === undefined) throw new Error('the Ranger declares no tail hard point');
    // Tail-first: pitched 20 deg nose-up, well past the tail-touch angle, so the tail cap
    // is the lowest point of the airframe and nothing else (wheels, propeller) is near the strip.
    const attitude = quatFromAxisAngle(vec3(0, 1, 0), (20 * Math.PI) / 180);
    const tailBelowCg = rotateBodyToWorld(attitude, point.offset).z;
    return initialState({
      position: vec3(0, 0, -(tailBelowCg + gapM)),
      attitude,
      velocity: vec3(0, 0, sinkMs),
    });
  }

  it('scores no tail strike on an airframe arriving on its back', () => {
    const point = aircraft.tailHardPoint!;
    const attitude = quatFromAxisAngle(vec3(1, 0, 0), (170 * Math.PI) / 180);
    const state = initialState({
      position: vec3(0, 0, -(rotateBodyToWorld(attitude, point.offset).z + 0.0005)),
      attitude,
      velocity: vec3(0, 0, 4),
    });
    const result = stepWithDamage(aircraft, state, NEUTRAL_CONTROLS, createDamageState());
    expect(result.damage.tail).toBe(0);
  });

  it('scores nothing on a tail-first arrival when the airframe declares no hard point (the PA-18)', () => {
    // "Solo el Ranger": the Cub has no tail hard point, so a tail-first arrival scores no zone at
    // all; the solver invents no contact and the model no damage (independent verification, L15).
    const { aircraft: cub } = aircraftById('pa18-super-cub-1700');
    const attitude = quatFromAxisAngle(vec3(0, 1, 0), (20 * Math.PI) / 180);
    const state = initialState({
      position: vec3(0, 0, -(rotateBodyToWorld(attitude, vec3(-0.6, 0, 0.02)).z + 0.0005)),
      attitude,
      velocity: vec3(0, 0, 4),
    });
    const result = stepWithDamage(cub, state, NEUTRAL_CONTROLS, createDamageState());
    expect(result.impacts).toEqual([]);
    expect(result.damage).toEqual(createDamageState());
  });

  it('scores a hard tail strike on the tail and only on the tail', () => {
    const intact = createDamageState();
    const result = stepWithDamage(aircraft, tailArrival(0.0005, 4), NEUTRAL_CONTROLS, intact);
    expect(result.impacts.map(({ zone }) => zone)).toEqual(['tail']);
    expect(result.impacts[0]?.energyJ).toBeGreaterThan(zones.tail.thresholdJ);
    expect(result.impacts[0]?.point.z).toBeCloseTo(0, 6);
    expect(result.damage.tail).toBeGreaterThan(0);
    // The four zones the model had before are untouched by a tail arrival.
    expect(result.damage).toEqual({
      wing: 0,
      gear: 0,
      propeller: 0,
      motorMount: 0,
      tail: result.damage.tail,
    });
    // The contact is the ground solver's, so the strike must not be paid for twice: the state is
    // exactly the one `step` returns for the same input.
    expect(result.state).toEqual(step(aircraft, tailArrival(0.0005, 4), NEUTRAL_CONTROLS));
  });

  it('leaves a gentle tail touch alone', () => {
    const intact = createDamageState();
    const result = stepWithDamage(aircraft, tailArrival(0.0005, 0.4), NEUTRAL_CONTROLS, intact);
    expect(result.impacts).toEqual([]);
    expect(result.damage).toBe(intact);
  });

  it('scores more the harder the tail arrives', () => {
    const intact = createDamageState();
    const soft = stepWithDamage(aircraft, tailArrival(0.0005, 2.5), NEUTRAL_CONTROLS, intact);
    const hard = stepWithDamage(aircraft, tailArrival(0.0005, 4), NEUTRAL_CONTROLS, intact);
    expect(soft.damage.tail).toBeGreaterThan(0);
    expect(hard.damage.tail).toBeGreaterThan(soft.damage.tail);
  });
});
