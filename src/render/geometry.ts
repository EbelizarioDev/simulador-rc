/**
 * The airframe as geometry, from the data file and from nothing else.
 *
 * S3 is the rule this file exists to keep: every dimension of the aircraft is a
 * number in `src/data/aircraft/ranger-v2-1220.json`, and the mesh is a function of
 * it. Nothing here reads the DOM, opens a WebGL context or draws: these are pure
 * functions returning `BufferGeometry`, so `tests/render/geometry.test.ts` can
 * measure the span, the tail area, the wheel radius, the track and the overall
 * length in Node and fail when the data and the mesh disagree.
 *
 * **Local frame.** Every geometry is built in the airframe's own three axes:
 * `+x` forward (the nose points at +x), `+y` up, `+z` to the right wing. That is
 * the core's body frame (X forward, Y right, Z down) turned Y-up by
 * `src/render/frame.ts`, so the model's attitude is one quaternion and its parts
 * never think about world axes.
 *
 * **What is a data dimension and what is a shape ratio.** The spans, areas, the
 * overall length, the three gear stations, the wheel radius and the propeller's
 * diameter and pitch are read from the aircraft. The data file does not carry a
 * taper ratio, a thickness-to-chord ratio, a fin height or a fuselage width; those
 * are declared below as named ratios *of* a published dimension, so they can be
 * argued with and so that changing a published dimension still changes the mesh.
 *
 * **The one inconsistency the data file has, measured here.** The published
 * overall length is 0.947 m and the published wing chord is 0.208 m, so the wing's
 * leading edge sits 0.055 m ahead of the CG. The gear group puts the nose wheel
 * 0.456 m ahead of the CG and the tail group puts the tailplane's moment arm 0.55 m
 * behind it: those two numbers alone need 0.456 + 0.55 + a tail chord ≈ 1.09 m of
 * fuselage, and the spinner has to be in front of the nose wheel. They cannot all
 * be true at 0.947 m. This file obeys the **published** length — the extents are a
 * fact and the moment arm is an estimate — and places the tail surfaces as far aft
 * as the fuselage allows, which gives a visual tail arm of about 0.36 m instead of
 * the estimated 0.55 m. That is a finding for the owner's tape measure, not a
 * number to fudge: the physics still uses 0.55 m from the data file, and the
 * discrepancy is written down in `odd/tasks/render-3d.md`'s log.
 */

import {
  BufferGeometry,
  CircleGeometry,
  CylinderGeometry,
  Float32BufferAttribute,
  Quaternion,
  SphereGeometry,
  Vector3,
} from 'three';

import { meanChord, type Aircraft } from '../core/aircraft';

/* -------------------------------------------------------------------------- */
/* Shape ratios the data file does not carry                                   */
/* -------------------------------------------------------------------------- */

/** Wing tip chord over root chord. Cosmetic; the span and the area are the data. */
export const WING_TAPER_RATIO = 0.7;

/** Tailplane tip over root chord. */
export const TAILPLANE_TAPER_RATIO = 0.6;

/** Fin tip over root chord. */
export const FIN_TAPER_RATIO = 0.5;

/** Wing section thickness over the mean chord: an EPO trainer is about a tenth. */
export const WING_THICKNESS_TO_CHORD = 0.1;

/** Tailplane section thickness over its mean chord. */
export const TAILPLANE_THICKNESS_TO_CHORD = 0.08;

/** Fin thickness over its mean chord. */
export const FIN_THICKNESS_TO_CHORD = 0.06;

/** Fuselage width as a fraction of the propeller diameter (the motor box). */
export const FUSELAGE_WIDTH_TO_PROP_DIAMETER = 0.35;

/** Fuselage height as a fraction of the mean wing chord. */
export const FUSELAGE_HEIGHT_TO_WING_CHORD = 0.55;

/** Fin height as a fraction of the tailplane span. */
export const FIN_HEIGHT_TO_TAILPLANE_SPAN = 0.5;

/**
 * How far the spinner nose reaches ahead of the propeller disc, as a fraction of
 * the propeller radius. This is what makes the published overall length and the
 * published nose-wheel station agree: the disc sits over the nose leg and the
 * spinner cone is the front-most point of the aircraft.
 */
