/**
 * The configuration axes as data, and the deltas that build each variant.
 *
 * `docs/plan.md` §3.2 declares three free axes over the base trainer — gear
 * (tricycle/conventional), power (electric/nitro), structure (balsa/foam) — and is
 * explicit about their shape: *each axis item contributes **deltas** to §3.1, never
 * a separate aircraft*. So an axis file is not a third aircraft file: it names one
 * parameter path at a time, says what the delta is, and states why. Three files,
 * two items each, is 2 x 2 x 2 = 8 configurations, and the combinator in
 * `index.ts` generates them — none of the eight is authored by hand (S2).
 *
 * **An unstated number is a tuning knob, so nothing here may be silently tuned.**
 * Every delta carries a `rationale`; every delta that is not arithmetic from
 * `docs/plan.md` or from a data file in this repository says `provisional: true`
 * and names a `basis` (what would settle it); and an item that declares deltas
 * carries the `assumption` the loader appends to each parameter group it touches,
 * because a group's own assumption describes the airframe the file came from and a
 * delta changes that airframe.
 *
 * **The core is not widened here.** A delta names a path into a §3.1 parameter
 * group and the layered payload goes through `validateAircraft`, so what comes out
 * is an `Aircraft` the core itself accepted — the gate the registry already uses,
 * not a second, laxer one. A path that names no parameter, a group instead of a
 * parameter, or a value of the wrong type is a load error with the path in it, and
 * a payload the core refuses comes back with the configuration id in front of the
 * core's own message.
 *
 * **What the core has no seam for is recorded, not forced.** Nitro's fuel burn
 * (the airframe getting lighter) and its aft CG travel have no state in
 * `src/core/simulation.ts`, whose mass and CG are per-airframe constants, and
 * balsa's stiffness has none in a rigid-body model; those live in each item's
 * `unmodelled` list, with the file that lacks the seam, rather than in a fake
 * number that would claim the airframe already is what it is not.
 */

import {
  deriveAll,
  validateAircraft,
  type Aircraft,
  type InertiaTensor,
} from '../../core/aircraft';

/** The three axes, in the order the default configuration is named in. */
export const AXIS_IDS = ['structure', 'power', 'gear'] as const;
export type AxisId = (typeof AXIS_IDS)[number];

/**
 * The items each axis may declare, in the order the axis file lists them.
 *
 * The ids are a closed set for the same reason `FlapSetting` is: they are names the
 * app, the tests and the default configuration compare, so an axis file that
 * invented a fourth material would be asking the rest of the project to fly
 * something nothing can name.
 */
export const AXIS_ITEM_IDS: Readonly<Record<AxisId, readonly string[]>> = {
  structure: ['foam', 'balsa'],
  power: ['electric', 'nitro'],
  gear: ['tricycle', 'conventional'],
};

export type StructureItemId = 'foam' | 'balsa';
export type PowerItemId = 'electric' | 'nitro';
export type GearItemId = 'tricycle' | 'conventional';

/** One item of each axis: what a configuration selects. */
export interface Selection {
  readonly structure: StructureItemId;
  readonly power: PowerItemId;
  readonly gear: GearItemId;
}

/** The operations a delta may ask for. A closed set, checked at load. */
export const DELTA_OPS = ['set', 'add', 'multiply', 'remove'] as const;
export type DeltaOp = (typeof DELTA_OPS)[number];

/**
 * The parameters an axis file may **create**, by exact path: the stations the other
 * gear layout has and the base file's layout does not.
 *
 * A base file declares only its own layout's pair of arms — the tricycle has no
 * `mainWheelArmAheadOfCg` and no tail wheel — so switching layouts has to write
 * parameters the payload does not carry yet. That is the one case a delta may add a
 * key, and it is a closed set rather than a free hand: every other path must land on
 * a parameter that is already there, so a typo cannot quietly become a parameter the
 * core never reads.
 */
export const CREATABLE_PATHS: readonly string[] = [
  'gear.mainWheelArmAheadOfCg',
  'gear.tailWheelArmBehindCg',
  'gear.tailWheelRadius',
  'gear.tailWheelAxleHeightBelowCg',
];

