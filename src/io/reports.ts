/**
 * Recorded reports: a device channel stream captured as data and replayed
 * deterministically through the channel model.
 *
 * The layer exists so a radio or a console controller can be exercised in CI
 * with no hardware at all (S8): a stream is a list of raw axis samples, each
 * stamped with the time the caller *injects*, plus the profile that says which
 * raw index means which channel and what that channel's endpoints are. The
 * replay is a pure function of the stream and the airframe — no Gamepad API, no
 * DOM, no wall clock, and never `Gamepad.timestamp`. The only timestamps are the
 * stream's own `atSeconds`, which must be finite, non-negative, strictly
 * increasing and unique.
 *
 * ## What is here, and what is deliberately not
 *
 * Here: **semantic axis assignment** (a profile names the raw index, inversion
 * and endpoints of every channel), the **piecewise endpoint map**, optional
 * inversion applied exactly once *after* normalisation, clamping of raw values
 * outside the endpoints, the degrade rule for samples that cannot be read, and
 * validation of a profile and a whole stream before any stateful replay.
 *
 * Not here: browser Gamepad polling, device discovery, the calibration UI,
 * disconnect handling, profile persistence and any "universal" device mapping —
 * those are T3, T4, T5 and T6. Expo, trim and dual rate are **not** applied in
 * this layer either: the replay hands the normalised channels to
 * `radioControlInputs` / `consoleControlInputs` (`src/io/channels.ts`), which
 * own the shaping order, so the curve is never implemented twice.
 *
 * Buttons are omitted entirely: no requirement in M3 names one yet, and an
 * unused field in a fixture is a field nobody validates.
 *
 * ## Normalisation
 *
 * A **stick** axis (`aileron`, `elevator`, `rudder`, and a console's
 * `throttleStick`) maps piecewise through its three endpoints `low < center <
 * high` onto -1..+1: at or below `low` it is -1, at `center` it is 0, at or above
 * `high` it is +1, and each side is linear in between. The sides are allowed to
 * be asymmetric, because a real stick's centre is rarely at the midpoint of its
 * travel. **Inversion** then negates the normalised stick, once, so the core's
 * own signs (+aileron = right, +elevator = pull, +rudder = right pedal) are what
 * the profile inverts *into*, never a raw number.
 *
 * A **lever** axis (a radio's physical `throttle`) maps `low < high` linearly
 * onto 0..1 with **no midpoint**: a lever has no centre detent, and inventing
 * one would fold a phantom deadzone into a direct throttle (S6 — "radio
 * directa"). Inversion is `1 - value`, once, after normalisation.
 *
 * A sample the layer cannot read — `NaN`, either infinity, or anything that is
 * not a number at all — **degrades instead of throwing**: a stick centres
 * (`0`) and a lever closes (`0`). Validation is for structure, a broken *sample*
 * is not a broken *stream*. Inversion is never applied to a degraded sample, so a
 * broken axis can never be inverted into a full deflection. For a console the
 * degraded `throttleStick` is a centred stick, which by the ratchet's own rule
 * **holds** the held throttle (`ThrottleRatchet` in `src/io/channels.ts`): a bad
 * frame must not move the lever the aeroplane is flying on.
 *
 * Any raw value outside the endpoints is clamped by the same map, so a
 * transmitter whose endpoints are slightly narrow still reaches full travel.
 *
 * ## The console replay and time
 *
 * A radio's throttle is read straight from the frame. A console's throttle is a
 * **ratchet**: each frame advances the held value by
 * `throttleStick * RATCHET_RATE_PER_SECOND * deltaSeconds`, where
 * `deltaSeconds = atSeconds - previousAtSeconds` and the first frame's previous
 * time is 0. So a stream that ends where it started still leaves a throttle
 * position, the state a real spring-loaded stick leaves behind. The replay takes
 * a `ThrottleRatchet` (a fresh one by default), which is what makes a rejected
 * stream unable to move a lever: **validation happens first and completely**, and
 * only then does any stateful stepping begin. Passing the same ratchet to two
 * replays continues from where it was; a fresh ratchet per replay is how
 * duplicate runs stay isolated.
 *
 * ## Fixtures
 *
 * `tests/fixtures/hid/radio.json` and `.../console.json` are **synthetic
 * authored fixtures, NOT real hardware recordings**. Their raw indices,
 * endpoints, inversion and timestamps were written by hand to exercise this
 * module, and they say so in their own `recording` field, which validation
 * enforces (`synthetic-authored` or, later, `real-device-recording`). Real radio
 * and controller recordings can be added at owner acceptance (T7/S3) without
 * changing this schema; the numbers a real device reports are calibration data
 * (T5), never guessed here.
 */