export const SPINNER_LENGTH_TO_PROP_RADIUS = 0.5;

/** Hub radius as a fraction of the propeller radius. */
export const PROP_HUB_TO_RADIUS = 0.12;

/** Hub length as a fraction of the propeller pitch. */
export const PROP_HUB_LENGTH_TO_PITCH = 0.25;

/** Blade chord as a fraction of the propeller radius. */
export const PROP_BLADE_CHORD_TO_RADIUS = 0.18;

/** Blade thickness as a fraction of the propeller radius. */
export const PROP_BLADE_THICKNESS_TO_RADIUS = 0.03;

/** The blade element whose incidence the pitch sets: three quarters out. */
export const PROP_BLADE_INCIDENCE_RADIUS_FRACTION = 0.75;

/** Wheel width (the tyre's axial thickness) as a fraction of its radius. */
export const WHEEL_WIDTH_TO_RADIUS = 0.9;

/**
 * How many sides the tyre is drawn with. It matters to a test, not to the eye: a
 * polygon's bounding box is a shade smaller than the circle it stands in for, so
 * `tests/render/geometry.test.ts` compares the measured span against the inscribed
 * circle this number defines instead of pretending the tyre is perfectly round.
 */
export const WHEEL_SEGMENTS = 48;

/** Canopy length as a fraction of the mean wing chord. */
export const CANOPY_LENGTH_TO_WING_CHORD = 0.6;

/**
 * The canopy's centre, ahead of the wing's leading edge, in mean chords. It is
 * the pilot's station: the cockpit camera is put inside it, so the two cannot
 * disagree about where the pilot sits.
 */
export const CANOPY_STATION_TO_WING_CHORD = 0.6;

/** Canopy width as a fraction of the fuselage width. */
export const CANOPY_WIDTH_TO_FUSELAGE_WIDTH = 0.8;

/** Canopy height as a fraction of the fuselage height. */
export const CANOPY_HEIGHT_TO_FUSELAGE_HEIGHT = 0.5;

/** Gear leg (strut) radius, metres. Cosmetic, and deliberately thin. */
export const GEAR_LEG_RADIUS_M = 0.004;

/* -------------------------------------------------------------------------- */
/* Dimensions                                                                  */
/* -------------------------------------------------------------------------- */

/** A lifting surface laid out flat (wing or tailplane), in local three axes. */
export interface PanelDimensions {
  readonly span: number;
  readonly rootChord: number;
  readonly tipChord: number;
  /** Planform area of the panel, `span * (root + tip) / 2`. */
  readonly area: number;
  readonly thickness: number;
  /** Local x of the leading edge at the root; + is forward. */
  readonly leadingEdgeX: number;
  /** Local y (up) of the panel's mid-plane. */
  readonly midPlaneY: number;
}

/** The vertical fin: a panel standing on the fuselage. */
export interface FinDimensions {
  readonly height: number;
  readonly rootChord: number;
  readonly tipChord: number;
  readonly area: number;
  readonly thickness: number;
  readonly leadingEdgeX: number;
  /** Local y where the fin's root sits: the top of the fuselage. */
  readonly baseY: number;
}

/** The propeller, including the incidence the published pitch implies. */
export interface PropellerDimensions {
  readonly diameter: number;
  readonly radius: number;
  readonly pitch: number;
  readonly blades: number;
  readonly hubRadius: number;
  readonly hubLength: number;
  readonly bladeLength: number;
  readonly bladeChord: number;
  readonly bladeThickness: number;
  /** Blade incidence at 3/4 radius, radians: `atan2(pitch, 2*pi*0.75*r)`. */
  readonly incidenceRad: number;
  /** Local x of the propeller disc: over the nose leg. */
  readonly stationX: number;
}

/** The tricycle gear: three stations, one track, one tyre. */
export interface GearDimensions {
  readonly mainStationX: number;
  readonly noseStationX: number;
  readonly halfTrack: number;
  readonly track: number;
  readonly wheelRadius: number;
  readonly wheelWidth: number;
  /** Local y of the axle line, negative because it is below the CG. */
  readonly axleY: number;
}

