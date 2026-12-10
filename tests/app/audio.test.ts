/**
 * The browser's audio adapter, through its public interface and a fake context.
 *
 * `src/app/audio.ts` is the only part of the sound that needs Web Audio, so it is
 * the only part that cannot run in Node as it ships. What can run here is the
 * adapter itself, over an injected `AudioContext` written by hand: the fake below
 * implements the six calls the adapter makes and records every node, every
 * connection and every `resume`, so the behaviour S8 asks for is checked as
 * behaviour and not as a regular expression over the source — a graph built once,
 * nodes never created on the per-frame path, envelopes that move instead of
 * jumping, silence in the glide, a reset that silences at once, a retune when the
 * owner switches aircraft, a listener distance that lowers the wind and nothing
 * else, and no audio at all when the page has no Web Audio.
 *
 * The source-wiring half (that `main.ts` unlocks on a real gesture and updates
 * once a frame) cannot be mounted in Node because `WebGLRenderer` needs a canvas;
 * that is pinned in `tests/render/audio.test.ts`, beside the propeller derivation
 * the picture and the sound share.
 */

import { describe, expect, it } from 'vitest';

import {
  AudioRig,
  browserAudioContext,
  type AudioBufferLike,
  type AudioBufferSourceLike,
  type AudioContextLike,
  type AudioNodeLike,
  type AudioParamLike,
  type FilterLike,
  type GainLike,
  type OscillatorLike,
} from '../../src/app/audio';
import {
  ENVELOPE_TIME_CONSTANT_SECONDS,
  MOTOR_GAIN_AT_FULL_THROTTLE,
  PROPELLER_GAIN_AT_FULL_THROTTLE,
  WIND_FULL_AIRSPEED_MS,
  WIND_GAIN_AT_FULL_AIRSPEED,
  WIND_LISTENER_FAR_M,
  WIND_LISTENER_GAIN_FLOOR,
  WIND_LISTENER_NEAR_M,
  smoothParameter,
} from '../../src/core/audio';
import { AIRCRAFT } from '../../src/app/flight';
import { MAX_FRAME_SECONDS } from '../../src/app/loop';
import { aircraftById } from '../../src/data/aircraft/registry';

const PA18 = aircraftById('pa18-super-cub-1700').aircraft;

/** A parameter the adapter writes: no automation, exactly what a `.value` assignment is. */
class FakeParam implements AudioParamLike {
  value = 0;
}

class FakeNode implements AudioNodeLike {
  readonly outputs: FakeNode[] = [];

  connect(destination: AudioNodeLike): unknown {
    this.outputs.push(destination as FakeNode);
    return destination;
  }

  disconnect(): void {
    this.outputs.length = 0;
  }
}

class FakeGain extends FakeNode implements GainLike {
  readonly gain = new FakeParam();
}

class FakeOscillator extends FakeNode implements OscillatorLike {
  type = 'sine';

  readonly frequency = new FakeParam();

  started = false;

  stopped = false;

  start(): void {
    this.started = true;
  }

  stop(): void {
    this.stopped = true;
  }
}

class FakeBufferSource extends FakeNode implements AudioBufferSourceLike {
  buffer: AudioBufferLike | null = null;

  loop = false;

  started = false;

  stopped = false;

  start(): void {
    this.started = true;
  }

  stop(): void {
    this.stopped = true;
  }
}

class FakeFilter extends FakeNode implements FilterLike {
  type = 'lowpass';

  readonly frequency = new FakeParam();
}

/** A one-channel buffer of zeroes the adapter fills from its seeded generator. */
class FakeBuffer implements AudioBufferLike {
  private readonly data: Float32Array;

  constructor(length: number) {
    this.data = new Float32Array(length);
  }

  getChannelData(): Float32Array {
    return this.data;
  }
}

/** The Web Audio calls the adapter makes, recorded. */
class FakeContext implements AudioContextLike {
  readonly sampleRate = 4410;

  state = 'suspended';

  readonly destination = new FakeNode();

  readonly gains: FakeGain[] = [];

  readonly oscillators: FakeOscillator[] = [];