/**
 * One delta to one §3.1 parameter.
 *
 * `path` is dotted, and a segment ending in `[]` walks every element of an array:
 * the balsa item scales `pointMasses.items[].mass` because a distribution is a list
 * of stations, not a single number. `rationale` is required on every op, a removal
 * included, because a removal is a decision as much as an addition is.
 */
export interface ParameterDelta {
  readonly path: string;
  readonly op: DeltaOp;
  /** The new value, the amount added, or the factor multiplied by. Absent on `remove`. */
  readonly value?: number | string;
  /**
   * `set` only: the parameter does not exist on this airframe and the delta creates
   * it. Allowed only for a path in `CREATABLE_PATHS`.
   */
  readonly create?: boolean;
  /** Why this number, in one sentence. Required: an unexplained delta is a tuning knob. */
  readonly rationale: string;
  /** True when the number is not arithmetic from the plan or from a data file here. */
  readonly provisional?: boolean;
  /** Required when `provisional`: what would settle the number. */
  readonly basis?: string;
}

/**
 * The structure axis's damage tolerance, as a ratio to the base foam airframe.
 *
 * The damage threshold itself is §3.3 and belongs to M5, and the aircraft schema
 * has no group for it, so it is carried here rather than bent into a §3.1
 * parameter that means something else. It is a proxy on purpose: 1 is the base
 * airframe, and M5's calibration multiplies the real thresholds by it.
 */
export interface DamageThresholdProxy {
  readonly value: number;
  readonly rationale: string;
  readonly provisional?: boolean;
  readonly basis?: string;
}

/** A behaviour the axis names but this core cannot express yet. */
export interface UnmodelledBehaviour {
  readonly what: string;
  readonly why: string;
}

/** One item of one axis: a label, its deltas, and what it cannot do. */
export interface AxisItem {
  readonly axis: AxisId;
  readonly id: string;
  readonly label: string;
  readonly summary: string;
  /** The provenance note written onto every group this item's deltas touch. */
  readonly assumption?: string;
  readonly deltas: readonly ParameterDelta[];
  readonly damageThresholdProxy?: DamageThresholdProxy;
  readonly unmodelled?: readonly UnmodelledBehaviour[];
}

/** One axis, as its file declares it: two items and the question they answer. */
export interface Axis {
  readonly id: AxisId;
  readonly label: string;
  readonly question: string;
  readonly note?: string;
  readonly items: readonly [AxisItem, AxisItem];
}

/** One generated configuration: a stable id, a label and the selection behind them. */
export interface Configuration {
  readonly id: string;
  readonly label: string;
  readonly selection: Selection;
}

/**
 * The derived quantities the contract publishes (S4), computed from the final
 * airframe and never stored.
 *
 * These four and nothing else: wing loading, aspect ratio, stall speed and the
 * inertia tensor from the point-mass distribution — the numbers the plan says are
 * derived at load time, and the ones the picker shows so the user sees what the
 * axis changed.
 */
export interface ConfigurationDerivedValues {
  readonly wingLoading: number;
  readonly aspectRatio: number;
  readonly stallSpeed: number;
  readonly inertia: InertiaTensor;
}

/** One configuration with the airframe and the derived values it produces. */
export interface ConfigurationEntry {
  readonly configuration: Configuration;
  readonly aircraft: Aircraft;
  readonly derived: ConfigurationDerivedValues;
  readonly damageThresholdProxy: number;
}

/** The whole generated model: the axes, the eight configurations and their airframes. */
export interface ConfigurationsModel {
  readonly axes: readonly Axis[];
  readonly configurations: readonly Configuration[];
  readonly entries: readonly ConfigurationEntry[];
}

const DELTA_PATH = /^[A-Za-z][A-Za-z0-9]*(?:\[\]|\.[A-Za-z][A-Za-z0-9]*)*$/;