import type { Aircraft } from '../core/aircraft';
import type { ControlInputs } from '../core/forces';
import {
  ThrottleRatchet,
  consoleControlInputs,
  radioControlInputs,
  type ConsoleChannels,
  type RadioChannels,
} from './channels';

/** Which device class a stream comes from. */
export type ReportKind = 'radio' | 'console';

/**
 * Where a stream came from. The repository's fixtures are `synthetic-authored`
 * and must say so; `real-device-recording` is the value a later recording uses.
 */
export type RecordingProvenance = 'synthetic-authored' | 'real-device-recording';

/** A stick axis: three strictly ordered endpoints, mapped onto -1, 0 and +1. */
export interface StickEndpoints {
  /** Raw index inside a frame's `axes`, assigned by the profile. */
  readonly index: number;
  /** Negate the normalised value once, after normalisation. */
  readonly invert: boolean;
  readonly low: number;
  readonly center: number;
  readonly high: number;
}

/** A lever axis: two strictly ordered endpoints, mapped onto 0..1. */
export interface LeverEndpoints {
  readonly index: number;
  readonly invert: boolean;
  readonly low: number;
  readonly high: number;
}

export interface RadioAxes {
  readonly aileron: StickEndpoints;
  readonly elevator: StickEndpoints;
  readonly rudder: StickEndpoints;
  readonly throttle: LeverEndpoints;
}

export interface ConsoleAxes {
  readonly aileron: StickEndpoints;
  readonly elevator: StickEndpoints;
  readonly rudder: StickEndpoints;
  readonly throttleStick: StickEndpoints;
}

export interface ReportProfile<Axes> {
  readonly name: string;
  readonly axes: Axes;
}

/** One raw sample of every axis, stamped with the caller's own time. */
export interface ReportFrame {
  readonly atSeconds: number;
  readonly axes: readonly number[];
}

export interface RecordedReport<Kind extends ReportKind, Axes> {
  readonly kind: Kind;
  readonly recording: RecordingProvenance;
  readonly profile: ReportProfile<Axes>;
  readonly frames: readonly ReportFrame[];
}

export type RadioReport = RecordedReport<'radio', RadioAxes>;
export type ConsoleReport = RecordedReport<'console', ConsoleAxes>;
export type RecordedReportStream = RadioReport | ConsoleReport;

/** A radio frame replayed: the normalised channels and the core's controls. */
export interface ReplayedRadioFrame {
  readonly atSeconds: number;
  readonly channels: RadioChannels;
  readonly controls: ControlInputs;
}

/** A console frame replayed, with the timestamp delta the ratchet stepped by. */
export interface ReplayedConsoleFrame {
  readonly atSeconds: number;
  readonly deltaSeconds: number;
  readonly channels: ConsoleChannels;
  readonly controls: ControlInputs;
}

const REPORT_KINDS: readonly ReportKind[] = ['radio', 'console'];

const RECORDING_PROVENANCES: readonly RecordingProvenance[] = [
  'synthetic-authored',
  'real-device-recording',
];

const STREAM_KEYS = ['kind', 'recording', 'notes', 'profile', 'frames'];

const PROFILE_KEYS = ['name', 'notes', 'axes'];

const AXIS_KEYS = ['index', 'invert', 'low', 'center', 'high'];

const RADIO_AXES: readonly string[] = ['aileron', 'elevator', 'rudder', 'throttle'];

const CONSOLE_AXES: readonly string[] = ['aileron', 'elevator', 'rudder', 'throttleStick'];

/** The axes that are levers, per kind. Everything else is a stick. */
const LEVER_AXES: Readonly<Record<ReportKind, readonly string[]>> = {
  radio: ['throttle'],
  console: [],
};

function fail(message: string): never {
  throw new Error(`invalid recorded report: ${message}`);
}

