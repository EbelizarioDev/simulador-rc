/**
 * The browser's sound: one Web Audio graph, built once, fed by numbers.
 *
 * Everything audible is synthesised in code — three oscillators' worth of
 * airframe and one seeded noise buffer for the air — because S8 forbids samples
 * and recordings, and because a file in the tree would be a sound nobody can
 * test. The arithmetic lives in `src/core/audio.ts`; this file owns only the
 * parts that need a browser: the graph, the gesture that is allowed to start it,
 * and the way a number becomes a parameter.
 *
 * **One graph, built once.** Browsers refuse to start audio outside a real user
 * gesture, so nothing is created until `unlock()` is called from one
 * (`keydown`/`pointerdown` in `src/app/main.ts`) — and after that every frame only
 * writes `.value` on nodes that already exist. Creating a node per frame is the
 * classic Web Audio leak, so it is not merely avoided by discipline: the adapter
 * is driven in the tests over an injected fake context that counts nodes, and two
 * hundred and forty frames must leave the count unchanged.
 *
 * **Smoothing is done in TypeScript, on purpose.** The parameters are stepped
 * through `smoothParameter` — a first-order envelope of elapsed time — instead of
 * `setTargetAtTime`, because then what the owner hears is the same arithmetic a
 * Node test can read, and the envelope is a function of the simulation's clock and
 * not of a second clock inside the audio thread. The step is clamped with the
 * physics clock's own `MAX_FRAME_SECONDS`: a stalled host loses time rather than
 * jumping a pitch.
 *
 * **The wind is heard from the camera, and the camera is a number here.** S8 asks
 * for the wind to follow the listener, so `update` takes the distance from the
 * listener to the model — measured by the viewer's own placement — as a required
 * argument and hands it to `audioTargets`, where the one distance law lives. Nothing
 * in this file knows a view's name: a camera change arrives as a new distance, the
 * existing envelope smooths it like any other parameter, and the graph gains no
 * node. The motor and the propeller are not passed it at all, so a camera move
 * cannot touch them.
 *
 * **Reset and aircraft changes are discontinuities, not transients.** `R` puts the
 * flight back on the strip at rest, so the sound goes to rest *on that frame*
 * instead of spooling down over eighty milliseconds, and `M` starts the new
 * airframe from silence and retunes to that airframe's own rpm and blade count.
 * The airframe is held here and re-read every frame, so no Ranger frequency can be
 * left behind in the graph.
 *
 * **A page without Web Audio is not a broken page.** `unlock()` either gets a
 * context or reports the rig unavailable, and every other method then does
 * nothing at all — the flight, the picture and the HUD are unaffected.
 */

import {
  NOISE_SEED,
  WIND_FILTER_HZ,
  audioTargets,
  fillNoise,
  smoothParameter,
} from '../core/audio';
import type { Aircraft } from '../core/aircraft';
import { propellerRevolutionsPerSecond } from '../render/airframe';
import { MAX_FRAME_SECONDS } from './loop';

/** The one level everything mixes under, so the three voices cannot clip. */
export const MASTER_GAIN = 0.8;

/** The motor's waveform — a declared timbre choice, like every level here. */
const MOTOR_WAVEFORM = 'sawtooth';

/** The propeller's waveform: quieter in the harmonics than the motor's. */
const PROPELLER_WAVEFORM = 'triangle';

/** How much noise the wind loops, seconds. Two seconds at 48 kHz is 384 KB of Float32. */
export const NOISE_BUFFER_SECONDS = 2;

/**
 * The slice of `AudioParam` this adapter uses.
 *
 * A structural type rather than the DOM's, so the adapter is driven in Node by an
 * injected fake (and by a browser's real context, which satisfies this shape).
 */
export interface AudioParamLike {
  value: number;
}

/** The slice of `AudioNode` this adapter uses. */
export interface AudioNodeLike {
  connect(destination: AudioNodeLike): unknown;
  disconnect?(): void;
}

/** The slice of `GainNode` this adapter uses. */
export interface GainLike extends AudioNodeLike {
  readonly gain: AudioParamLike;
}

/** The slice of `OscillatorNode` this adapter uses. */
export interface OscillatorLike extends AudioNodeLike {
  type: string;
  readonly frequency: AudioParamLike;
  start(when?: number): void;
  stop(when?: number): void;
}

/** The slice of `AudioBuffer` this adapter uses. */
export interface AudioBufferLike {
  getChannelData(channel: number): Float32Array;
}

/** The slice of `AudioBufferSourceNode` this adapter uses. */
export interface AudioBufferSourceLike extends AudioNodeLike {
  buffer: AudioBufferLike | null;
  loop: boolean;
  start(when?: number): void;
  stop(when?: number): void;
}