const AXIS_KEYS = ['axis', 'label', 'question', 'note', 'items'];
const ITEM_KEYS = [
  'id',
  'label',
  'summary',
  'assumption',
  'deltas',
  'damageThresholdProxy',
  'unmodelled',
];
const DELTA_KEYS = ['path', 'op', 'value', 'create', 'rationale', 'provisional', 'basis'];
const PROXY_KEYS = ['value', 'rationale', 'provisional', 'basis'];
const UNMODELLED_KEYS = ['what', 'why'];

/** A malformed or unloadable axis file: the message names the file's own field. */
function fail(message: string): never {
  throw new Error(`invalid configuration data: ${message}`);
}

/** A build-time refusal: the message names the configuration it refused to build. */
function refuse(message: string): never {
  throw new Error(message);
}

function isAxisId(value: unknown): value is AxisId {
  return typeof value === 'string' && (AXIS_IDS as readonly string[]).includes(value);
}

function isDeltaOp(value: unknown): value is DeltaOp {
  return typeof value === 'string' && (DELTA_OPS as readonly string[]).includes(value);
}

/** A non-empty string, or the message saying which field is missing it. */
function text(value: unknown, message: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    fail(message);
  }
  return value;
}

function rejectUnknownKeys(record: Record<string, unknown>, allowed: readonly string[], where: string): void {
  for (const key of Object.keys(record)) {
    if (!allowed.includes(key)) {
      fail(`${where} has an unknown key "${key}"`);
    }
  }
}

/**
 * Read one axis file: its header, its two items and every delta on them.
 *
 * One file is one axis, so the file says which axis it is and the loader refuses a
 * second file for the same axis — three axes, three files, no fourth source.
 */
function parseAxis(raw: unknown, position: number): Axis {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    fail(`axis file ${position} is not an object`);
  }
  const record = raw as Record<string, unknown>;
  if (typeof record.axis !== 'string') {
    fail(`axis file ${position} has no axis id`);
  }
  const declared = record.axis;
  if (!isAxisId(declared)) {
    fail(`unknown axis "${declared}"; the axes are ${AXIS_IDS.join(', ')}`);
  }
  const id: AxisId = declared;
  rejectUnknownKeys(record, AXIS_KEYS, `axis "${id}"`);

  const label = text(record.label, `axis "${id}" has no label`);
  const question = text(record.question, `axis "${id}" has no question`);
  const note = record.note === undefined ? undefined : text(record.note, `axis "${id}" note must be a non-empty string when it is there`);

  const rawItems = record.items;
  if (!Array.isArray(rawItems)) {
    fail(`axis "${id}" items must be an array`);
  }
  if (rawItems.length !== 2) {
    fail(
      `axis "${id}" declares ${rawItems.length} item${rawItems.length === 1 ? '' : 's'}; an axis has exactly two`,
    );
  }

  // The ids first, so a repeat is reported as a repeat and not as a missing item.
  const ids: string[] = [];
  rawItems.forEach((rawItem, index) => {
    if (typeof rawItem !== 'object' || rawItem === null || Array.isArray(rawItem)) {
      fail(`axis "${id}" item ${index + 1} is not an object`);
    }
    const itemId = (rawItem as Record<string, unknown>).id;
    if (typeof itemId !== 'string' || itemId.length === 0) {
      fail(`axis "${id}" item ${index + 1} has no id`);
    }
    if (ids.includes(itemId)) {
      fail(`axis "${id}" declares item id "${itemId}" twice`);
    }
    ids.push(itemId);
  });
  const known = AXIS_ITEM_IDS[id];
  for (const itemId of ids) {
    if (!known.includes(itemId)) {
      fail(
        `axis "${id}" item id "${itemId}" is not one this axis has; the ${id} items are ${known.join(', ')}`,
      );
    }
  }

  const items = rawItems.map((rawItem, index) =>
    parseItem(rawItem as Record<string, unknown>, id, index),
  );

  return Object.freeze({
    id,
    label,
    question,
    ...(note === undefined ? {} : { note }),
    items: Object.freeze([items[0] as AxisItem, items[1] as AxisItem]) as readonly [
      AxisItem,
      AxisItem,
    ],
  });
}

