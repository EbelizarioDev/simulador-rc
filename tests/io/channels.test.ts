import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import {
  deflectionRad,
  flownDeflectionRad,
  validateAircraft,
  type Aircraft,
} from '../../src/core/aircraft';
import {
  EXPO_INITIAL,
  RATCHET_RATE_PER_SECOND,
  TRIM_LIMIT,
  ThrottleRatchet,
  applyExpo,
  consoleControlInputs,
  dualRateFactor,
  radioControlInputs,
  shapeStick,
  type ConsoleChannels,
  type DualRate,
  type RadioChannels,
  type StickAxis,
} from '../../src/io/channels';

const RAW = readFileSync(
  new URL('../../src/data/aircraft/ranger-v2-1220.json', import.meta.url),
  'utf8',
);

const TAILDRAGGER_RAW = readFileSync(
  new URL('../../src/data/aircraft/pa18-super-cub-1700.json', import.meta.url),
  'utf8',
);

/** The Ranger: its control throws are the manual's published dual-rate table. */
function ranger(): Aircraft {
  return validateAircraft(JSON.parse(RAW));
}

/** The PA-18: placeholder throws scaled from that same table, same flown rates. */
function cub(): Aircraft {
  return validateAircraft(JSON.parse(TAILDRAGGER_RAW));
}

const AXES: readonly StickAxis[] = ['aileron', 'elevator', 'rudder'];

/** A radio's four normalized channels: three sticks and the physical throttle. */
function radio(overrides: Partial<RadioChannels> = {}): RadioChannels {
  return { aileron: 0, elevator: 0, rudder: 0, throttle: 0, ...overrides };
}

/** A console's four normalized channels: three sticks and the throttle stick. */
function consoleStick(overrides: Partial<ConsoleChannels> = {}): ConsoleChannels {
  return { aileron: 0, elevator: 0, rudder: 0, throttleStick: 0, ...overrides };
}

describe('expo curve', () => {
  it('is the standard cubic at the declared 30 %', () => {
    expect(EXPO_INITIAL).toBe(0.3);
    expect(applyExpo(0.5)).toBeCloseTo(0.3875, 12);
    expect(applyExpo(0.25)).toBeCloseTo(0.1796875, 12);
    expect(applyExpo(0.75)).toBeCloseTo(0.6515625, 12);
  });

  it('preserves zero, both endpoints and the sign of every input', () => {
    expect(applyExpo(0)).toBe(0);
    expect(applyExpo(1)).toBe(1);
    expect(applyExpo(-1)).toBe(-1);
    for (const stick of [0.1, 0.25, 0.37, 0.5, 0.9, 1]) {
      expect(applyExpo(-stick)).toBe(-applyExpo(stick));
      expect(Math.sign(applyExpo(-stick))).toBe(-1);
      expect(Math.sign(applyExpo(stick))).toBe(1);
    }
  });

  it('is the identity at expo 0 and the pure cube at expo 1', () => {
    expect(applyExpo(0.37, 0)).toBe(0.37);
    expect(applyExpo(0.5, 1)).toBe(0.125);
  });

  it('is monotone over the whole travel', () => {
    let previous = -Infinity;
    for (let step = -20; step <= 20; step += 1) {
      const output = applyExpo(step / 20);
      expect(output).toBeGreaterThan(previous);
      previous = output;
    }
  });

  it('clamps the stick into -1..1 before the curve', () => {
    expect(applyExpo(2)).toBe(1);
    expect(applyExpo(-3)).toBe(-1);
    expect(applyExpo(Number.NaN)).toBe(0);
    expect(applyExpo(Number.POSITIVE_INFINITY)).toBe(0);
    expect(applyExpo(Number.NEGATIVE_INFINITY)).toBe(0);
  });

  it('clamps an out-of-range expo into 0..1 and falls back to the declared one', () => {
    expect(applyExpo(0.5, 5)).toBe(0.125);
    expect(applyExpo(0.5, -2)).toBe(0.5);
    expect(applyExpo(0.5, Number.NaN)).toBeCloseTo(0.3875, 12);
  });
});