/** The slice of `BiquadFilterNode` this adapter uses. */
export interface FilterLike extends AudioNodeLike {
  type: string;
  readonly frequency: AudioParamLike;
}

/** The slice of `AudioContext` this adapter uses, so a fake can stand in for one. */
export interface AudioContextLike {
  readonly sampleRate: number;
  readonly state: string;
  readonly destination: AudioNodeLike;
  createGain(): GainLike;
  createOscillator(): OscillatorLike;
  createBufferSource(): AudioBufferSourceLike;
  createBiquadFilter(): FilterLike;
  createBuffer(channels: number, length: number, sampleRate: number): AudioBufferLike;
  resume(): Promise<void> | void;
}

/** How the rig gets a context: the page's own, or nothing, or a refusal. */
export interface AudioEnvironment {
  /**
   * A fresh Web Audio context, `null` when the page has none, or a throw when the
   * browser refuses one. Both are `unavailable`, not an error the pilot sees.
   */
  createContext(): AudioContextLike | null;
}

/** The graph, once it exists. Every field is a node created on the first gesture. */
interface Voice {
  readonly context: AudioContextLike;
  readonly master: GainLike;
  readonly motor: OscillatorLike;
  readonly motorGain: GainLike;
  readonly propeller: OscillatorLike;
  readonly propellerGain: GainLike;
  readonly wind: AudioBufferSourceLike;
  readonly windFilter: FilterLike;
  readonly windGain: GainLike;
}

/** The four numbers the envelope carries from one frame to the next. */
interface Envelope {
  motorHz: number;
  motorGain: number;
  propellerHz: number;
  propellerGain: number;
  windGain: number;
}

/** A looping buffer of the seeded noise, the air the wind is made of. */
function noiseBuffer(context: AudioContextLike): AudioBufferLike {
  const length = Math.max(1, Math.round(NOISE_BUFFER_SECONDS * context.sampleRate));
  const buffer = context.createBuffer(1, length, context.sampleRate);
  fillNoise(NOISE_SEED, buffer.getChannelData(0));
  return buffer;
}

/**
 * The browser's own Web Audio context, or nothing when the page has none.
 *
 * `AudioContext` is the standard name every browser has carried for years; a
 * prefixed one is deliberately not chased, because the rig treats "no context" as
 * silence and not as a failure.
 */
export function browserAudioContext(): AudioContextLike | null {
  const Constructor = globalThis.AudioContext;
  if (typeof Constructor !== 'function') {
    return null;
  }
  return new Constructor();
}

/**
 * The airframe's sound: a rig the page unlocks once and updates every frame.
 *
 * The airframe is handed in and can be swapped with `setAircraft`, because the two
 * models sound at their own rpm and their own blade count, and neither number may
 * be left over in a graph the pilot is listening to.
 */
export class AudioRig {
  private aircraft: Aircraft;

  private readonly createContext: () => AudioContextLike | null;

  private voice: Voice | null = null;

  /** Set once Web Audio is known to be absent, refused, or already disposed. */
  private unavailable = false;

  private readonly envelope: Envelope = {
    motorHz: 0,
    motorGain: 0,
    propellerHz: 0,
    propellerGain: 0,
    windGain: 0,
  };

  constructor(aircraft: Aircraft, environment: AudioEnvironment) {
    this.aircraft = aircraft;
    this.createContext = () => environment.createContext();
  }

  /** True once a real gesture has built the graph, which is when sound exists. */
  get unlocked(): boolean {
    return this.voice !== null;
  }

  /**
   * A real user gesture. Builds the graph the first time and resumes a context the
   * browser has suspended again (a background tab, a phone call) — idempotent,
   * because the page calls it from every gesture it already hears.
   */
  unlock(): void {
    if (this.unavailable) {
      return;
    }
    if (this.voice === null) {
      this.start();
    }
    const voice = this.voice;
    if (voice !== null && voice.context.state === 'suspended') {
      // A context that refuses to resume is a context that stays silent, which is
      // the graceful answer — so the rejection is absorbed rather than left to
      // surface as an unhandled promise on a page that is otherwise fine.
      const resumed = voice.context.resume();
      if (resumed instanceof Promise) {
        resumed.catch(() => undefined);
      }
    }
  }