  readonly sources: FakeBufferSource[] = [];

  readonly filters: FakeFilter[] = [];

  readonly buffers: FakeBuffer[] = [];

  resumes = 0;

  get nodes(): FakeNode[] {
    return [...this.gains, ...this.oscillators, ...this.sources, ...this.filters];
  }

  createGain(): GainLike {
    const gain = new FakeGain();
    this.gains.push(gain);
    return gain;
  }

  createOscillator(): OscillatorLike {
    const oscillator = new FakeOscillator();
    this.oscillators.push(oscillator);
    return oscillator;
  }

  createBufferSource(): AudioBufferSourceLike {
    const source = new FakeBufferSource();
    this.sources.push(source);
    return source;
  }

  createBiquadFilter(): FilterLike {
    const filter = new FakeFilter();
    this.filters.push(filter);
    return filter;
  }

  createBuffer(_channels: number, length: number): AudioBufferLike {
    const buffer = new FakeBuffer(length);
    this.buffers.push(buffer);
    return buffer;
  }

  resume(): Promise<void> {
    this.resumes += 1;
    this.state = 'running';
    return Promise.resolve();
  }
}

/** A rig over a fresh fake, and the fake it was given. */
function rigFor(aircraft = AIRCRAFT): { rig: AudioRig; context: FakeContext } {
  const context = new FakeContext();
  const rig = new AudioRig(aircraft, { createContext: () => context });
  return { rig, context };
}

/** The motor and the propeller as the graph holds them: one of each, by waveform. */
function voices(context: FakeContext): {
  motor: FakeOscillator;
  motorGain: FakeGain;
  propeller: FakeOscillator;
  propellerGain: FakeGain;
  wind: FakeBufferSource;
  windGain: FakeGain;
  master: FakeGain;
} {
  const motor = context.oscillators.filter((one) => one.type === 'sawtooth');
  const propeller = context.oscillators.filter((one) => one.type === 'triangle');
  expect(motor).toHaveLength(1);
  expect(propeller).toHaveLength(1);
  expect(context.sources).toHaveLength(1);
  const master = context.gains.filter((gain) => gain.outputs.includes(context.destination));
  expect(master).toHaveLength(1);
  const source = context.sources[0] as FakeBufferSource;
  const filter = context.filters[0] as FakeFilter;
  const windGain = filter.outputs[0] as FakeGain;
  return {
    motor: motor[0] as FakeOscillator,
    motorGain: (motor[0] as FakeOscillator).outputs[0] as FakeGain,
    propeller: propeller[0] as FakeOscillator,
    propellerGain: (propeller[0] as FakeOscillator).outputs[0] as FakeGain,
    wind: source,
    windGain,
    master: master[0] as FakeGain,
  };
}

describe('the graph is built once, on a real gesture', () => {
  it('makes no context and no node before the owner touches the page', () => {
    let created = 0;
    const rig = new AudioRig(AIRCRAFT, {
      createContext: () => {
        created += 1;
        return new FakeContext();
      },
    });
    // Browsers refuse to start audio outside a gesture, so nothing may be built
    // until one arrives — and a per-frame update before it must be harmless.
    expect(created).toBe(0);
    expect(rig.unlocked).toBe(false);
    rig.update(1, 10, 0, 1 / 60);
    expect(created).toBe(0);
    expect(rig.unlocked).toBe(false);
  });

  it('builds one motor, one propeller and one wind voice, and resumes the context', () => {
    const { rig, context } = rigFor();
    rig.unlock();
    expect(rig.unlocked).toBe(true);
    expect(context.resumes).toBe(1);
    expect(context.state).toBe('running');

    const { motor, propeller, wind, master } = voices(context);
    expect(motor.started).toBe(true);
    expect(propeller.started).toBe(true);
    expect(wind.started).toBe(true);
    // Two seconds of deterministic noise, looping: a buffer source and not a
    // generator on the audio thread, so the wind is the same on every run.
    expect(wind.loop).toBe(true);
    expect(wind.buffer).toBe(context.buffers[0]);
    expect(context.buffers[0]?.getChannelData().length).toBe(Math.round(4410 * 2));
    // Everything reaches the one master gain, and the master reaches the page.
    expect(master.outputs).toEqual([context.destination]);

    const before = context.nodes.length;
    rig.unlock();
    expect(context.nodes.length).toBe(before);
    expect(context.resumes).toBe(1);
  });

  it('resumes a context the browser suspended again, without rebuilding it', () => {
    const { rig, context } = rigFor();
    rig.unlock();
    context.state = 'suspended';
    const nodes = context.nodes.length;
    rig.unlock();
    expect(context.resumes).toBe(2);
    expect(context.nodes.length).toBe(nodes);
  });
});