describe('dual rate from the airframe throws', () => {
  it('reads the Ranger dual-rate table as the ratio of deflected angles', () => {
    const aircraft = ranger();
    expect(dualRateFactor(aircraft, 'aileron', 'high')).toBeCloseTo(1.2525323372203478, 12);
    expect(dualRateFactor(aircraft, 'elevator', 'high')).toBeCloseTo(1.509006590697084, 12);
    expect(dualRateFactor(aircraft, 'rudder', 'low')).toBeCloseTo(0.7977362748145124, 12);
  });

  it('reads the PA-18 throws the same way', () => {
    const aircraft = cub();
    expect(dualRateFactor(aircraft, 'aileron', 'high')).toBeCloseTo(1.2766056146233824, 12);
    expect(dualRateFactor(aircraft, 'elevator', 'high')).toBeCloseTo(1.5131893139315178, 12);
    expect(dualRateFactor(aircraft, 'rudder', 'low')).toBeCloseTo(0.8061855732900939, 12);
  });

  it('is the ratio the core derives, not the ratio of the millimetres', () => {
    const aircraft = ranger();
    for (const axis of AXES) {
      for (const rate of ['low', 'high'] as const) {
        expect(dualRateFactor(aircraft, axis, rate)).toBe(
          deflectionRad(aircraft, axis, rate) / flownDeflectionRad(aircraft, axis),
        );
      }
    }
    // 15 mm over 10 mm is 1.5; the angles are 0.2526802 / 0.1674481 rad.
    expect(dualRateFactor(aircraft, 'elevator', 'high')).not.toBeCloseTo(1.5, 4);
  });

  it('keeps the flown rate at exactly full throw, so today’s behaviour is the default', () => {
    for (const aircraft of [ranger(), cub()]) {
      for (const axis of AXES) {
        expect(dualRateFactor(aircraft, axis, aircraft.control.flownRate[axis])).toBe(1);
        expect(shapeStick(aircraft, axis, 1)).toBe(1);
        expect(shapeStick(aircraft, axis, -1)).toBe(-1);
      }
    }
  });

  it('falls back to the flown rate for a rate the core does not declare', () => {
    const aircraft = ranger();
    const unknown = 'medium' as unknown as DualRate;
    expect(dualRateFactor(aircraft, 'elevator', unknown)).toBe(1);
    expect(shapeStick(aircraft, 'elevator', 0.5, { rate: { elevator: unknown } })).toBeCloseTo(
      0.3875,
      12,
    );
  });

  it('selects the other declared rate per axis', () => {
    const aircraft = ranger();
    // Rudder flies high rate, so its low rate is the reachable reduction: exactly
    // the published low throw over the flown high one.
    expect(shapeStick(aircraft, 'rudder', 0.5, { rate: { rudder: 'low' } })).toBeCloseTo(
      0.3875 * 0.7977362748145124,
      12,
    );
  });
});

describe('trim', () => {
  it('offsets the surface by the requested fraction of full travel', () => {
    expect(TRIM_LIMIT).toBe(0.2);
    const aircraft = ranger();
    expect(shapeStick(aircraft, 'elevator', 0, { trim: { elevator: 0.1 } })).toBeCloseTo(0.1, 12);
    expect(shapeStick(aircraft, 'elevator', 0, { trim: { elevator: -0.1 } })).toBeCloseTo(
      -0.1,
      12,
    );
  });

  it('holds the requested trim inside +-20 %', () => {
    const aircraft = ranger();
    expect(shapeStick(aircraft, 'elevator', 0, { trim: { elevator: 0.5 } })).toBeCloseTo(0.2, 12);
    expect(shapeStick(aircraft, 'elevator', 0, { trim: { elevator: -0.5 } })).toBeCloseTo(
      -0.2,
      12,
    );
    expect(shapeStick(aircraft, 'aileron', 0, { trim: { aileron: 1 } })).toBeCloseTo(0.2, 12);
  });

  it('clamps the trimmed sum at full deflection', () => {
    const aircraft = ranger();
    expect(shapeStick(aircraft, 'elevator', 1, { trim: { elevator: 0.2 } })).toBe(1);
    expect(shapeStick(aircraft, 'elevator', -1, { trim: { elevator: -0.2 } })).toBe(-1);
  });

  it('is zero for an axis nobody trimmed, and for a trim it cannot read', () => {
    const aircraft = ranger();
    expect(shapeStick(aircraft, 'aileron', 0, { trim: { elevator: 0.2 } })).toBe(0);
    expect(shapeStick(aircraft, 'elevator', 0, { trim: { elevator: Number.NaN } })).toBe(0);
    expect(shapeStick(aircraft, 'rudder', 0)).toBe(0);
  });
});

