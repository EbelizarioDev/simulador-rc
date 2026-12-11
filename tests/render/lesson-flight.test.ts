/**
 * The airborne start and the lever it places (lessons 2–4).
 *
 * `AppFlight.startAt` is the viewer's whole start path: the placement, the controls it begins with,
 * the motor thrust already at the value the declared throttle commands, and a fresh recording whose
 * first frame is that placement at t = 0. The lesson host then hands the same throttle to the
 * keyboard's lever, because the pilot owns the throttle on every step and would otherwise close it on
 * the first frame. A start that declares no throttle keeps the old behaviour exactly: lever closed.
 */

import { describe, expect, it } from 'vitest';
import { AppFlight } from '../../src/app/flight';
import { Pilot } from '../../src/app/input';
import { lessonFlightHost } from '../../src/app/lesson-flight';
import { DEFAULT_SELECTOR_STATE, type SelectorPanel } from '../../src/app/selector';
import { thrustAvailableNewtons } from '../../src/core/aircraft';
import { NEUTRAL_CONTROLS } from '../../src/core/forces';
import { FIXED_STEP_SECONDS } from '../../src/core/simulation';
import { RANGER_ID } from '../../src/data/aircraft/registry';
import { COORDINATED_TURN_LESSON } from '../../src/lessons/coordinated-turn';
import { STRAIGHT_AND_LEVEL, STRAIGHT_AND_LEVEL_LESSON } from '../../src/lessons/straight-and-level';

const placement = STRAIGHT_AND_LEVEL.start;

describe('the placement a lesson declares', () => {
  it('applies the declared throttle and already makes the thrust it commands', () => {
    const flight = new AppFlight(false);
    flight.startAt(placement);

    expect(flight.controls).toMatchObject({ throttle: 0.5, elevator: 0, aileron: 0, rudder: 0, flap: 0 });
    expect(flight.state.thrust).toBeGreaterThan(0);
    expect(flight.state.thrust).toBeCloseTo(thrustAvailableNewtons(flight.aircraft, 0.5, placement.airspeedMs), 9);

    // The recording begins at the placement, carrying the angle of the lever it started at.
    const first = flight.telemetry.latest()!;
    expect(first.time).toBe(0);
    expect(first.throttle).toBe(0.5);
    expect(first.position).toMatchObject({ x: placement.northM, y: placement.eastM, z: -placement.heightM });
  });

  it('does not sag at t = 0: the first step adds speed instead of taking it away', () => {
    const cruise = new AppFlight(false);
    cruise.startAt(placement);
    cruise.stepOnce();

    const { throttle: _declared, ...closed } = placement;
    const idle = new AppFlight(false);
    idle.startAt(closed);
    idle.stepOnce();

    expect(cruise.state.thrust).toBeGreaterThan(0);
    expect(idle.state.thrust).toBe(0);
    expect(Math.hypot(cruise.state.velocity.x, cruise.state.velocity.y))
      .toBeGreaterThan(Math.hypot(idle.state.velocity.x, idle.state.velocity.y));
  });

  it('keeps a start without a throttle closed, with the sticks centred and no thrust', () => {
    const { throttle: _declared, ...closed } = placement;
    const flight = new AppFlight(false);
    flight.startAt(closed);

    expect(flight.controls).toEqual({ ...NEUTRAL_CONTROLS });
    expect(flight.state.thrust).toBe(0);
    expect(flight.telemetry.latest()!.throttle).toBe(0);
  });
});

/** The lesson host over a real flight and a real pilot, with the selector's callback kept honest. */
function harness() {
  const flight = new AppFlight(false);
  const pilot = new Pilot(flight.aircraft);
  let choice = DEFAULT_SELECTOR_STATE;
  const locked: boolean[] = [];
  const selector: Pick<SelectorPanel, 'choice' | 'choose' | 'setLocked'> = {
    get choice() {
      return choice;
    },
    choose: (next) => {
      choice = next;
      pilot.useAircraft(flight.aircraft);
      pilot.centre();
    },
    setLocked: (value) => {
      locked.push(value);
    },
  };
  const host = lessonFlightHost({
    flight,
    selector,
    aircraftId: () => RANGER_ID,
    setWind: (on) => flight.setWind(on),
    cameras: () => ({ mode: 'chase', setMode: () => {} }),
    setThrottle: (position) => pilot.setThrottle(position),
    changed: () => {},
  });
  return { flight, pilot, host, locked };
}

describe('entering a lesson attempt', () => {
  it('hands the start throttle to the pilot, so the first frame cannot close it again', () => {
    const { flight, pilot, host } = harness();
    host.enter(STRAIGHT_AND_LEVEL_LESSON);

    expect(flight.controls.throttle).toBe(0.5);
    // The viewer's own first frame: the pilot's controls are what the flight is handed.
    pilot.tick(FIXED_STEP_SECONDS);
    flight.controls = pilot.controls();
    expect(flight.controls.throttle).toBe(0.5);
    // And the keys still own the lever from there.
    pilot.press('KeyW');
    expect(pilot.controls().throttle).toBeCloseTo(0.55, 12);
  });

  it('puts the lever back when the attempt ends, and starts a lesson without a throttle closed', () => {
    const { pilot, host } = harness();
    host.enter(STRAIGHT_AND_LEVEL_LESSON);
    expect(pilot.controls().throttle).toBe(0.5);
    host.leave();
    expect(pilot.controls().throttle).toBe(0);

    host.enter(COORDINATED_TURN_LESSON);
    expect(pilot.controls().throttle).toBe(0);
  });
});