  /**
   * One frame: retune the nodes that exist, and move the envelopes a step.
   *
   * `throttle` is the lever the core is being handed, `airspeedMs` the air-relative
   * speed the HUD reads, `listenerDistanceM` how far the listener the placement has
   * just attributed sits from the model, and `dtSeconds` the real time of the frame —
   * clamped here with the physics clock's own cap so a stall cannot jump the pitch.
   *
   * The distance is required, not defaulted: an optional argument would keep the full
   * wind in the lateral view, which is the behaviour this parameter exists to end.
   */
  update(
    throttle: number,
    airspeedMs: number,
    listenerDistanceM: number,
    dtSeconds: number,
  ): void {
    if (this.voice === null) {
      return;
    }
    const targets = audioTargets(
      this.aircraft,
      propellerRevolutionsPerSecond(this.aircraft, throttle),
      airspeedMs,
      listenerDistanceM,
    );
    const dt = Math.min(Math.max(Number.isFinite(dtSeconds) ? dtSeconds : 0, 0), MAX_FRAME_SECONDS);
    const envelope = this.envelope;
    envelope.motorHz = smoothParameter(envelope.motorHz, targets.motorHz, dt);
    envelope.motorGain = smoothParameter(envelope.motorGain, targets.motorGain, dt);
    envelope.propellerHz = smoothParameter(envelope.propellerHz, targets.propellerHz, dt);
    envelope.propellerGain = smoothParameter(envelope.propellerGain, targets.propellerGain, dt);
    envelope.windGain = smoothParameter(envelope.windGain, targets.windGain, dt);
    this.write();
  }

  /**
   * Back on the strip at rest: silence now.
   *
   * Not a physical transient — there is no motor spinning down, because there is
   * no flight — so the envelope is set rather than ramped, and the first frame
   * afterwards starts from the strip instead of from the old level.
   */
  reset(): void {
    const envelope = this.envelope;
    envelope.motorHz = 0;
    envelope.motorGain = 0;
    envelope.propellerHz = 0;
    envelope.propellerGain = 0;
    envelope.windGain = 0;
    this.write();
  }

  /** Fly another airframe: silence first, then that airframe's own rpm and blades. */
  setAircraft(aircraft: Aircraft): void {
    this.aircraft = aircraft;
    this.reset();
  }

  /** Stop the voices and let the graph go. The page never needs to call it twice. */
  dispose(): void {
    const voice = this.voice;
    if (voice === null) {
      this.unavailable = true;
      return;
    }
    this.voice = null;
    this.unavailable = true;
    voice.motor.stop();
    voice.propeller.stop();
    voice.wind.stop();
    voice.master.disconnect?.();
  }

  /**
   * Build the graph. Any failure on the way is silence for the rest of the
   * session, which is what a page with no Web Audio gets.
   */
  private start(): void {
    try {
      const context = this.createContext();
      if (context === null) {
        this.unavailable = true;
        return;
      }
      const master = context.createGain();
      master.gain.value = MASTER_GAIN;
      master.connect(context.destination);

      const motorGain = context.createGain();
      motorGain.connect(master);
      const motor = context.createOscillator();
      motor.type = MOTOR_WAVEFORM;
      motor.connect(motorGain);
      motor.start();

      const propellerGain = context.createGain();
      propellerGain.connect(master);
      const propeller = context.createOscillator();
      propeller.type = PROPELLER_WAVEFORM;
      propeller.connect(propellerGain);
      propeller.start();

      const windFilter = context.createBiquadFilter();
      windFilter.type = 'lowpass';
      // The core declares the corner; the graph is handed it and not a copy.
      windFilter.frequency.value = WIND_FILTER_HZ;
      const windGain = context.createGain();
      windGain.connect(master);
      windFilter.connect(windGain);
      const wind = context.createBufferSource();
      wind.buffer = noiseBuffer(context);
      wind.loop = true;
      wind.connect(windFilter);
      wind.start();

      this.voice = {
        context,
        master,
        motor,
        motorGain,
        propeller,
        propellerGain,
        wind,
        windFilter,
        windGain,
      };
      // Silence to begin with: the graph is built at rest, so the first frame
      // after the gesture ramps up instead of clicking on.
      this.write();
    } catch {
      this.unavailable = true;
      this.voice = null;
    }
  }

  /** Write the envelope into the graph's parameters. The only per-frame work. */
  private write(): void {
    const voice = this.voice;
    if (voice === null) {
      return;
    }
    const envelope = this.envelope;
    // The levels first: on a reset the gains have to be shut before a frequency
    // sweeps under them.
    voice.motorGain.gain.value = envelope.motorGain;
    voice.propellerGain.gain.value = envelope.propellerGain;
    voice.windGain.gain.value = envelope.windGain;
    voice.motor.frequency.value = envelope.motorHz;
    voice.propeller.frequency.value = envelope.propellerHz;
  }
}