describe('shaping order', () => {
  it('applies expo, then dual rate, then trim, then the final clamp', () => {
    const aircraft = ranger();
    // expo(0.5) = 0.3875, aileron high rate = 1.2525323372203478, trim = +0.1.
    const expected = 1.2525323372203478 * 0.3875 + 0.1;
    const shaped = shapeStick(aircraft, 'aileron', 0.5, {
      rate: { aileron: 'high' },
      trim: { aileron: 0.1 },
    });
    expect(shaped).toBeCloseTo(expected, 12);
    expect(shaped).toBeCloseTo(0.5853562806728848, 12);
    // The other order — dual rate before expo — would land here instead.
    expect(shaped).not.toBeCloseTo(1.2525323372203478 * 0.5 * 0.7 + 0.3 * (1.2525323372203478 * 0.5) ** 3 + 0.1, 4);
  });

  it('saturates at the core limit for a deflection beyond full travel', () => {
    const aircraft = ranger();
    for (const axis of AXES) {
      expect(shapeStick(aircraft, axis, 5)).toBe(1);
      expect(shapeStick(aircraft, axis, -5)).toBe(-1);
      expect(shapeStick(aircraft, axis, 1.0000001, { expo: 0 })).toBe(1);
    }
  });
});

describe('radio channels', () => {
  it('maps the three sticks in the core signs through the declared shaping', () => {
    const controls = radioControlInputs(
      ranger(),
      radio({ aileron: 0.5, elevator: -0.5, rudder: 0.25, throttle: 0.42 }),
    );
    expect(controls.aileron).toBeCloseTo(0.3875, 12);
    expect(controls.elevator).toBeCloseTo(-0.3875, 12);
    expect(controls.rudder).toBeCloseTo(0.1796875, 12);
    expect(controls.throttle).toBeCloseTo(0.42, 12);
  });

  it('keeps the sign of every channel: right, pull and right pedal are positive', () => {
    const controls = radioControlInputs(ranger(), radio({ aileron: 0.3, elevator: 0.3, rudder: 0.3 }));
    expect(controls.aileron).toBeGreaterThan(0);
    expect(controls.elevator).toBeGreaterThan(0);
    expect(controls.rudder).toBeGreaterThan(0);
    const opposite = radioControlInputs(
      ranger(),
      radio({ aileron: -0.3, elevator: -0.3, rudder: -0.3 }),
    );
    expect(opposite.aileron).toBe(-controls.aileron);
    expect(opposite.elevator).toBe(-controls.elevator);
    expect(opposite.rudder).toBe(-controls.rudder);
  });

  it('passes the physical throttle straight through, clamped to 0..1', () => {
    expect(radioControlInputs(ranger(), radio({ throttle: 0.75 })).throttle).toBe(0.75);
    expect(radioControlInputs(ranger(), radio({ throttle: 1.5 })).throttle).toBe(1);
    expect(radioControlInputs(ranger(), radio({ throttle: -0.5 })).throttle).toBe(0);
    expect(radioControlInputs(ranger(), radio({ throttle: Number.NaN })).throttle).toBe(0);
  });

  it('centres an unusable stick rather than guessing a position', () => {
    const controls = radioControlInputs(
      ranger(),
      radio({ aileron: Number.NaN, elevator: Number.POSITIVE_INFINITY }),
    );
    expect(controls.aileron).toBe(0);
    expect(controls.elevator).toBe(0);
  });

  it('leaves the flap lever to the keyboard, which owns it', () => {
    expect(radioControlInputs(ranger(), radio()).flap).toBeUndefined();
  });
});