describe('a frame retunes the nodes it already has', () => {
  it('creates no audio node on the per-frame path', () => {
    const { rig, context } = rigFor();
    rig.unlock();
    const { motor, propeller } = voices(context);
    const nodes = context.nodes;
    const buffer = context.buffers.length;
    for (let frame = 0; frame < 240; frame += 1) {
      rig.update(frame / 240, frame * 0.1, 0, 1 / 60);
    }
    expect(context.nodes.length).toBe(nodes.length);
    expect(context.buffers.length).toBe(buffer);
    // The same two oscillators, retuned — not a new pair per frame.
    expect(voices(context).motor).toBe(motor);
    expect(voices(context).propeller).toBe(propeller);
  });

  it('moves the envelopes toward the target instead of jumping to it', () => {
    const { rig, context } = rigFor();
    rig.unlock();
    const { motorGain, propellerGain, motor } = voices(context);
    rig.update(1, 0, 0, 1 / 60);
    expect(motorGain.gain.value).toBeGreaterThan(0);
    expect(motorGain.gain.value).toBeLessThan(MOTOR_GAIN_AT_FULL_THROTTLE);
    expect(propellerGain.gain.value).toBeGreaterThan(0);
    expect(propellerGain.gain.value).toBeLessThan(PROPELLER_GAIN_AT_FULL_THROTTLE);
    // The pitch is smoothed too: one frame in, the oscillator is not yet at the target.
    expect(motor.frequency.value).toBeGreaterThan(0);
    expect(motor.frequency.value).toBeLessThan(AIRCRAFT.thrust.designRpm / 60);

    // And it is the declared envelope, stepped once per frame: six frames are
    // `smoothParameter` six times, which is the same arithmetic the core pins.
    const second = rigFor();
    second.rig.unlock();
    const secondMotor = voices(second.context).motor;
    let expected = 0;
    for (let frame = 0; frame < 6; frame += 1) {
      second.rig.update(1, 0, 0, 1 / 60);
      expected = smoothParameter(
        expected,
        AIRCRAFT.thrust.designRpm / 60,
        1 / 60,
        ENVELOPE_TIME_CONSTANT_SECONDS,
      );
    }
    expect(secondMotor.frequency.value).toBeCloseTo(expected, 9);
  });

  it('reaches the pinned frequencies of both aircraft at full throttle', () => {
    for (const aircraft of [AIRCRAFT, PA18]) {
      const { rig, context } = rigFor(aircraft);
      rig.unlock();
      const { motor, propeller, motorGain, propellerGain } = voices(context);
      for (let frame = 0; frame < 240; frame += 1) {
        rig.update(1, 0, 0, 1 / 60);
      }
      const shaft = aircraft.thrust.designRpm / 60;
      expect(motor.frequency.value).toBeCloseTo(shaft, 6);
      expect(propeller.frequency.value).toBeCloseTo(shaft * aircraft.prop.blades, 6);
      expect(motorGain.gain.value).toBeCloseTo(MOTOR_GAIN_AT_FULL_THROTTLE, 9);
      expect(propellerGain.gain.value).toBeCloseTo(PROPELLER_GAIN_AT_FULL_THROTTLE, 9);
    }
  });

  it('leaves the motor and the propeller silent in a glide, and the wind speaking', () => {
    const { rig, context } = rigFor();
    rig.unlock();
    const { motorGain, propellerGain, windGain, motor, propeller } = voices(context);
    // Fly a glide: lever shut, 12 m/s of airspeed.
    for (let frame = 0; frame < 240; frame += 1) {
      rig.update(0, 12, 0, 1 / 60);
    }
    expect(motorGain.gain.value).toBe(0);
    expect(propellerGain.gain.value).toBe(0);
    expect(motor.frequency.value).toBe(0);
    expect(propeller.frequency.value).toBe(0);
    expect(windGain.gain.value).toBeCloseTo(WIND_GAIN_AT_FULL_AIRSPEED * (12 / 20), 6);
  });

  it('caps a stalled frame with the physics clock\'s own limit', () => {
    // A hidden tab hands the next frame ten seconds of real time. The envelope
    // takes the physics clock's `MAX_FRAME_SECONDS` and no more, so a stall cannot
    // jump the pitch — the same rule the integrator follows.
    const { rig, context } = rigFor();
    rig.unlock();
    const { motorGain, motor } = voices(context);
    rig.update(1, 0, 0, 10);
    expect(motorGain.gain.value).toBeCloseTo(
      smoothParameter(
        0,
        MOTOR_GAIN_AT_FULL_THROTTLE,
        MAX_FRAME_SECONDS,
        ENVELOPE_TIME_CONSTANT_SECONDS,
      ),
      12,
    );
    expect(motor.frequency.value).toBeCloseTo(
      smoothParameter(
        0,
        AIRCRAFT.thrust.designRpm / 60,
        MAX_FRAME_SECONDS,
        ENVELOPE_TIME_CONSTANT_SECONDS,
      ),
      9,
    );
  });

  it('says nothing at all when the airframe is parked at rest', () => {
    const { rig, context } = rigFor();
    rig.unlock();
    const { motorGain, propellerGain, windGain } = voices(context);
    for (let frame = 0; frame < 240; frame += 1) {
      rig.update(0, 0, 0, 1 / 60);
    }
    expect(motorGain.gain.value).toBe(0);
    expect(propellerGain.gain.value).toBe(0);
    expect(windGain.gain.value).toBe(0);
  });
});

