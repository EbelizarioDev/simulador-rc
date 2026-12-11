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
import { quatFromAxisAngle, vec3 } from '../../src/core/frames';
import { restHeight } from '../../src/core/ground';
import { initialState, step } from '../../src/core/simulation';
import { defaultAircraft } from '../../src/data/aircraft/registry';
import zones from '../../src/data/damage/zones.json';

const { aircraft } = defaultAircraft();

describe('structural impact damage', () => {
  it.each(['wing', 'gear', 'motorMount', 'propeller'] as const)(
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
      expect(createDamageState()).toEqual({ wing: 0, gear: 0, propeller: 0, motorMount: 0 });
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
    const worn = degradedAircraft(aircraft, { wing: 0.5, gear: 0.5, propeller: 0.5, motorMount: 0.5 });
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