/** The canopy bubble, which is also where the pilot's eye is. */
export interface CanopyDimensions {
  readonly stationX: number;
  readonly length: number;
  readonly width: number;
  readonly height: number;
  /** Local y of the ellipsoid's centre. */
  readonly centreY: number;
}

/** Everything the meshes were built from, so a test can check the arithmetic. */
export interface AirframeDimensions {
  readonly length: number;
  /** Local x of the front-most point: the spinner. */
  readonly noseX: number;
  /** Local x of the aft-most point: the rudder's trailing edge. */
  readonly tailX: number;
  readonly fuselageWidth: number;
  readonly fuselageHeight: number;
  readonly wing: PanelDimensions;
  readonly tailplane: PanelDimensions;
  readonly fin: FinDimensions;
  readonly propeller: PropellerDimensions;
  readonly gear: GearDimensions;
  readonly canopy: CanopyDimensions;
  /** CG height above the strip with all three wheels on it, metres. */
  readonly restHeight: number;
}

/**
 * The airframe's dimensions, every one of them from `aircraft`.
 *
 * Read the block above about the longitudinal layout before changing anything
 * here: the published length wins over the estimated tail arm.
 */
export function airframeDimensions(aircraft: Aircraft): AirframeDimensions {
  const { geometry, gear, prop, mass } = aircraft;
  const chord = meanChord(aircraft);

  const fuselageWidth = prop.diameter * FUSELAGE_WIDTH_TO_PROP_DIAMETER;
  const fuselageHeight = chord * FUSELAGE_HEIGHT_TO_WING_CHORD;

  const wingRootChord = (2 * chord) / (1 + WING_TAPER_RATIO);
  const wingTipChord = wingRootChord * WING_TAPER_RATIO;
  const wing: PanelDimensions = {
    span: geometry.wingspan,
    rootChord: wingRootChord,
    tipChord: wingTipChord,
    area: (geometry.wingspan * (wingRootChord + wingTipChord)) / 2,
    thickness: chord * WING_THICKNESS_TO_CHORD,
    leadingEdgeX: mass.cgFromLeadingEdge.nominal,
    midPlaneY: fuselageHeight / 2,
  };

  const propellerRadius = prop.diameter / 2;
  const noseX = gear.noseWheelArmAheadOfCg + propellerRadius * SPINNER_LENGTH_TO_PROP_RADIUS;
  const tailX = noseX - geometry.overallLength;

  const tailplaneMeanChord = geometry.horizontalTailArea / geometry.horizontalTailSpan;
  const tailplaneRootChord = (2 * tailplaneMeanChord) / (1 + TAILPLANE_TAPER_RATIO);
  const tailplaneTipChord = tailplaneRootChord * TAILPLANE_TAPER_RATIO;
  const tailplane: PanelDimensions = {
    span: geometry.horizontalTailSpan,
    rootChord: tailplaneRootChord,
    tipChord: tailplaneTipChord,
    area: (geometry.horizontalTailSpan * (tailplaneRootChord + tailplaneTipChord)) / 2,
    thickness: tailplaneMeanChord * TAILPLANE_THICKNESS_TO_CHORD,
    // The trailing edge at the root is the tail tip; the fuselage ends there.
    leadingEdgeX: tailX + tailplaneRootChord,
    midPlaneY: 0,
  };

  const finHeight = geometry.horizontalTailSpan * FIN_HEIGHT_TO_TAILPLANE_SPAN;
  const finMeanChord = geometry.verticalTailArea / finHeight;
  const finRootChord = (2 * finMeanChord) / (1 + FIN_TAPER_RATIO);
  const fin: FinDimensions = {
    height: finHeight,
    rootChord: finRootChord,
    tipChord: finRootChord * FIN_TAPER_RATIO,
    area: (finHeight * (finRootChord + finRootChord * FIN_TAPER_RATIO)) / 2,
    thickness: finMeanChord * FIN_THICKNESS_TO_CHORD,
    leadingEdgeX: tailX + finRootChord,
    baseY: fuselageHeight / 2,
  };

  const propeller: PropellerDimensions = {
    diameter: prop.diameter,
    radius: propellerRadius,
    pitch: prop.pitch,
    blades: prop.blades,
    hubRadius: propellerRadius * PROP_HUB_TO_RADIUS,
    hubLength: prop.pitch * PROP_HUB_LENGTH_TO_PITCH,
    bladeLength: propellerRadius * (1 - PROP_HUB_TO_RADIUS),
    bladeChord: propellerRadius * PROP_BLADE_CHORD_TO_RADIUS,
    bladeThickness: propellerRadius * PROP_BLADE_THICKNESS_TO_RADIUS,
    // A blade element at 3/4 radius advances one pitch per revolution, so its
    // incidence is atan(pitch / circumference at that radius). The published pitch
    // is the one number that makes a propeller a propeller instead of a paddle.
    incidenceRad: Math.atan2(
      prop.pitch,
      2 * Math.PI * PROP_BLADE_INCIDENCE_RADIUS_FRACTION * propellerRadius,
    ),
    stationX: gear.noseWheelArmAheadOfCg,
  };

  const gearDimensions: GearDimensions = {
    mainStationX: -gear.mainWheelArmBehindCg,
    noseStationX: gear.noseWheelArmAheadOfCg,
    halfTrack: gear.halfTrack,
    track: 2 * gear.halfTrack,
    wheelRadius: gear.wheelRadius,
    wheelWidth: gear.wheelRadius * WHEEL_WIDTH_TO_RADIUS,
    axleY: -gear.axleHeightBelowCg,
  };

  const canopyHeight = fuselageHeight * CANOPY_HEIGHT_TO_FUSELAGE_HEIGHT;
  const canopy: CanopyDimensions = {
    stationX: wing.leadingEdgeX + chord * CANOPY_STATION_TO_WING_CHORD,
    length: chord * CANOPY_LENGTH_TO_WING_CHORD,
    width: fuselageWidth * CANOPY_WIDTH_TO_FUSELAGE_WIDTH,
    height: canopyHeight,
    centreY: fuselageHeight / 2 - canopyHeight * 0.3,
  };

  return {
    length: geometry.overallLength,
    noseX,
    tailX,
    fuselageWidth,
    fuselageHeight,
    wing,
    tailplane,
    fin,
    propeller,
    gear: gearDimensions,
    canopy,
    restHeight: gear.axleHeightBelowCg + gear.wheelRadius,
  };
}