/**
 * The wind listens from where the camera is, and from nowhere else.
 *
 * S8's second sentence is one rule — the level follows the camera's actual distance
 * to the model — so the adapter takes that distance as a required argument and
 * feeds it into the same graph it already had. What is pinned here is the pair of
 * things a listener would notice if either broke: the motor and the propeller do not
 * move when the camera does, and the wind moves by exactly the declared law, with no
 * node created to carry it.
 */
describe('the wind listens from the camera', () => {
  it('lowers only the wind for the side view, and creates no node to do it', () => {
    const { rig, context } = rigFor();
    rig.unlock();
    // Settle with the listener at the chase camera's own standoff.
    for (let frame = 0; frame < 240; frame += 1) {
      rig.update(1, WIND_FULL_AIRSPEED_MS, WIND_LISTENER_NEAR_M, 1 / 60);
    }
    const created = context.nodes.length;
    const chase = voices(context);
    const chaseMotorGain = chase.motorGain.gain.value;
    const chasePropellerGain = chase.propellerGain.gain.value;
    const chaseWindGain = chase.windGain.gain.value;
    expect(chaseWindGain).toBeCloseTo(WIND_GAIN_AT_FULL_AIRSPEED, 6);

    // The same flight, heard from the fixed side view's standoff.
    for (let frame = 0; frame < 240; frame += 1) {
      rig.update(1, WIND_FULL_AIRSPEED_MS, WIND_LISTENER_FAR_M, 1 / 60);
    }
    expect(context.nodes.length).toBe(created);
    const side = voices(context);
    // The same graph, not a second one: the same oscillators and the same nodes.
    expect(side.motorGain).toBe(chase.motorGain);
    expect(side.propellerGain).toBe(chase.propellerGain);
    expect(side.windGain).toBe(chase.windGain);
    // The motor and the propeller are the model's voice, not the camera's.
    expect(side.motorGain.gain.value).toBeCloseTo(chaseMotorGain, 12);
    expect(side.propellerGain.gain.value).toBeCloseTo(chasePropellerGain, 12);
    expect(side.motor.frequency.value).toBeCloseTo(AIRCRAFT.thrust.designRpm / 60, 6);
    expect(side.propeller.frequency.value).toBeCloseTo(
      (AIRCRAFT.thrust.designRpm / 60) * AIRCRAFT.prop.blades,
      6,
    );
    // Only the wind moved, and it moved to exactly the declared floor.
    expect(side.windGain.gain.value).toBeLessThan(chaseWindGain);
    expect(side.windGain.gain.value).toBeCloseTo(chaseWindGain * WIND_LISTENER_GAIN_FLOOR, 6);
  });

  it('smooths a camera change with the existing envelope instead of stepping', () => {
    const { rig, context } = rigFor();
    rig.unlock();
    for (let frame = 0; frame < 240; frame += 1) {
      rig.update(0, WIND_FULL_AIRSPEED_MS, WIND_LISTENER_NEAR_M, 1 / 60);
    }
    const { windGain } = voices(context);
    const before = windGain.gain.value;
    expect(before).toBeCloseTo(WIND_GAIN_AT_FULL_AIRSPEED, 6);

    // One frame with the listener out at the side view: one envelope step, no jump.
    rig.update(0, WIND_FULL_AIRSPEED_MS, WIND_LISTENER_FAR_M, 1 / 60);
    const target = WIND_GAIN_AT_FULL_AIRSPEED * WIND_LISTENER_GAIN_FLOOR;
    expect(windGain.gain.value).toBeCloseTo(
      smoothParameter(before, target, 1 / 60, ENVELOPE_TIME_CONSTANT_SECONDS),
      12,
    );
    expect(windGain.gain.value).toBeLessThan(before);
    expect(windGain.gain.value).toBeGreaterThan(target);

    // And it closes on the floor without overshooting it.
    for (let frame = 0; frame < 240; frame += 1) {
      rig.update(0, WIND_FULL_AIRSPEED_MS, WIND_LISTENER_FAR_M, 1 / 60);
    }
    expect(windGain.gain.value).toBeCloseTo(target, 6);
  });

  it('keeps the glide audible from the side view with the motor exactly silent', () => {
    const { rig, context } = rigFor();
    rig.unlock();
    for (let frame = 0; frame < 240; frame += 1) {
      rig.update(0, 12, WIND_LISTENER_FAR_M, 1 / 60);
    }
    const { motorGain, propellerGain, windGain, motor, propeller } = voices(context);
    expect(motorGain.gain.value).toBe(0);
    expect(propellerGain.gain.value).toBe(0);
    expect(motor.frequency.value).toBe(0);
    expect(propeller.frequency.value).toBe(0);
    expect(windGain.gain.value).toBeCloseTo(
      WIND_GAIN_AT_FULL_AIRSPEED * (12 / WIND_FULL_AIRSPEED_MS) * WIND_LISTENER_GAIN_FLOOR,
      6,
    );
  });

  it('says nothing at all with the model parked, however far the camera stands', () => {
    const { rig, context } = rigFor();
    rig.unlock();
    const { motorGain, propellerGain, windGain } = voices(context);
    for (let frame = 0; frame < 240; frame += 1) {
      rig.update(0, 0, WIND_LISTENER_FAR_M, 1 / 60);
    }
    expect(motorGain.gain.value).toBe(0);
    expect(propellerGain.gain.value).toBe(0);
    expect(windGain.gain.value).toBe(0);
  });
});