/** Read one axis item: its prose, its deltas, and the two lists that keep it honest. */
function parseItem(record: Record<string, unknown>, axis: AxisId, index: number): AxisItem {
  const id = record.id as string;
  const where = `axis "${axis}" item "${id}"`;
  rejectUnknownKeys(record, ITEM_KEYS, where);

  const label = text(record.label, `${where} has no label`);
  const summary = text(record.summary, `${where} has no summary`);
  const assumption =
    record.assumption === undefined
      ? undefined
      : text(record.assumption, `${where} assumption must be a non-empty string when it is there`);

  const rawDeltas = record.deltas;
  if (!Array.isArray(rawDeltas)) {
    fail(`${where} deltas must be an array`);
  }
  const deltas = rawDeltas.map((rawDelta, position) => parseDelta(rawDelta, where, position));
  if (deltas.length > 0 && assumption === undefined) {
    fail(`${where} declares deltas but no assumption`);
  }

  const rawProxy = record.damageThresholdProxy;
  if (axis === 'structure') {
    if (rawProxy === undefined) {
      fail(`${where} must declare a damageThresholdProxy`);
    }
  } else if (rawProxy !== undefined) {
    fail(`${where} declares a damageThresholdProxy; the threshold is the structure axis’s`);
  }
  const damageThresholdProxy =
    rawProxy === undefined ? undefined : parseProxy(rawProxy, where);

  const unmodelled = parseUnmodelled(record.unmodelled, where);

  return Object.freeze({
    axis,
    id,
    label,
    summary,
    ...(assumption === undefined ? {} : { assumption }),
    deltas: Object.freeze(deltas),
    ...(damageThresholdProxy === undefined ? {} : { damageThresholdProxy }),
    ...(unmodelled === undefined ? {} : { unmodelled }),
  });
}

/** Read one delta, refusing an unexplained, unplaced or impossible one by name. */
function parseDelta(raw: unknown, where: string, position: number): ParameterDelta {
  const index = position + 1;
  const at = `${where} delta ${index}`;
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    fail(`${at} is not an object`);
  }
  const record = raw as Record<string, unknown>;

  const path = record.path;
  if (typeof path !== 'string' || path.length === 0) {
    fail(`${at} has no path`);
  }
  if (!DELTA_PATH.test(path)) {
    fail(`${where} delta path "${path}" is malformed`);
  }
  const named = `${where} delta "${path}"`;

  if (!isDeltaOp(record.op)) {
    fail(
      `${named} has an unknown op "${String(record.op)}"; the ops are ${DELTA_OPS.join(', ')}`,
    );
  }
  const op = record.op;
  const value = record.value;

  if (op === 'remove') {
    if (value !== undefined) {
      fail(`${named} removes a parameter and cannot carry a value`);
    }
  } else if (value === undefined) {
    fail(`${named} has no value`);
  } else if (op === 'set') {
    if (typeof value !== 'string' && (typeof value !== 'number' || !Number.isFinite(value))) {
      fail(`${named} cannot set an object`);
    }
  } else if (typeof value !== 'number' || !Number.isFinite(value)) {
    fail(`${named} needs a finite number, got ${JSON.stringify(value)}`);
  } else if (op === 'multiply' && !(value > 0)) {
    fail(`${named} multiplies by ${value}; a factor must be positive and finite`);
  }

  const rationale = text(record.rationale, `${named} has no rationale`);
  rejectUnknownKeys(record, DELTA_KEYS, named);

  const create = record.create;
  if (create !== undefined) {
    if (typeof create !== 'boolean') {
      fail(`${named} create must be a boolean when it is there`);
    }
    if (create && op !== 'set') {
      fail(`${named} creates a parameter, which only the "set" op can do`);
    }
    if (create && !CREATABLE_PATHS.includes(path)) {
      fail(
        `${named} cannot be created; a configuration may only create a gear layout's own ` +
          `stations (${CREATABLE_PATHS.join(', ')})`,
      );
    }
  }

  const provisional = record.provisional;
  if (provisional !== undefined && typeof provisional !== 'boolean') {
    fail(`${named} provisional must be a boolean when it is there`);
  }
  const basis =
    record.basis === undefined
      ? undefined
      : text(record.basis, `${named} basis must be a non-empty string when it is there`);
  if (provisional === true && basis === undefined) {
    fail(`${named} is provisional but states no basis`);
  }

  return Object.freeze({
    path,
    op,
    ...(op === 'remove' ? {} : { value: value as number | string }),
    ...(create === undefined ? {} : { create }),
    rationale,
    ...(provisional === undefined ? {} : { provisional }),
    ...(basis === undefined ? {} : { basis }),
  });
}