/** Render a value for an error message: strings quoted, everything else literal. */
function describe(value: unknown): string {
  return typeof value === 'string' ? JSON.stringify(value) : String(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value as object)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

/** A stick axis mapped piecewise onto -1..+1, before inversion. */
function mapStick(raw: number, low: number, center: number, high: number): number {
  if (raw <= low) {
    return -1;
  }
  if (raw >= high) {
    return 1;
  }
  // The endpoints are validated as low < center < high, so neither divisor is 0
  // and each side lands inside -1..0 / 0..1 by construction.
  return raw < center ? (raw - center) / (center - low) : (raw - center) / (high - center);
}

/** A lever axis mapped linearly onto 0..1, with no midpoint, before inversion. */
function mapLever(raw: number, low: number, high: number): number {
  if (raw <= low) {
    return 0;
  }
  if (raw >= high) {
    return 1;
  }
  return (raw - low) / (high - low);
}

/**
 * One stick sample in the core's signs: clamp/clamp-shape by the endpoints,
 * degrade an unreadable sample to centre, then invert once.
 *
 * The degraded zero is returned before inversion, so an unusable axis can never
 * become a full deflection and never becomes `-0`.
 */
export function normaliseStickAxis(raw: number, axis: StickEndpoints): number {
  if (!Number.isFinite(raw)) {
    return 0;
  }
  const value = mapStick(raw, axis.low, axis.center, axis.high);
  return axis.invert && value !== 0 ? -value : value;
}

/**
 * One lever sample: mapped 0..1 by its endpoints, degraded to closed when it
 * cannot be read, then inverted once (`1 - value`) when the profile says so.
 */
export function normaliseLeverAxis(raw: number, axis: LeverEndpoints): number {
  if (!Number.isFinite(raw)) {
    return 0;
  }
  const value = mapLever(raw, axis.low, axis.high);
  return axis.invert ? 1 - value : value;
}

/** Read one raw sample out of a frame. Validation has already bounded `index`. */
function sample(frame: ReportFrame, axis: { readonly index: number }): number {
  const value = frame.axes[axis.index];
  return typeof value === 'number' ? value : Number.NaN;
}

function readIndex(name: string, axis: Record<string, unknown>, width: number): number {
  const value = axis.index;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    fail(`axis "${name}" raw index must be a non-negative integer, got ${describe(value)}`);
  }
  if (value >= width) {
    fail(`axis "${name}" raw index ${value} is outside the ${width} axes the frames carry`);
  }
  return value;
}

function readInvert(name: string, axis: Record<string, unknown>): boolean {
  const value = axis.invert;
  if (typeof value !== 'boolean') {
    fail(`axis "${name}" invert must be true or false, got ${describe(value)}`);
  }
  return value;
}

function readEndpoint(
  name: string,
  axis: Record<string, unknown>,
  key: 'low' | 'center' | 'high',
): number {
  const value = axis[key];
  if (value === undefined) {
    fail(`axis "${name}" is missing its ${key} endpoint`);
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    fail(`axis "${name}" ${key} endpoint is not finite`);
  }
  return value;
}

function readStick(name: string, axis: Record<string, unknown>): Omit<StickEndpoints, 'index'> {
  const low = readEndpoint(name, axis, 'low');
  const center = readEndpoint(name, axis, 'center');
  const high = readEndpoint(name, axis, 'high');
  if (!(low < center && center < high)) {
    fail(
      `axis "${name}" endpoints are not strictly increasing: low ${low}, center ${center}, high ${high}`,
    );
  }
  return { invert: readInvert(name, axis), low, center, high };
}

function readLever(name: string, axis: Record<string, unknown>): Omit<LeverEndpoints, 'index'> {
  if ('center' in axis) {
    fail(`axis "${name}" is a lever, so a center endpoint is unsupported`);
  }
  const low = readEndpoint(name, axis, 'low');
  const high = readEndpoint(name, axis, 'high');
  if (!(low < high)) {
    fail(`axis "${name}" endpoints are not strictly increasing: low ${low}, high ${high}`);
  }
  return { invert: readInvert(name, axis), low, high };
}

function requireAxis<T>(axes: ReadonlyMap<string, T>, name: string): T {
  const axis = axes.get(name);
  if (axis === undefined) {
    fail(`axis "${name}" is missing or not an object`);
  }
  return axis;
}

/**
 * Validate a parsed stream and freeze it. Throws with a message that names the
 * offending field, so a broken fixture or a broken profile fails at load rather
 * than mid-replay. Passing `expected` also rejects the other device class, with
 * a message that names it.
 */