/* -------------------------------------------------------------------------- */
/* Geometry builders                                                           */
/* -------------------------------------------------------------------------- */

/** Wrap a bare triangle soup as a geometry with flat (per-face) normals. */
function finish(positions: readonly number[]): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute([...positions], 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  return geometry;
}

/**
 * Push one triangle, wound so its normal points away from `inside`.
 *
 * Winding is derived rather than hand-written: a hand-written index list is how a
 * mesh ends up with one black face that nobody notices until the sun happens to be
 * behind the camera. Deriving it from the centroid of the solid cannot be wrong
 * for the convex hexahedra and the tube rings this file builds.
 */
function pushTriangle(
  positions: number[],
  a: Vector3,
  b: Vector3,
  c: Vector3,
  inside: Vector3,
): void {
  const normal = new Vector3().subVectors(b, a).cross(new Vector3().subVectors(c, a));
  const centre = new Vector3().add(a).add(b).add(c).multiplyScalar(1 / 3);
  const outward = new Vector3().subVectors(centre, inside);
  const order = normal.dot(outward) < 0 ? [a, c, b] : [a, b, c];
  for (const vertex of order) {
    positions.push(vertex.x, vertex.y, vertex.z);
  }
}

/** Push a quad as two triangles, wound outward from `inside`. */
function pushQuad(
  positions: number[],
  a: Vector3,
  b: Vector3,
  c: Vector3,
  d: Vector3,
  inside: Vector3,
): void {
  pushTriangle(positions, a, b, c, inside);
  pushTriangle(positions, a, c, d, inside);
}

/** The six faces of a hexahedron whose corners are the eight handed in. */
const HULL_FACES: readonly (readonly [number, number, number, number])[] = [
  [0, 4, 5, 1], // top
  [3, 7, 6, 2], // bottom
  [0, 3, 7, 4], // leading edge
  [1, 5, 6, 2], // trailing edge
  [0, 1, 2, 3], // root
  [4, 5, 6, 7], // tip
];