function parseProxy(raw: unknown, where: string): DamageThresholdProxy {
  const at = `${where} damageThresholdProxy`;
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    fail(`${at} must be an object with a value and a rationale`);
  }
  const record = raw as Record<string, unknown>;
  const value = record.value;
  if (typeof value !== 'number' || !(value > 0)) {
    fail(`${at} value ${String(value)} must be positive`);
  }
  const rationale = text(record.rationale, `${at} has no rationale`);
  rejectUnknownKeys(record, PROXY_KEYS, at);
  const provisional = record.provisional;
  if (provisional !== undefined && typeof provisional !== 'boolean') {
    fail(`${at} provisional must be a boolean when it is there`);
  }
  const basis =
    record.basis === undefined
      ? undefined
      : text(record.basis, `${at} basis must be a non-empty string when it is there`);
  if (provisional === true && basis === undefined) {
    fail(`${at} is provisional but states no basis`);
  }
  return Object.freeze({
    value,
    rationale,
    ...(provisional === undefined ? {} : { provisional }),
    ...(basis === undefined ? {} : { basis }),
  });
}

function parseUnmodelled(raw: unknown, where: string): readonly UnmodelledBehaviour[] | undefined {
  if (raw === undefined) {
    return undefined;
  }
  if (!Array.isArray(raw)) {
    fail(`${where} unmodelled must be an array`);
  }
  const entries = raw.map((entry, index) => {
    const at = `${where} unmodelled ${index + 1}`;
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      fail(`${at} is not an object`);
    }
    const record = entry as Record<string, unknown>;
    const what = text(record.what, `${at} has no what`);
    const why = text(record.why, `${at} has no why`);
    rejectUnknownKeys(record, UNMODELLED_KEYS, at);
    return Object.freeze({ what, why });
  });
  return Object.freeze(entries);
}

/**
 * Read the axis files: each is validated, each axis appears exactly once, and the
 * three come back in the order the default configuration is named in.
 */
export function parseAxes(sources: readonly unknown[]): readonly Axis[] {
  const parsed = new Map<AxisId, Axis>();
  sources.forEach((source, index) => {
    const axis = parseAxis(source, index + 1);
    if (parsed.has(axis.id)) {
      fail(`axis "${axis.id}" is declared twice`);
    }
    parsed.set(axis.id, axis);
  });
  const ordered: Axis[] = [];
  for (const id of AXIS_IDS) {
    const axis = parsed.get(id);
    if (axis === undefined) {
      fail(`axis "${id}" is missing; a configuration needs all three axes (${AXIS_IDS.join(', ')})`);
    }
    ordered.push(axis);
  }
  return Object.freeze(ordered);
}

/** One axis of the model by id, or a refusal naming the one that is missing. */
function requireAxis(axes: readonly Axis[], id: AxisId): Axis {
  const axis = axes.find((candidate) => candidate.id === id);
  if (axis === undefined) {
    refuse(`configuration model has no "${id}" axis`);
  }
  return axis;
}

/** One configuration from one item of each axis: the id and the label are the selection. */
function makeConfiguration(structure: AxisItem, power: AxisItem, gear: AxisItem): Configuration {
  return Object.freeze({
    id: `${structure.id}-${power.id}-${gear.id}`,
    label: `${structure.label} / ${power.label} / ${gear.label}`,
    selection: Object.freeze({
      structure: structure.id as StructureItemId,
      power: power.id as PowerItemId,
      gear: gear.id as GearItemId,
    }),
  });
}