describe('console virtual throttle ratchet', () => {
  it('raises the held throttle while the stick is up, at the declared rate', () => {
    expect(RATCHET_RATE_PER_SECOND).toBe(1);
    const ratchet = new ThrottleRatchet();
    expect(ratchet.throttle).toBe(0);
    expect(ratchet.update(1, 0.25)).toBeCloseTo(0.25, 12);
    expect(ratchet.update(0.5, 0.5)).toBeCloseTo(0.5, 12);
    expect(ratchet.throttle).toBeCloseTo(0.5, 12);
  });

  it('holds the value exactly when the stick returns to centre', () => {
    const ratchet = new ThrottleRatchet();
    ratchet.update(1, 0.5);
    expect(ratchet.update(0, 1)).toBe(0.5);
    expect(ratchet.update(0, 60)).toBe(0.5);
    expect(ratchet.update(0, 0.016)).toBe(0.5);
  });

  it('lowers the held throttle on stick down', () => {
    const ratchet = new ThrottleRatchet(0.5);
    expect(ratchet.update(-1, 0.25)).toBeCloseTo(0.25, 12);
    expect(ratchet.update(-0.5, 0.25)).toBeCloseTo(0.125, 12);
  });

  it('stops at closed and at open throttle', () => {
    const ratchet = new ThrottleRatchet();
    expect(ratchet.update(1, 5)).toBe(1);
    expect(ratchet.update(1, 5)).toBe(1);
    expect(ratchet.update(-1, 0.5)).toBe(0.5);
    expect(ratchet.update(-1, 5)).toBe(0);
    expect(ratchet.update(-1, 5)).toBe(0);
    expect(ratchet.update(0.25, 0.2)).toBeCloseTo(0.05, 12);
  });

  it('rejects a stick it cannot read and leaves the held value unchanged', () => {
    const ratchet = new ThrottleRatchet(0.5);
    expect(ratchet.update(Number.NaN, 1)).toBe(0.5);
    expect(ratchet.update(Number.POSITIVE_INFINITY, 1)).toBe(0.5);
    expect(ratchet.update(Number.NEGATIVE_INFINITY, 1)).toBe(0.5);
    expect(ratchet.throttle).toBe(0.5);
  });

  it('rejects a zero, negative or non-finite time delta', () => {
    const ratchet = new ThrottleRatchet(0.5);
    for (const dt of [0, -0.016, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(ratchet.update(1, dt)).toBe(0.5);
      expect(ratchet.throttle).toBe(0.5);
    }
  });

  it('keeps the held value through a rejected step, then resumes from it', () => {
    const ratchet = new ThrottleRatchet();
    ratchet.update(1, 0.4);
    ratchet.update(Number.NaN, 1);
    ratchet.update(1, 0);
    expect(ratchet.update(0, 0.5)).toBeCloseTo(0.4, 12);
    expect(ratchet.update(1, 0.1)).toBeCloseTo(0.5, 12);
  });

  it('starts closed, clamps its initial value and can be reset', () => {
    expect(new ThrottleRatchet().throttle).toBe(0);
    expect(new ThrottleRatchet(1.5).throttle).toBe(1);
    expect(new ThrottleRatchet(Number.NaN).throttle).toBe(0);
    const ratchet = new ThrottleRatchet(0.5);
    ratchet.reset(0.25);
    expect(ratchet.throttle).toBe(0.25);
    ratchet.reset();
    expect(ratchet.throttle).toBe(0);
  });

  it('replays the same injected deltas to the same value', () => {
    const first = new ThrottleRatchet();
    const second = new ThrottleRatchet();
    for (const [stick, dt] of [
      [1, 0.016],
      [0.75, 0.016],
      [0.5, 0.032],
      [-0.25, 0.016],
      [0, 1],
    ] as const) {
      expect(first.update(stick, dt)).toBe(second.update(stick, dt));
    }
    expect(first.throttle).toBe(second.throttle);
  });
});

describe('console channels', () => {
  it('shapes the sticks and carries the ratchet’s held throttle to the core', () => {
    const ratchet = new ThrottleRatchet(0.5);
    const controls = consoleControlInputs(
      ranger(),
      ratchet,
      consoleStick({ aileron: 0.5, elevator: -0.5, rudder: 0.25 }),
      0.016,
    );
    expect(controls.throttle).toBeCloseTo(0.5, 12);
    expect(controls.aileron).toBeCloseTo(0.3875, 12);
    expect(controls.elevator).toBeCloseTo(-0.3875, 12);
    expect(controls.rudder).toBeCloseTo(0.1796875, 12);
  });

  it('raises the throttle by the stick before it hands it to the core', () => {
    const ratchet = new ThrottleRatchet();
    const controls = consoleControlInputs(ranger(), ratchet, consoleStick({ throttleStick: 1 }), 0.2);
    expect(controls.throttle).toBeCloseTo(0.2, 12);
    expect(ratchet.throttle).toBeCloseTo(0.2, 12);
  });

  it('holds the throttle through an unusable stick and still centres the sticks', () => {
    const ratchet = new ThrottleRatchet(0.5);
    const controls = consoleControlInputs(
      ranger(),
      ratchet,
      consoleStick({ throttleStick: Number.NaN, elevator: Number.NaN }),
      1,
    );
    expect(controls.throttle).toBe(0.5);
    expect(controls.elevator).toBe(0);
    expect(ratchet.throttle).toBe(0.5);
  });

  it('leaves the flap lever to the keyboard, which owns it', () => {
    const controls = consoleControlInputs(ranger(), new ThrottleRatchet(), consoleStick(), 0.016);
    expect(controls.flap).toBeUndefined();
  });
});