describe('reset and aircraft changes', () => {
  it('silences the sound at once on a reset, instead of gliding down to it', () => {
    const { rig, context } = rigFor();
    rig.unlock();
    for (let frame = 0; frame < 240; frame += 1) {
      rig.update(1, 18, 0, 1 / 60);
    }
    const { motorGain, propellerGain, windGain, motor, propeller } = voices(context);
    expect(motorGain.gain.value).toBeGreaterThan(0);
    rig.reset();
    // `R` is not a physical transient: the flight is back on the strip at rest, so
    // the sound is back at rest, on this frame and not eighty milliseconds later.
    expect(motorGain.gain.value).toBe(0);
    expect(propellerGain.gain.value).toBe(0);
    expect(windGain.gain.value).toBe(0);
    expect(motor.frequency.value).toBe(0);
    expect(propeller.frequency.value).toBe(0);
    // And the next frame starts from silence rather than from the old level.
    rig.update(0, 0, 0, 1 / 60);
    expect(motorGain.gain.value).toBe(0);
  });

  it('retunes to the airframe the owner switched to, with no Ranger left in it', () => {
    const { rig, context } = rigFor();
    rig.unlock();
    for (let frame = 0; frame < 240; frame += 1) {
      rig.update(1, 0, 0, 1 / 60);
    }
    const { motor, propeller } = voices(context);
    expect(motor.frequency.value).toBeCloseTo(150, 6);
    rig.setAircraft(PA18);
    expect(motor.frequency.value).toBe(0);
    for (let frame = 0; frame < 240; frame += 1) {
      rig.update(1, 0, 0, 1 / 60);
    }
    expect(motor.frequency.value).toBeCloseTo(PA18.thrust.designRpm / 60, 6);
    expect(propeller.frequency.value).toBeCloseTo((PA18.thrust.designRpm / 60) * 2, 6);
  });
});