/**
 * The eight configurations, generated from the axes: every item of every axis,
 * crossed with every item of the other two. Not authored, and not deduplicated by
 * hand — two items per axis is exactly eight, and the id is the selection, so
 * eight distinct selections are eight distinct ids.
 */
export function buildConfigurations(axes: readonly Axis[]): readonly Configuration[] {
  const structure = requireAxis(axes, 'structure');
  const power = requireAxis(axes, 'power');
  const gear = requireAxis(axes, 'gear');
  const configurations: Configuration[] = [];
  for (const structureItem of structure.items) {
    for (const powerItem of power.items) {
      for (const gearItem of gear.items) {
        configurations.push(makeConfiguration(structureItem, powerItem, gearItem));
      }
    }
  }
  return Object.freeze(configurations);
}

/** The item a configuration selects on one axis. */
function selectedItem(axes: readonly Axis[], axisId: AxisId, itemId: string, configurationId: string): AxisItem {
  const axis = axes.find((candidate) => candidate.id === axisId);
  if (axis === undefined) {
    refuse(`configuration "${configurationId}" has no "${axisId}" axis to build from`);
  }
  const item = axis.items.find((candidate) => candidate.id === itemId);
  if (item === undefined) {
    refuse(
      `configuration "${configurationId}" selects "${itemId}" on the "${axisId}" axis, which that axis does not declare`,
    );
  }
  return item;
}

/** The top-level group a delta path lives in. */
function groupOf(path: string): string {
  const first = path.split('.')[0] as string;
  return first.endsWith('[]') ? first.slice(0, -2) : first;
}

/**
 * Apply one delta to the payload, or refuse it by name.
 *
 * The path is walked against the payload that is there, so a delta cannot invent a
 * parameter: it must land on an existing leaf, of the type its op can take. That is
 * what keeps the axis files deltas to §3.1 rather than a second schema nothing
 * validates.
 */
function applyDelta(payload: Record<string, unknown>, delta: ParameterDelta, where: string): void {
  const segments = delta.path.split('.');
  const group = groupOf(delta.path);
  const container = payload[group];
  if (typeof container !== 'object' || container === null || Array.isArray(container)) {
    fail(`${where}: delta path "${delta.path}" is not a parameter group`);
  }
  applySegments(container as Record<string, unknown>, segments.slice(1), delta, group, where);
}