function validateStream(raw: unknown, expected?: ReportKind): RecordedReportStream {
  if (!isRecord(raw)) {
    fail('payload is not an object');
  }

  const kind = raw.kind;
  if (kind !== 'radio' && kind !== 'console') {
    fail(
      `unsupported stream kind ${describe(kind)}, expected ${
        expected === undefined ? '"radio" or "console"' : `"${expected}"`
      }`,
    );
  }
  if (expected !== undefined && kind !== expected) {
    fail(`unsupported stream kind "${kind}", expected "${expected}"`);
  }

  const recording = raw.recording;
  if (!RECORDING_PROVENANCES.includes(recording as RecordingProvenance)) {
    fail(
      `unsupported recording provenance ${describe(
        recording,
      )}, expected "synthetic-authored" or "real-device-recording"`,
    );
  }

  for (const key of Object.keys(raw)) {
    if (!STREAM_KEYS.includes(key)) {
      fail(`unsupported stream key "${key}"`);
    }
  }

  if (!isRecord(raw.profile)) {
    fail('profile is missing or not an object');
  }
  const profile = raw.profile;
  for (const key of Object.keys(profile)) {
    if (!PROFILE_KEYS.includes(key)) {
      fail(`unsupported profile key "${key}"`);
    }
  }
  if (!isRecord(profile.axes)) {
    fail('profile.axes is missing or not an object');
  }
  const axesRaw = profile.axes;
  const axisNames = kind === 'radio' ? RADIO_AXES : CONSOLE_AXES;
  for (const name of axisNames) {
    if (axesRaw[name] === undefined) {
      fail(`missing axis assignment "${name}" for a ${kind} stream`);
    }
  }
  for (const name of Object.keys(axesRaw)) {
    if (!axisNames.includes(name)) {
      fail(`unsupported axis "${name}" for a ${kind} stream`);
    }
  }

  const framesRaw = raw.frames;
  if (!Array.isArray(framesRaw)) {
    fail('frames must be an array');
  }
  if (framesRaw.length === 0) {
    fail('frames must not be empty');
  }

  const frames: ReportFrame[] = [];
  let width = 0;
  for (let position = 0; position < framesRaw.length; position += 1) {
    const frameRaw = framesRaw[position];
    if (!isRecord(frameRaw)) {
      fail(`frame ${position} is not an object`);
    }
    const values = frameRaw.axes;
    if (!Array.isArray(values)) {
      fail(`frame ${position} raw axes must be an array`);
    }
    if (position === 0) {
      width = values.length;
    } else if (values.length !== width) {
      fail(`frame ${position} carries ${values.length} raw axes, expected ${width}`);
    }

    const atSeconds = frameRaw.atSeconds;
    if (typeof atSeconds !== 'number' || !Number.isFinite(atSeconds)) {
      fail(`frame ${position} timestamp must be a finite number, got ${describe(atSeconds)}`);
    }
    if (atSeconds < 0) {
      fail(`frame ${position} timestamp ${atSeconds} is negative`);
    }
    const previous: ReportFrame | undefined = frames[position - 1];
    if (previous !== undefined) {
      if (atSeconds === previous.atSeconds) {
        fail(`frame ${position} timestamp ${atSeconds} duplicates frame ${position - 1}`);
      }
      if (atSeconds < previous.atSeconds) {
        fail(
          `frame ${position} timestamp ${atSeconds} is not after frame ${position - 1} timestamp ${previous.atSeconds}`,
        );
      }
    }

    frames.push({
      atSeconds,
      // A non-numeric sample is an unreadable sample, not a broken stream: it
      // degrades in normalisation, exactly as a NaN does.
      axes: values.map((value) => (typeof value === 'number' ? value : Number.NaN)),
    });
  }

  const sticks = new Map<string, StickEndpoints>();
  const levers = new Map<string, LeverEndpoints>();
  const assigned = new Map<number, string>();
  const leverNames = LEVER_AXES[kind];
  for (const name of axisNames) {
    const axisRaw = axesRaw[name];
    if (!isRecord(axisRaw)) {
      fail(`axis "${name}" is missing or not an object`);
    }
    for (const key of Object.keys(axisRaw)) {
      if (!AXIS_KEYS.includes(key)) {
        fail(`axis "${name}" has an unsupported key "${key}"`);
      }
    }
    const index = readIndex(name, axisRaw, width);
    const owner = assigned.get(index);
    if (owner !== undefined) {
      fail(`raw index ${index} is assigned to both "${owner}" and "${name}"`);
    }
    assigned.set(index, name);
    if (leverNames.includes(name)) {
      levers.set(name, { ...readLever(name, axisRaw), index });
    } else {
      sticks.set(name, { ...readStick(name, axisRaw), index });
    }
  }

  const name = typeof profile.name === 'string' ? profile.name : `unnamed ${kind} stream`;
  const stream: RecordedReportStream =
    kind === 'radio'
      ? {
          kind,
          recording: recording as RecordingProvenance,
          profile: {
            name,
            axes: {
              aileron: requireAxis(sticks, 'aileron'),
              elevator: requireAxis(sticks, 'elevator'),
              rudder: requireAxis(sticks, 'rudder'),
              throttle: requireAxis(levers, 'throttle'),
            },
          },
          frames,
        }
      : {
          kind,
          recording: recording as RecordingProvenance,
          profile: {
            name,
            axes: {
              aileron: requireAxis(sticks, 'aileron'),
              elevator: requireAxis(sticks, 'elevator'),
              rudder: requireAxis(sticks, 'rudder'),
              throttleStick: requireAxis(sticks, 'throttleStick'),
            },
          },
          frames,
        };

  return deepFreeze(stream);
}