/**
 * A hexahedron from eight corners, in this order:
 * root leading-edge top, root trailing-edge top, root trailing-edge bottom, root
 * leading-edge bottom, then the same four at the tip.
 */
function hullGeometry(corners: readonly Vector3[]): BufferGeometry {
  const inside = new Vector3();
  for (const corner of corners) {
    inside.add(corner);
  }
  inside.multiplyScalar(1 / corners.length);

  const positions: number[] = [];
  for (const [a, b, c, d] of HULL_FACES) {
    pushQuad(
      positions,
      corners[a] as Vector3,
      corners[b] as Vector3,
      corners[c] as Vector3,
      corners[d] as Vector3,
      inside,
    );
  }
  return finish(positions);
}

/** Concatenate position-only geometries; the normals are recomputed after. */
function mergePositions(geometries: readonly BufferGeometry[]): BufferGeometry {
  const positions: number[] = [];
  for (const geometry of geometries) {
    const source = geometry.index === null ? geometry : geometry.toNonIndexed();
    const attribute = source.getAttribute('position');
    for (let index = 0; index < attribute.count; index += 1) {
      positions.push(attribute.getX(index), attribute.getY(index), attribute.getZ(index));
    }
  }
  return finish(positions);
}

/** One half of a horizontal panel, from the centreline out to one tip. */
function panelHalf(dimensions: PanelDimensions, side: 1 | -1): BufferGeometry {
  const halfThickness = dimensions.thickness / 2;
  const y = dimensions.midPlaneY;
  const leading = dimensions.leadingEdgeX;
  const tipZ = side * (dimensions.span / 2);
  return hullGeometry([
    new Vector3(leading, y + halfThickness, 0),
    new Vector3(leading - dimensions.rootChord, y + halfThickness, 0),
    new Vector3(leading - dimensions.rootChord, y - halfThickness, 0),
    new Vector3(leading, y - halfThickness, 0),
    new Vector3(leading, y + halfThickness, tipZ),
    new Vector3(leading - dimensions.tipChord, y + halfThickness, tipZ),
    new Vector3(leading - dimensions.tipChord, y - halfThickness, tipZ),
    new Vector3(leading, y - halfThickness, tipZ),
  ]);
}

/** A flat, tapered lifting surface: two halves, unswept, no dihedral. */
function horizontalPanelGeometry(dimensions: PanelDimensions): BufferGeometry {
  return mergePositions([panelHalf(dimensions, 1), panelHalf(dimensions, -1)]);
}

/**
 * The wing.
 *
 * **No dihedral**, deliberately. The data file has no dihedral angle, and the
 * `clBetaPerRad = -0.09` in its lateral group is a *coefficient*, not a
 * measurement of the V: deriving an angle from it would invent a geometry that
 * the physics does not read, which is exactly the second source of truth this
 * project refuses. A flat high wing is what the data supports.
 */
export function wingGeometry(dimensions: AirframeDimensions): BufferGeometry {
  return horizontalPanelGeometry(dimensions.wing);
}

/** The tailplane. */
export function tailplaneGeometry(dimensions: AirframeDimensions): BufferGeometry {
  return horizontalPanelGeometry(dimensions.tailplane);
}

/** The fin: the same tapered panel, standing up, its root on the fuselage top. */
export function finGeometry(dimensions: AirframeDimensions): BufferGeometry {
  const { fin } = dimensions;
  const halfThickness = fin.thickness / 2;
  const leading = fin.leadingEdgeX;
  const base = fin.baseY;
  const top = fin.baseY + fin.height;
  return hullGeometry([
    new Vector3(leading, base, halfThickness),
    new Vector3(leading - fin.rootChord, base, halfThickness),
    new Vector3(leading - fin.rootChord, base, -halfThickness),
    new Vector3(leading, base, -halfThickness),
    new Vector3(leading, top, halfThickness),
    new Vector3(leading - fin.tipChord, top, halfThickness),
    new Vector3(leading - fin.tipChord, top, -halfThickness),
    new Vector3(leading, top, -halfThickness),
  ]);
}