function applySegments(
  node: Record<string, unknown>,
  segments: readonly string[],
  delta: ParameterDelta,
  scope: string,
  where: string,
): void {
  const head = segments[0];
  if (head === undefined) {
    fail(`${where}: delta path "${delta.path}" is a group and a delta applies to one parameter`);
  }
  const each = head.endsWith('[]');
  const key = each ? head.slice(0, -2) : head;
  const element = node[key];

  if (element === undefined) {
    if (delta.op === 'remove') {
      fail(`${where}: delta path "${delta.path}" is not on this airframe and cannot be removed`);
    }
    // A layout swap writes stations the base layout does not carry: the closed set
    // in CREATABLE_PATHS is the only place a delta may add a key.
    if (delta.create === true) {
      if (segments.length !== 1) {
        fail(`${where}: delta path "${delta.path}" can only create a parameter of a group`);
      }
      node[key] = delta.value as number | string;
      return;
    }
    fail(`${where}: delta path "${delta.path}" names no parameter in "${scope}"`);
  }

  if (Array.isArray(element)) {
    if (!each) {
      fail(`${where}: delta path "${delta.path}" walks the array "${key}" without []`);
    }
    for (const entry of element) {
      if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
        fail(`${where}: delta path "${delta.path}" walks a non-object element of "${key}"`);
      }
      applySegments(entry as Record<string, unknown>, segments.slice(1), delta, `${scope}.${key}`, where);
    }
    return;
  }

  if (segments.length > 1) {
    if (typeof element !== 'object' || element === null) {
      fail(`${where}: delta path "${delta.path}" walks through "${key}", which is not a group`);
    }
    applySegments(element as Record<string, unknown>, segments.slice(1), delta, `${scope}.${key}`, where);
    return;
  }

  if (each) {
    fail(`${where}: delta path "${delta.path}" marks "${key}" as an array but it is not one`);
  }
  // Removing a whole sub-group is legitimate — the tricycle's measured nose gear
  // box has no place on a taildragger — but setting or scaling one is not: a delta
  // applies to one parameter.
  if (typeof element === 'object' && delta.op !== 'remove') {
    fail(`${where}: delta path "${delta.path}" is a group and a delta applies to one parameter`);
  }

  if (delta.op === 'remove') {
    delete node[key];
    return;
  }
  if (delta.op === 'set') {
    const value = delta.value as number | string;
    if (typeof element !== typeof value) {
      fail(
        `${where}: delta path "${delta.path}" holds a ${typeof element === 'number' ? 'number' : 'string'} ` +
          `and cannot be set to ${JSON.stringify(value)}`,
      );
    }
    node[key] = value;
    return;
  }
  if (typeof element !== 'number') {
    fail(
      `${where}: delta path "${delta.path}" is not a number, so it cannot be ` +
        `${delta.op === 'add' ? 'added to' : 'multiplied'}`,
    );
  }
  node[key] =
    delta.op === 'add'
      ? element + (delta.value as number)
      : element * (delta.value as number);
}

/**
 * Append an item's provenance note to every group its deltas touched.
 *
 * A group's `assumption` describes the airframe the file came from; a delta changes
 * that airframe, so the note is kept and the delta is stated after it. Nothing is
 * appended for the identity items, which is why the default configuration's groups
 * stay byte-identical to the base file's.
 */
function appendAssumptions(
  payload: Record<string, unknown>,
  groups: ReadonlySet<string>,
  note: string,
): void {
  for (const name of groups) {
    const group = payload[name];
    if (typeof group !== 'object' || group === null) {
      continue;
    }
    const record = group as Record<string, unknown>;
    const existing = typeof record.assumption === 'string' ? record.assumption : '';
    record.assumption = existing.length > 0 ? `${existing}\n\n${note}` : note;
  }
}

/**
 * Layer a configuration's deltas onto the base payload.
 *
 * The base is cloned, never mutated: the Ranger file is the airframe every
 * configuration is a delta from, and a build that wrote into it would change the
 * default trainer and the aircraft the owner flies.
 */
function applyConfiguration(
  base: unknown,
  axes: readonly Axis[],
  configuration: Configuration,
): Record<string, unknown> {
  if (typeof base !== 'object' || base === null || Array.isArray(base)) {
    refuse(`configuration "${configuration.id}" needs an airframe payload to build from`);
  }
  const payload = JSON.parse(JSON.stringify(base)) as Record<string, unknown>;
  for (const axisId of AXIS_IDS) {
    const item = selectedItem(axes, axisId, configuration.selection[axisId], configuration.id);
    const touched = new Set<string>();
    for (const delta of item.deltas) {
      applyDelta(payload, delta, `configuration "${configuration.id}"`);
      touched.add(groupOf(delta.path));
    }
    if (item.assumption !== undefined && touched.size > 0) {
      appendAssumptions(payload, touched, item.assumption);
    }
  }
  return payload;
}

/**
 * The checks the layered payload gets before the core sees it.
 *
 * The core refuses a non-positive all-up mass and every malformed group, but it has
 * no reason to know a CD0, and it cannot know that a `pointMasses` distribution must
 * still sum to the airframe's own mass. Both are consequences of the deltas — a
 * structure factor written on one of the two fields and not the other — so they are
 * checked here, with the configuration named and the number printed.
 */