describe('a page with no Web Audio', () => {
  it('reports itself unavailable and never throws, whatever it is asked to do', () => {
    const rig = new AudioRig(AIRCRAFT, { createContext: () => null });
    expect(rig.unlocked).toBe(false);
    rig.unlock();
    expect(rig.unlocked).toBe(false);
    expect(() => rig.update(1, 20, 0, 1 / 60)).not.toThrow();
    expect(() => rig.reset()).not.toThrow();
    expect(() => rig.setAircraft(PA18)).not.toThrow();
    expect(() => rig.dispose()).not.toThrow();
    expect(rig.unlocked).toBe(false);
  });

  it('survives a browser that refuses to give it a context', () => {
    const rig = new AudioRig(AIRCRAFT, {
      createContext: () => {
        throw new Error('the page refused an AudioContext');
      },
    });
    expect(() => rig.unlock()).not.toThrow();
    expect(rig.unlocked).toBe(false);
    // A failed unlock must not be retried into a new failure every frame.
    expect(() => rig.update(1, 20, 0, 1 / 60)).not.toThrow();
    expect(rig.unlocked).toBe(false);
  });

  it('finds no AudioContext in this Node process, and says so', () => {
    const global = globalThis as unknown as { AudioContext?: unknown };
    const saved = global.AudioContext;
    delete global.AudioContext;
    try {
      expect(browserAudioContext()).toBeNull();
    } finally {
      if (saved !== undefined) {
        global.AudioContext = saved;
      }
    }
  });
});

describe('the noise, and the teardown', () => {
  it('generates the same noise buffer for every run', () => {
    const first = rigFor();
    first.rig.unlock();
    const second = rigFor();
    second.rig.unlock();
    const one = first.context.buffers[0]?.getChannelData();
    const two = second.context.buffers[0]?.getChannelData();
    expect(one).toBeDefined();
    expect(two).toBeDefined();
    expect(Array.from(one as Float32Array)).toEqual(Array.from(two as Float32Array));
    // Not silence, and not a constant.
    const values = Array.from(one as Float32Array);
    expect(values.some((value) => value !== 0)).toBe(true);
    expect(new Set(values).size).toBeGreaterThan(values.length / 2);
  });

  it('stops its voices and lets go of the graph when it is disposed', () => {
    const { rig, context } = rigFor();
    rig.unlock();
    const { motor, propeller, wind } = voices(context);
    const nodes = context.nodes.length;
    rig.dispose();
    expect(motor.stopped).toBe(true);
    expect(propeller.stopped).toBe(true);
    expect(wind.stopped).toBe(true);
    expect(rig.unlocked).toBe(false);
    expect(() => rig.update(1, 20, 0, 1 / 60)).not.toThrow();
    expect(context.nodes.length).toBe(nodes);
  });
});