/** The fuselage's cross-section profile, as fractions of its width and height. */
const FUSELAGE_PROFILE: readonly { t: number; halfWidth: number; halfHeight: number }[] = [
  { t: 0.045, halfWidth: 0.55, halfHeight: 0.55 },
  { t: 0.16, halfWidth: 0.9, halfHeight: 0.9 },
  { t: 0.38, halfWidth: 1.0, halfHeight: 1.0 },
  { t: 0.62, halfWidth: 0.92, halfHeight: 0.95 },
  { t: 0.82, halfWidth: 0.62, halfHeight: 0.66 },
  { t: 1.0, halfWidth: 0.24, halfHeight: 0.3 },
];

/** How round the fuselage is: ten sides is smooth at the size it is drawn. */
const FUSELAGE_SIDES = 10;

/**
 * The fuselage: a tapered, lofted tube from the spinner to the rudder.
 *
 * The nose is a point at `noseX` (the spinner cone) and the tail is a flat cap at
 * `tailX`, so the model's own length is exactly the published `overallLength` —
 * the test measures that on the assembled group.
 */
export function fuselageGeometry(dimensions: AirframeDimensions): BufferGeometry {
  const halfWidth = dimensions.fuselageWidth / 2;
  const halfHeight = dimensions.fuselageHeight / 2;
  const rings = FUSELAGE_PROFILE.map((station) => {
    const x = dimensions.noseX - station.t * dimensions.length;
    const points: Vector3[] = [];
    for (let side = 0; side < FUSELAGE_SIDES; side += 1) {
      const angle = (2 * Math.PI * side) / FUSELAGE_SIDES;
      points.push(
        new Vector3(
          x,
          halfHeight * station.halfHeight * Math.cos(angle),
          halfWidth * station.halfWidth * Math.sin(angle),
        ),
      );
    }
    return { x, points };
  });

  const positions: number[] = [];
  for (let ring = 0; ring < rings.length - 1; ring += 1) {
    const current = rings[ring] as (typeof rings)[number];
    const next = rings[ring + 1] as (typeof rings)[number];
    const inside = new Vector3((current.x + next.x) / 2, 0, 0);
    for (let side = 0; side < FUSELAGE_SIDES; side += 1) {
      const following = (side + 1) % FUSELAGE_SIDES;
      pushQuad(
        positions,
        current.points[side] as Vector3,
        next.points[side] as Vector3,
        next.points[following] as Vector3,
        current.points[following] as Vector3,
        inside,
      );
    }
  }

  // The spinner: a fan from the point at noseX to the first ring.
  const first = rings[0] as (typeof rings)[number];
  const spinnerTip = new Vector3(dimensions.noseX, 0, 0);
  const spinnerInside = new Vector3(first.x, 0, 0);
  for (let side = 0; side < FUSELAGE_SIDES; side += 1) {
    const following = (side + 1) % FUSELAGE_SIDES;
    pushTriangle(
      positions,
      spinnerTip,
      first.points[side] as Vector3,
      first.points[following] as Vector3,
      spinnerInside,
    );
  }

  // The tail: a flat cap, so the model is closed and looks solid from behind.
  const last = rings[rings.length - 1] as (typeof rings)[number];
  const tailInside = new Vector3(last.x + 0.05, 0, 0);
  for (let side = 0; side < FUSELAGE_SIDES; side += 1) {
    const following = (side + 1) % FUSELAGE_SIDES;
    pushTriangle(
      positions,
      new Vector3(last.x, 0, 0),
      last.points[side] as Vector3,
      last.points[following] as Vector3,
      tailInside,
    );
  }

  return finish(positions);
}

/** The canopy bubble: an ellipsoid hint at the pilot's station. */
export function canopyGeometry(dimensions: AirframeDimensions): BufferGeometry {
  const { canopy } = dimensions;
  const geometry = new SphereGeometry(1, 20, 14);
  geometry.scale(canopy.length / 2, canopy.height, canopy.width / 2);
  geometry.translate(canopy.stationX, canopy.centreY, 0);
  geometry.computeBoundingBox();
  return geometry;
}