function checkPayload(payload: Record<string, unknown>, configurationId: string): void {
  const massGroup = payload.mass as Record<string, unknown> | undefined;
  const mass = massGroup?.allUpMass;
  if (typeof mass === 'number' && !(mass > 0)) {
    fail(
      `configuration "${configurationId}" has an all-up mass of ${mass.toFixed(4)} kg; mass must be positive`,
    );
  }
  const dragGroup = payload.drag as Record<string, unknown> | undefined;
  const cd0 = dragGroup?.cd0;
  if (typeof cd0 === 'number' && cd0 < 0) {
    fail(
      `configuration "${configurationId}" has a zero-lift drag coefficient of ${cd0.toFixed(4)}; CD0 cannot be negative`,
    );
  }
  const items = (payload.pointMasses as Record<string, unknown> | undefined)?.items;
  if (typeof mass === 'number' && Array.isArray(items)) {
    let total = 0;
    for (const item of items) {
      const value = (item as Record<string, unknown> | null)?.mass;
      total += typeof value === 'number' ? value : 0;
    }
    // Relative to the airframe's own mass: the base file sums its distribution to
    // the published figure, so a factor applied to one and not the other shows up
    // here as a distribution that contradicts the total.
    if (Math.abs(total - mass) > 1e-9) {
      fail(
        `configuration "${configurationId}" declares point masses that sum to ${total.toFixed(4)} kg ` +
          `against an all-up mass of ${mass.toFixed(4)} kg`,
      );
    }
  }
}

/**
 * Freeze a derived record deeply: an entry is built once and shared by every caller,
 * so a mutable inertia tensor would be a number one reader could change for the
 * next — the same purity `deriveAll` promises (tests/unit/aircraft.test.ts).
 */
function freezeDerived(values: ConfigurationDerivedValues): ConfigurationDerivedValues {
  Object.freeze(values.inertia);
  return Object.freeze(values);
}

/**
 * The derived quantities, computed from the airframe the configuration built.
 *
 * Not read from a table and never stored: `deriveAll` recomputes each one from the
 * final parameters, so a delta on the mass or the drag moves them and no hand-typed
 * copy can drift from the geometry (S4).
 */
export function derivedValuesOf(aircraft: Aircraft): ConfigurationDerivedValues {
  const derived = deriveAll(aircraft);
  return freezeDerived({
    wingLoading: derived.wingLoading,
    aspectRatio: derived.aspectRatio,
    stallSpeed: derived.stallSpeed,
    inertia: derived.inertia,
  });
}

/**
 * Build one configuration's airframe: layer its deltas onto the base payload, check
 * what the deltas cannot, and hand the result to the core's own loader.
 */
export function buildAircraft(
  base: unknown,
  axes: readonly Axis[],
  configuration: Configuration,
): Aircraft {
  const payload = applyConfiguration(base, axes, configuration);
  checkPayload(payload, configuration.id);
  try {
    return validateAircraft(payload);
  } catch (error) {
    refuse(
      `configuration "${configuration.id}" produces an aircraft the loader refuses: ` +
        `${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/**
 * The whole model: three validated axes, the eight generated configurations, and
 * each configuration's airframe with its derived values, built once at load.
 *
 * Built eagerly for the same reason the registry is: a configuration that cannot be
 * loaded is a load error, not an entry a selector silently drops. Eight small
 * airframes cost microseconds, and every caller then shares one frozen object per
 * configuration.
 */
export function loadConfigurations(
  sources: readonly unknown[],
  base: unknown,
): ConfigurationsModel {
  const axes = parseAxes(sources);
  const configurations = buildConfigurations(axes);
  const entries = configurations.map((configuration): ConfigurationEntry => {
    const aircraft = buildAircraft(base, axes, configuration);
    const structure = selectedItem(
      axes,
      'structure',
      configuration.selection.structure,
      configuration.id,
    );
    return Object.freeze({
      configuration,
      aircraft,
      derived: derivedValuesOf(aircraft),
      damageThresholdProxy: structure.damageThresholdProxy?.value ?? Number.NaN,
    });
  });
  return Object.freeze({
    axes,
    configurations,
    entries: Object.freeze(entries),
  });
}