/** Validate any recorded stream. Throws `invalid recorded report: …` when broken. */
export function validateRecordedReport(raw: unknown): RecordedReportStream {
  return validateStream(raw);
}

/** Validate a stream that must be a radio's, rejecting a console's. */
export function validateRadioReport(raw: unknown): RadioReport {
  const stream = validateStream(raw, 'radio');
  if (stream.kind === 'radio') {
    return stream;
  }
  return fail(`unsupported stream kind "${stream.kind}", expected "radio"`);
}

/** Validate a stream that must be a console's, rejecting a radio's. */
export function validateConsoleReport(raw: unknown): ConsoleReport {
  const stream = validateStream(raw, 'console');
  if (stream.kind === 'console') {
    return stream;
  }
  return fail(`unsupported stream kind "${stream.kind}", expected "console"`);
}

/**
 * Replay a radio stream: every frame's raw samples mapped to the semantic
 * channels the profile names, then handed to `radioControlInputs` so the shaping
 * (expo, dual rate, trim) is applied exactly once, by the channel model.
 *
 * The throttle is the **physical** lever the profile maps, passed straight
 * through by the channel model (S6). Validation is complete before the first
 * frame, so a broken stream produces no partial result.
 */
export function replayRadio(aircraft: Aircraft, raw: unknown): readonly ReplayedRadioFrame[] {
  const stream = validateRadioReport(raw);
  const axes = stream.profile.axes;
  return stream.frames.map((frame) => {
    const channels: RadioChannels = {
      aileron: normaliseStickAxis(sample(frame, axes.aileron), axes.aileron),
      elevator: normaliseStickAxis(sample(frame, axes.elevator), axes.elevator),
      rudder: normaliseStickAxis(sample(frame, axes.rudder), axes.rudder),
      throttle: normaliseLeverAxis(sample(frame, axes.throttle), axes.throttle),
    };
    return {
      atSeconds: frame.atSeconds,
      channels,
      controls: radioControlInputs(aircraft, channels),
    };
  });
}

/**
 * Replay a console stream: the three sticks are shaped by the channel model, and
 * the throttle stick advances a `ThrottleRatchet` by each frame's **injected**
 * timestamp delta (the first frame's delta is its own `atSeconds`, measured from
 * stream start). No clock is read.
 *
 * The ratchet is a parameter so a caller can seed it or inspect where it ended.
 * It is stepped only after the whole stream validates: a rejected replay leaves
 * the lever exactly where it was.
 */
export function replayConsole(
  aircraft: Aircraft,
  raw: unknown,
  ratchet: ThrottleRatchet = new ThrottleRatchet(),
): readonly ReplayedConsoleFrame[] {
  const stream = validateConsoleReport(raw);
  const axes = stream.profile.axes;
  let previousSeconds = 0;
  return stream.frames.map((frame) => {
    const deltaSeconds = frame.atSeconds - previousSeconds;
    previousSeconds = frame.atSeconds;
    const channels: ConsoleChannels = {
      aileron: normaliseStickAxis(sample(frame, axes.aileron), axes.aileron),
      elevator: normaliseStickAxis(sample(frame, axes.elevator), axes.elevator),
      rudder: normaliseStickAxis(sample(frame, axes.rudder), axes.rudder),
      throttleStick: normaliseStickAxis(sample(frame, axes.throttleStick), axes.throttleStick),
    };
    return {
      atSeconds: frame.atSeconds,
      deltaSeconds,
      channels,
      controls: consoleControlInputs(aircraft, ratchet, channels, deltaSeconds),
    };
  });
}