/** One tyre: a cylinder with its axis along local +z, centred on the origin. */
export function wheelGeometry(gear: GearDimensions): BufferGeometry {
  const geometry = new CylinderGeometry(
    gear.wheelRadius,
    gear.wheelRadius,
    gear.wheelWidth,
    WHEEL_SEGMENTS,
    1,
  );
  // A cylinder is built along +y; the axle is along +z (to the right).
  geometry.rotateX(Math.PI / 2);
  geometry.computeBoundingBox();
  return geometry;
}

/** A unit-radius strut from `from` to `to`. */
function strut(from: Vector3, to: Vector3, radius: number): BufferGeometry {
  const direction = new Vector3().subVectors(to, from);
  const length = direction.length();
  const geometry = new CylinderGeometry(radius, radius, length, 8, 1);
  geometry.translate(0, length / 2, 0);
  geometry.applyQuaternion(
    new Quaternion().setFromUnitVectors(
      new Vector3(0, 1, 0),
      direction.clone().normalize(),
    ),
  );
  geometry.translate(from.x, from.y, from.z);
  return geometry;
}

/** The three gear legs, from the fuselage side down and out to each axle. */
export function gearLegGeometry(dimensions: AirframeDimensions): BufferGeometry {
  const { gear, fuselageHeight, fuselageWidth } = dimensions;
  const top = new Vector3(0, -fuselageHeight * 0.25, 0);
  const legs: BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    legs.push(
      strut(
        new Vector3(gear.mainStationX, top.y, side * fuselageWidth * 0.4),
        new Vector3(gear.mainStationX, gear.axleY, side * gear.halfTrack),
        GEAR_LEG_RADIUS_M,
      ),
    );
  }
  legs.push(
    strut(
      new Vector3(gear.noseStationX, top.y, 0),
      new Vector3(gear.noseStationX, gear.axleY, 0),
      GEAR_LEG_RADIUS_M,
    ),
  );
  return mergePositions(legs);
}

/**
 * The propeller blades and hub, built around the local origin so the caller can
 * put them at `dimensions.propeller.stationX` and spin them about +x.
 *
 * The blades are twisted by `incidenceRad`, which comes from the published pitch:
 * a propeller with a coarse pitch has its blades at a bigger angle, and the
 * geometry follows the data file on that too.
 */
export function propellerGeometry(dimensions: PropellerDimensions): BufferGeometry {
  const { hubRadius, hubLength, bladeLength, bladeChord, bladeThickness, incidenceRad } =
    dimensions;
  const parts: BufferGeometry[] = [];

  const hub = new CylinderGeometry(hubRadius, hubRadius * 0.9, hubLength, 12, 1);
  hub.rotateZ(Math.PI / 2); // axis +y -> +x, the thrust axis
  parts.push(hub);

  for (let blade = 0; blade < dimensions.blades; blade += 1) {
    const geometry = hullGeometry([
      new Vector3(bladeThickness / 2, hubRadius, bladeChord / 2),
      new Vector3(bladeThickness / 2, hubRadius, -bladeChord / 2),
      new Vector3(-bladeThickness / 2, hubRadius, -bladeChord / 2),
      new Vector3(-bladeThickness / 2, hubRadius, bladeChord / 2),
      new Vector3(bladeThickness / 2, hubRadius + bladeLength, bladeChord / 2),
      new Vector3(bladeThickness / 2, hubRadius + bladeLength, -bladeChord / 2),
      new Vector3(-bladeThickness / 2, hubRadius + bladeLength, -bladeChord / 2),
      new Vector3(-bladeThickness / 2, hubRadius + bladeLength, bladeChord / 2),
    ]);
    // Incidence: rotate the blade about its own radial (+y) axis.
    geometry.rotateY(incidenceRad);
    // The next blade goes around the disc.
    geometry.rotateX((2 * Math.PI * blade) / dimensions.blades);
    parts.push(geometry);
  }

  return mergePositions(parts);
}

/** The propeller disc: a thin circle in the plane the blades sweep. */
export function propellerDiscGeometry(dimensions: PropellerDimensions): BufferGeometry {
  const geometry = new CircleGeometry(dimensions.radius, 48);
  // A circle is built facing +z; the propeller disc faces forward, +x.
  geometry.rotateY(Math.PI / 2);
  geometry.computeBoundingBox();
  return geometry;
}
