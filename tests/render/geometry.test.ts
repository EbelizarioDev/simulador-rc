/**
 * The airframe as geometry, measured against the data file.
 *
 * The rule S3 states is that every dimension comes from
 * `src/data/aircraft/ranger-v2-1220.json`, and the only way to know it does is to
 * build the mesh and measure it: the wing's span is the published wingspan, the
 * tailplane's is the published tail span, the fin's area is the published
 * vertical-tail area, the wheel is the published wheel radius, the track is twice
 * the published half-track, and the whole thing is as long as the published
 * overall length.
 *
 * The last test is the one that matters over time: it builds an aircraft with a
 * different span, a different length, a different track and a larger wheel out of
 * the same data file and demands the mesh follow. A hand-typed 1.22 anywhere in
 * `src/render/` fails there.
 */

import { readFileSync } from 'node:fs';

import { Box3, Vector3, type BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';

import { gearStations, validateAircraft, type Aircraft } from '../../src/core/aircraft';
import { AIRCRAFT } from '../../src/app/flight';
import { aircraftById } from '../../src/data/aircraft/registry';
import {
  airframeDimensions,
  aileronGeometry,
  cabinGeometry,
  canopyFrameGeometry,
  canopyGeometry,
  finGeometry,
  fuselageGeometry,
  fuselageRingPoints,
  gearLegGeometry,
  mainGearGeometry,
  panelChordAt,
  panelPlanformAt,
  propellerDiscGeometry,
  propellerGeometry,
  tailplaneGeometry,
  thirdLegGeometry,
  thirdWheelGeometry,
  thirdWheelHubGeometry,
  wheelGeometry,
  wheelHubGeometry,
  wingGeometry,
  wingTipCheckersGeometry,
  CABIN_RISE_TO_FUSELAGE_DEPTH,
  CABIN_WIDTH_TO_FUSELAGE_WIDTH,
  CANOPY_MEMBER_HALF_WIDTH_M,
  CHECKER_SPAN_TO_TIP_CHORD,
  FUSELAGE_HEIGHT_TO_WINGSPAN,
  FUSELAGE_WIDTH_TO_WINGSPAN,
  WHEEL_SEGMENTS,
  WING_CHORD_TO_SPAN,
  WING_DIHEDRAL_RAD,
  WING_THICKNESS_TO_CHORD,
} from '../../src/render/geometry';

const RAW = readFileSync(
  new URL('../../src/data/aircraft/ranger-v2-1220.json', import.meta.url),
  'utf8',
);

/** The owner's second airframe: the taildragger the tricycle's gear could not describe. */
const PA18 = aircraftById('pa18-super-cub-1700').aircraft;

/** The same data file with one or two numbers moved, to prove the mesh follows. */
function variant(patch: {
  geometry?: Record<string, number>;
  gear?: Record<string, number>;
}): Aircraft {
  const raw = JSON.parse(RAW) as {
    geometry: Record<string, number>;
    gear: Record<string, number>;
  };
  return validateAircraft({
    ...raw,
    geometry: { ...raw.geometry, ...patch.geometry },
    gear: { ...raw.gear, ...patch.gear },
  });
}

function bounds(geometry: BufferGeometry): Box3 {
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  if (box === null) {
    throw new Error('geometry has no bounding box');
  }
  return box;
}

/** Extent along one axis of the bounding box. */
function extent(geometry: BufferGeometry, axis: 'x' | 'y' | 'z'): number {
  const box = bounds(geometry);
  return box.max[axis] - box.min[axis];
}

/** Every vertex of a geometry, as points a test can measure. */
function pointsOf(geometry: BufferGeometry): Vector3[] {
  const attribute = geometry.getAttribute('position');
  const points: Vector3[] = [];
  for (let index = 0; index < attribute.count; index += 1) {
    points.push(new Vector3(attribute.getX(index), attribute.getY(index), attribute.getZ(index)));
  }
  return points;
}

/** Is a point of a section's own plane inside the ring that outlines it? */
function insideRing(ring: readonly { y: number; z: number }[], y: number, z: number): boolean {
  let inside = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index, index += 1) {
    const a = ring[index] as { y: number; z: number };
    const b = ring[previous] as { y: number; z: number };
    if (a.y > y !== b.y > y && z < ((b.z - a.z) * (y - a.y)) / (b.y - a.y) + a.z) {
      inside = !inside;
    }
  }
  return inside;
}

/** How far a point of a section's own plane is from the ring's outline. */
function distanceToRing(ring: readonly { y: number; z: number }[], y: number, z: number): number {
  let nearest = Number.POSITIVE_INFINITY;
  for (let index = 0; index < ring.length; index += 1) {
    const a = ring[index] as { y: number; z: number };
    const b = ring[(index + 1) % ring.length] as { y: number; z: number };
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    const lengthSquared = dy * dy + dz * dz;
    const blend =
      lengthSquared > 0
        ? Math.min(Math.max(((y - a.y) * dy + (z - a.z) * dz) / lengthSquared, 0), 1)
        : 0;
    nearest = Math.min(nearest, Math.hypot(y - (a.y + dy * blend), z - (a.z + dz * blend)));
  }
  return nearest;
}

describe('the airframe dimensions come from the data file', () => {
  const dimensions = airframeDimensions(AIRCRAFT);

  it('takes the length, the spans and the areas the file publishes', () => {
    expect(dimensions.length).toBe(AIRCRAFT.geometry.overallLength);
    expect(dimensions.wing.span).toBe(AIRCRAFT.geometry.wingspan);
    // ⚠ The **visible** panel's area is the published span times the plan's chord (0.228 m²), not
    // the published `wingArea` (0.254 m²), which the lift model keeps. The owner ruled for the
    // plan's chord, and the divergence is flagged in `src/render/geometry.ts` (`WING_CHORD_TO_SPAN`)
    // and in `odd/tasks/airframe-fidelity.md` L25. Nothing is loosened here: the published area is
    // asserted to be exactly what it was, and the visible one to be exactly span × that chord.
    expect(AIRCRAFT.geometry.wingArea).toBe(0.254);
    expect(dimensions.wing.area).toBeCloseTo(
      AIRCRAFT.geometry.wingspan * AIRCRAFT.geometry.wingspan * WING_CHORD_TO_SPAN,
      12,
    );
    expect(dimensions.wing.area).toBeLessThan(AIRCRAFT.geometry.wingArea);
    expect(dimensions.tailplane.span).toBe(AIRCRAFT.geometry.horizontalTailSpan);
    expect(dimensions.tailplane.area).toBeCloseTo(
      AIRCRAFT.geometry.horizontalTailArea,
      12,
    );
    expect(dimensions.fin.area).toBeCloseTo(AIRCRAFT.geometry.verticalTailArea, 12);
  });

  it('takes the stations, the track and both wheel radii from the data file', () => {
    expect(dimensions.gear.thirdStationId).toBe('nose');
    expect(dimensions.gear.thirdStationX).toBe(AIRCRAFT.gear.noseWheelArmAheadOfCg);
    expect(dimensions.gear.mainStationX).toBe(-AIRCRAFT.gear.mainWheelArmBehindCg);
    expect(dimensions.gear.halfTrack).toBe(AIRCRAFT.gear.halfTrack);
    expect(dimensions.gear.track).toBe(2 * AIRCRAFT.gear.halfTrack);
    expect(dimensions.gear.wheelRadius).toBe(AIRCRAFT.gear.wheelRadius);
    expect(dimensions.gear.thirdWheelRadius).toBe(AIRCRAFT.gear.wheelRadius);
    expect(dimensions.gear.axleY).toBe(-AIRCRAFT.gear.axleHeightBelowCg);
    expect(dimensions.gear.thirdAxleY).toBe(-AIRCRAFT.gear.axleHeightBelowCg);
  });

  it('takes the propeller diameter and pitch, and derives the blade incidence', () => {
    expect(dimensions.propeller.diameter).toBe(AIRCRAFT.prop.diameter);
    expect(dimensions.propeller.pitch).toBe(AIRCRAFT.prop.pitch);
    expect(dimensions.propeller.blades).toBe(AIRCRAFT.prop.blades);
    expect(dimensions.propeller.radius).toBe(AIRCRAFT.prop.diameter / 2);
    // A blade element at 3/4 radius sees atan(pitch / circumference).
    const atThreeQuarters = 2 * Math.PI * 0.75 * (AIRCRAFT.prop.diameter / 2);
    expect(dimensions.propeller.incidenceRad).toBeCloseTo(
      Math.atan2(AIRCRAFT.prop.pitch, atThreeQuarters),
      12,
    );
  });

  it('puts the nose and the tail where the length says they are', () => {
    expect(dimensions.noseX - dimensions.tailX).toBeCloseTo(dimensions.length, 12);
    expect(dimensions.noseX).toBeGreaterThan(0);
    expect(dimensions.tailX).toBeLessThan(0);
    expect(dimensions.tailX).toBeLessThan(dimensions.wing.leadingEdgeX - dimensions.wing.rootChord);
  });
});

/**
 * The gear stations are the layout's, signed in body axes, and never the tricycle's.
 *
 * S3 of `odd/tasks/pa18-super-cub.md` is the defect these close: the gear dimensions used to read
 * `gear.mainWheelArmBehindCg` and `gear.noseWheelArmAheadOfCg`, which `validateAircraft` writes as
 * `NaN` on a taildragger (L3), so selecting the PA-18 built its legs and wheels at `NaN` — three
 * geometries with a non-finite bounding box and a model drawn without gear. The fix is the one rule
 * L3 stated for the ground model: the stations come from `gearStations(aircraft)`, the single place
 * a layout's named arms become signed offsets, so the renderer no longer re-derives a layout rule
 * of its own and cannot read a tricycle-only field at all.
 */
describe('the gear stations come from the layout, signed in body axes', () => {
  const cub = airframeDimensions(PA18);
  const cubStations = gearStations(PA18);
  const ranger = airframeDimensions(AIRCRAFT);

  it('places the PA-18 on its own three stations, all finite', () => {
    for (const value of [
      cub.gear.mainStationX,
      cub.gear.thirdStationX,
      cub.gear.halfTrack,
      cub.gear.track,
      cub.gear.wheelRadius,
      cub.gear.wheelWidth,
      cub.gear.thirdWheelRadius,
      cub.gear.thirdWheelWidth,
      cub.gear.axleY,
      cub.gear.thirdAxleY,
    ]) {
      expect(Number.isFinite(value)).toBe(true);
    }
    // One source: the stations `gearStations` reports, and not the data file's arm names.
    expect(cub.gear.mainStationX).toBe(cubStations[0].armX);
    expect(cub.gear.thirdStationX).toBe(cubStations[2].armX);
    expect(cub.gear.thirdStationId).toBe('tail');
    expect(cub.gear.halfTrack).toBe(Math.abs(cubStations[0].armY));
    expect(cub.gear.wheelRadius).toBe(cubStations[0].tyreRadius);
    expect(cub.gear.thirdWheelRadius).toBe(cubStations[2].tyreRadius);
    expect(cub.gear.axleY).toBe(-cubStations[0].axleDrop);
    expect(cub.gear.thirdAxleY).toBe(-cubStations[2].axleDrop);
    // A taildragger's topology, signed: positive x is forward, so the mains are ahead of the CG,
    // the tail wheel is behind it, and the mains are the forward contact pair.
    expect(cub.gear.mainStationX).toBeGreaterThan(0);
    expect(cub.gear.thirdStationX).toBeLessThan(0);
    expect(cub.gear.mainStationX).toBeGreaterThan(cub.gear.thirdStationX);
  });

  it('draws the tail wheel at the airframe\'s own radius, not the mains\'', () => {
    expect(cub.gear.thirdWheelRadius).toBe(PA18.gear.tailWheelRadius);
    expect(cub.gear.thirdWheelRadius).toBeLessThan(cub.gear.wheelRadius);
    const tail = thirdWheelGeometry(cub.gear);
    const radius = cub.gear.thirdWheelRadius;
    const inscribed = 2 * radius * Math.cos(Math.PI / WHEEL_SEGMENTS);
    for (const axis of ['x', 'y'] as const) {
      expect(extent(tail, axis)).toBeGreaterThanOrEqual(inscribed - 1e-6);
      expect(extent(tail, axis)).toBeLessThanOrEqual(2 * radius + 1e-6);
    }
  });

  it('keeps the tricycle\'s nose wheel ahead of its mains', () => {
    expect(ranger.gear.thirdStationId).toBe('nose');
    expect(ranger.gear.thirdStationX).toBeGreaterThan(0);
    expect(ranger.gear.mainStationX).toBeLessThan(0);
    expect(ranger.gear.thirdStationX).toBe(AIRCRAFT.gear.noseWheelArmAheadOfCg);
    expect(ranger.gear.thirdWheelRadius).toBe(ranger.gear.wheelRadius);
  });

  it('refuses a station it cannot place, naming the field and the aircraft', () => {
    const noMain: Aircraft = {
      ...AIRCRAFT,
      gear: { ...AIRCRAFT.gear, mainWheelArmBehindCg: Number.NaN },
    };
    expect(() => airframeDimensions(noMain)).toThrow(/gear\.mainStationX/);
    expect(() => airframeDimensions(noMain)).toThrow(AIRCRAFT.name);

    const noThird: Aircraft = {
      ...PA18,
      gear: { ...PA18.gear, tailWheelArmBehindCg: Number.NaN },
    };
    expect(() => airframeDimensions(noThird)).toThrow(/gear\.thirdStationX/);
    expect(() => airframeDimensions(noThird)).toThrow(PA18.name);
  });

  it('emits no non-finite vertex in any gear geometry, for either aircraft', () => {
    for (const aircraft of [AIRCRAFT, PA18]) {
      const dimensionsForAircraft = airframeDimensions(aircraft);
      const geometries = [
        mainGearGeometry(dimensionsForAircraft),
        thirdLegGeometry(dimensionsForAircraft),
        gearLegGeometry(dimensionsForAircraft),
        wheelGeometry(dimensionsForAircraft.gear),
        thirdWheelGeometry(dimensionsForAircraft.gear),
        wheelHubGeometry(dimensionsForAircraft.gear),
        thirdWheelHubGeometry(dimensionsForAircraft.gear),
      ];
      for (const geometry of geometries) {
        const attribute = geometry.getAttribute('position');
        expect(attribute.count).toBeGreaterThan(0);
        for (let index = 0; index < attribute.count; index += 1) {
          expect(Number.isFinite(attribute.getX(index))).toBe(true);
          expect(Number.isFinite(attribute.getY(index))).toBe(true);
          expect(Number.isFinite(attribute.getZ(index))).toBe(true);
        }
      }
    }
  });
});

describe('the meshes measure what the dimensions say', () => {
  const dimensions = airframeDimensions(AIRCRAFT);

  it('spans the published wingspan with the wing', () => {
    expect(extent(wingGeometry(dimensions), 'z')).toBeCloseTo(
      AIRCRAFT.geometry.wingspan,
      5,
    );
  });

  it('spans the published tail span with the tailplane', () => {
    expect(extent(tailplaneGeometry(dimensions), 'z')).toBeCloseTo(
      AIRCRAFT.geometry.horizontalTailSpan,
      5,
    );
  });

  it('is as tall as the fin height the vertical area needs', () => {
    expect(extent(finGeometry(dimensions), 'y')).toBeCloseTo(
      dimensions.fin.height,
      5,
    );
  });

  it('is a wheel of the published radius', () => {
    const wheel = wheelGeometry(dimensions.gear);
    const radius = AIRCRAFT.gear.wheelRadius;
    // A tyre is a polygon: its span is between the inscribed and the circumscribed
    // circle, and it is a wheel of the published radius and of nothing else.
    const inscribed = 2 * radius * Math.cos(Math.PI / WHEEL_SEGMENTS);
    for (const axis of ['x', 'y'] as const) {
      expect(extent(wheel, axis)).toBeGreaterThanOrEqual(inscribed - 1e-6);
      expect(extent(wheel, axis)).toBeLessThanOrEqual(2 * radius + 1e-6);
    }
    expect(dimensions.gear.wheelRadius).toBe(radius);
  });

  it('lies the fuselage from the spinner to the rudder', () => {
    const fuselage = fuselageGeometry(dimensions);
    expect(extent(fuselage, 'x')).toBeCloseTo(AIRCRAFT.geometry.overallLength, 5);
    expect(bounds(fuselage).max.x).toBeCloseTo(dimensions.noseX, 5);
    expect(bounds(fuselage).min.x).toBeCloseTo(dimensions.tailX, 5);
  });

  it('sweeps a propeller disc of the published diameter', () => {
    const disc = propellerDiscGeometry(dimensions.propeller);
    expect(extent(disc, 'y')).toBeCloseTo(AIRCRAFT.prop.diameter, 5);
    expect(extent(disc, 'z')).toBeCloseTo(AIRCRAFT.prop.diameter, 5);
    // The disc faces forward: it is thin along the thrust axis and centred on it.
    expect(extent(disc, 'x')).toBeCloseTo(0, 6);
  });

  it('twists the blades by the pitch, so they are thicker than their own plate', () => {
    const blades = propellerGeometry(dimensions.propeller);
    expect(extent(blades, 'y')).toBeCloseTo(AIRCRAFT.prop.diameter, 5);
    expect(extent(blades, 'x')).toBeGreaterThan(dimensions.propeller.bladeThickness);
    expect(bounds(blades).min.z).toBeLessThan(-dimensions.propeller.bladeChord / 2);
  });

  it('hangs all three wheels off the fuselage at the published stations', () => {
    const legs = gearLegGeometry(dimensions);
    const box = bounds(legs);
    // Two main legs at the track, one nose leg ahead of them. The strut has a
    // radius of its own, so the track is matched to the centimetre.
    expect(box.max.z).toBeCloseTo(AIRCRAFT.gear.halfTrack, 2);
    expect(box.min.z).toBeCloseTo(-AIRCRAFT.gear.halfTrack, 2);
    expect(box.max.x).toBeGreaterThanOrEqual(AIRCRAFT.gear.noseWheelArmAheadOfCg - 0.02);
    expect(box.min.x).toBeLessThanOrEqual(-AIRCRAFT.gear.mainWheelArmBehindCg + 0.02);
  });

  it('seats the canopy on the fuselage, ahead of the wing', () => {
    const canopy = canopyGeometry(dimensions);
    const box = bounds(canopy);
    expect(box.max.y).toBeGreaterThan(dimensions.fuselageHeight / 2);
    expect(box.min.y).toBeLessThan(dimensions.fuselageHeight / 2);
    expect(box.min.x).toBeGreaterThan(dimensions.wing.leadingEdgeX);
  });
});

/**
 * The windshield is the greenhouse's whole front face.
 *
 * The owner, flying the free camera round the model: the windshield read as "a small
 * rectangle" because it was one flat quad in the middle of the front ramp — from the
 * ramp's base up to the roof, inside ±zInset — so the ramp's chamfered corners and the
 * tops of its flanks stayed body red. The fix is a pane lofted over the greenhouse's own
 * sections, so the glass is the whole sloped face, and these measure that reading as
 * numbers: the pane runs the ramp's whole run, reaches the ramp's base's own crown and
 * the glazing's sill, spans the section's full width at every station, and stands a
 * paint's proudness outside the skin without climbing out of the crown.
 */
describe('the windshield is the greenhouse\'s whole front face', () => {
  const dimensions = airframeDimensions(AIRCRAFT);
  const { cabin } = dimensions;
  const points = pointsOf(canopyGeometry(dimensions));

  /** The crown of the cabin's own front ring, measured off the greenhouse's mesh. */
  const frontRingTop = ((): number => {
    const attribute = cabinGeometry(dimensions).getAttribute('position');
    let top = Number.NEGATIVE_INFINITY;
    for (let index = 0; index < attribute.count; index += 1) {
      if (Math.abs(attribute.getX(index) - cabin.frontX) < 1e-6) {
        top = Math.max(top, attribute.getY(index));
      }
    }
    return top;
  })();

  /** The greenhouse's top line on the ramp: the cabin's front ring's crown up to the roof. */
  const rampTopAt = (x: number): number => {
    const run = cabin.frontX - cabin.roofFrontX;
    const along = Math.min(Math.max((cabin.frontX - x) / run, 0), 1);
    return frontRingTop + (cabin.roofY - frontRingTop) * along;
  };

  it('runs the ramp from the hood\'s edge to the roof\'s front, at the section\'s full height', () => {
    const xs = points.map((point) => point.x);
    const forward = Math.max(...xs);
    const aft = Math.min(...xs);
    // The pane covers the ramp's whole run and stays on it: it starts at the hood's top
    // edge and ends at the roof's front, a frame member's width inside each.
    expect(forward).toBeLessThan(cabin.frontX);
    expect(forward).toBeGreaterThan(cabin.frontX - 0.01);
    expect(aft).toBeGreaterThan(cabin.roofFrontX);
    expect(aft).toBeLessThan(cabin.roofFrontX + 0.01);
    expect(forward - aft).toBeCloseTo(cabin.frontRun - 2 * CANOPY_MEMBER_HALF_WIDTH_M, 6);
    // Its lower edge is the glazing's own sill — the band runs down the flanks — and its
    // crown at the forward station is the ramp's base ring's crown, not a band mid-ramp.
    const lowest = Math.min(...points.map((point) => point.y));
    expect(lowest).toBeLessThanOrEqual(cabin.sillY + 1e-6);
    expect(lowest).toBeGreaterThan(cabin.deckY);
    const atBase = points.filter((point) => point.x > forward - 1e-6);
    // The pane's own forward station is the frame's half-width inside the hood's edge, so its
    // crown is that station's own top line — the base ring's, 4 mm up the ramp.
    expect(Math.max(...atBase.map((point) => point.y))).toBeCloseTo(rampTopAt(forward), 3);
  });

  it('spans the section\'s full width at every station, chamfers and flanks included', () => {
    // The old pane stopped at ±zInset, i.e. a corner and a half inboard of the widest
    // point: every station of the new pane reaches the section's slab.
    const stations = new Map<string, number>();
    for (const point of points) {
      const key = point.x.toFixed(9);
      stations.set(key, Math.max(stations.get(key) ?? 0, Math.abs(point.z)));
    }
    expect(stations.size).toBeGreaterThanOrEqual(3);
    const narrowest = Math.min(...stations.values());
    expect(narrowest).toBeGreaterThan(cabin.halfWidth - 0.002);
    // And the widest vertex of the whole pane is on the section's skin, proud of it.
    expect(Math.max(...points.map((point) => Math.abs(point.z)))).toBeGreaterThan(
      cabin.halfWidth,
    );
    expect(Math.max(...points.map((point) => Math.abs(point.z)))).toBeLessThan(
      cabin.halfWidth + 0.002,
    );
  });

  it('stands proud of the section it follows and never leaves the greenhouse', () => {
    let buried = 0;
    let adrift = 0;
    let outOfCrown = 0;
    for (const point of points) {
      const section = {
        halfWidth: cabin.halfWidth,
        top: rampTopAt(point.x),
        bottom: cabin.deckY,
        shoulder: cabin.corner,
        corner: cabin.corner,
      };
      const ring = fuselageRingPoints(section);
      if (insideRing(ring, point.y, point.z)) {
        buried += 1;
      }
      if (distanceToRing(ring, point.y, point.z) > 0.002) {
        adrift += 1;
      }
      if (point.y <= cabin.deckY || point.y >= cabin.roofY) {
        outOfCrown += 1;
      }
    }
    // Outside the cabin's skin, hugging it, and between the deck and the crown.
    expect(buried).toBe(0);
    expect(adrift).toBe(0);
    expect(outOfCrown).toBe(0);
  });

  it('frames the pane with members that follow it instead of standing off it', () => {
    const frame = pointsOf(canopyFrameGeometry(dimensions));
    // No member is buried inside the glass or left hanging outboard of it: every frame vertex
    // is on the pane's own section, a paint's prouder still. Three millimetres covers the two
    // millimetres the sill trim deliberately drops below the sill plus the section's own
    // proudness — a flat strip in the old code stood off the shoulder by 25 mm.
    let adrift = 0;
    for (const point of frame) {
      if (point.x > cabin.frontX || point.x < cabin.roofFrontX - 0.005) {
        continue;
      }
      const section = {
        halfWidth: cabin.halfWidth,
        top: rampTopAt(point.x),
        bottom: cabin.deckY,
        shoulder: cabin.corner,
        corner: cabin.corner,
      };
      const ring = fuselageRingPoints(section);
      if (distanceToRing(ring, point.y, point.z) > 0.003) {
        adrift += 1;
      }
    }
    expect(adrift).toBe(0);
  });
});

/**
 * The wingtip checkers run to the leading edge and stop at the ailerons.
 *
 * The owner: the stickers "run to the front of the wing … and not over the ailerons".
 * The block used to be the aft 60 % of the chord — exactly the aileron's bay — so these
 * measure the new block off the aircraft's own data: its forward row is the leading edge
 * itself, its aft row is the hinge line the aileron swings from (`fixedChord` over the
 * local chord), both tips and both surfaces, and the cells stay square over the longer
 * block instead of turning into slivers.
 */
describe('the wingtip checkers run to the leading edge and stop at the ailerons', () => {
  const dimensions = airframeDimensions(AIRCRAFT);
  const { wing, aileron } = dimensions;
  const checkers = wingTipCheckersGeometry(dimensions);
  const points = pointsOf(checkers);
  const semi = wing.span / 2;

  /** Where the wing's mid-plane is at a station: the checker block straddles it. */
  const midPlane = (absZ: number): number =>
    wing.midPlaneY + Math.tan(WING_DIHEDRAL_RAD) * absZ;

  /** The chordwise fraction a vertex sits at, from the leading edge. */
  const fractionOf = (point: Vector3): number => {
    const planform = panelPlanformAt(wing, Math.abs(point.z));
    return (planform.leadingX - point.x) / planform.chord;
  };

  /** The aileron's hinge, as a fraction of the chord at a station: the block's own limit. */
  const hingeFractionAt = (absZ: number): number => aileron.fixedChord / panelChordAt(wing, absZ);

  /** One tip's surface: the upper or the lower skin of one wing. */
  const face = (side: 1 | -1, surface: 1 | -1): Vector3[] =>
    points.filter(
      (point) =>
        Math.sign(point.z) === side &&
        (point.y - midPlane(Math.abs(point.z))) * surface > 0,
    );

  it('keeps the tip spanwise block on both surfaces of both tips', () => {
    const blockSpan = wing.tipChord * CHECKER_SPAN_TO_TIP_CHORD;
    expect(bounds(checkers).max.z).toBeCloseTo(semi, 5);
    expect(bounds(checkers).min.z).toBeCloseTo(-semi, 5);
    expect(bounds(checkers).max.z - (semi - blockSpan)).toBeCloseTo(blockSpan, 5);
    for (const side of [1, -1] as const) {
      const tip = points.filter((point) => Math.sign(point.z) === side);
      expect(Math.min(...tip.map((point) => Math.abs(point.z)))).toBeCloseTo(
        semi - blockSpan,
        5,
      );
      for (const surface of [1, -1] as const) {
        const painted = face(side, surface);
        expect(painted.length).toBeGreaterThan(0);
        // Both surfaces say the same thing about the chord: the block is one sticker on
        // each skin, not one surface with a mirror-image defect. The forward-most row is the
        // leading edge to within a millionth of the chord, the plate's own float precision.
        expect(Math.abs(Math.min(...painted.map(fractionOf)))).toBeLessThan(1e-6);
      }
    }
  });

  it('starts on the leading edge and ends on the aileron hinge, never past it', () => {
    for (const side of [1, -1] as const) {
      for (const surface of [1, -1] as const) {
        const painted = face(side, surface);
        // The forward-most row is the leading edge itself.
        expect(Math.abs(Math.min(...painted.map(fractionOf)))).toBeLessThan(1e-6);
        // The aft-most row is the hinge line, derived from the data's own aileron chord.
        let beyond = 0;
        for (const point of painted) {
          if (fractionOf(point) > hingeFractionAt(Math.abs(point.z)) + 1e-9) {
            beyond += 1;
          }
        }
        expect(beyond).toBe(0);
        expect(
          Math.max(
            ...painted.map(
              (point) => fractionOf(point) - hingeFractionAt(Math.abs(point.z)),
            ),
          ),
        ).toBeCloseTo(0, 6);
      }
    }
  });

  it('never crosses onto the moving surface\'s own footprint', () => {
    for (const side of [1, -1] as const) {
      const part = aileronGeometry(dimensions, side);
      const attribute = part.geometry.getAttribute('position');
      let forward = Number.NEGATIVE_INFINITY;
      for (let index = 0; index < attribute.count; index += 1) {
        const point = new Vector3(
          attribute.getX(index),
          attribute.getY(index),
          attribute.getZ(index),
        )
          .applyQuaternion(part.orientation)
          .add(part.origin);
        forward = Math.max(forward, point.x);
      }
      // The aileron's own bay: outboard of it the tip's corner rounds the leading edge aft
      // and there is no moving surface left to cross.
      const aft = Math.min(
        ...points
          .filter(
            (point) =>
              Math.sign(point.z) === side && Math.abs(point.z) <= aileron.outerZ + 1e-9,
          )
          .map((point) => point.x),
      );
      // The aileron's leading edge *is* the hinge line, and the checkers stop on it.
      expect(aft).toBeGreaterThanOrEqual(forward - 1e-6);
      expect(aft - forward).toBeCloseTo(0, 6);
    }
  });

  it('keeps the cells squarish over the longer block', () => {
    // The grid, measured on the mesh: the spanwise boundaries are the distinct |z|
    // values, and a chordwise boundary where the colour changes is a row boundary (a
    // cell's own chordwise strips share its colour, so they do not read as rows).
    const painted = face(1, 1);
    const inner = Math.min(...painted.map((point) => Math.abs(point.z)));
    const attribute = checkers.getAttribute('color');
    const boundaries = new Map<string, Set<string>>();
    const positions = checkers.getAttribute('position');
    for (let index = 0; index < positions.count; index += 1) {
      const point = new Vector3(
        positions.getX(index),
        positions.getY(index),
        positions.getZ(index),
      );
      if (
        Math.sign(point.z) !== 1 ||
        point.y - midPlane(Math.abs(point.z)) <= 0 ||
        Math.abs(Math.abs(point.z) - inner) > 1e-6
      ) {
        continue;
      }
      const colour = `${attribute.getX(index).toFixed(3)},${attribute.getY(index).toFixed(3)},${attribute.getZ(index).toFixed(3)}`;
      const key = fractionOf(point).toFixed(9);
      const seen = boundaries.get(key) ?? new Set<string>();
      seen.add(colour);
      boundaries.set(key, seen);
    }
    const fractions = [...boundaries.keys()].map(Number).sort((a, b) => a - b);
    // The forward-most and the aft-most boundaries are the block's own edges, not rows.
    const rows =
      fractions.filter((u) => (boundaries.get(u.toFixed(9)) as Set<string>).size > 1).length + 1;
    const columns = new Set(painted.map((point) => Math.abs(point.z).toFixed(6))).size - 1;
    expect(rows).toBeGreaterThanOrEqual(3);
    expect(columns).toBeGreaterThanOrEqual(3);
    // Roughly square cells: the block's real depth over its rows against its span over
    // its columns, rather than long slivers in either direction.
    const cellChord = aileron.fixedChord / rows;
    const cellSpan = (wing.tipChord * CHECKER_SPAN_TO_TIP_CHORD) / columns;
    expect(cellChord / cellSpan).toBeGreaterThan(0.75);
    expect(cellChord / cellSpan).toBeLessThan(1.33);
  });
});

describe('the declared shape ratios are shares of published dimensions', () => {
  const dimensions = airframeDimensions(AIRCRAFT);
  const span = AIRCRAFT.geometry.wingspan;

  it('derives the hull\'s width and depth, and the wing\'s chord, from the wingspan', () => {
    // Each of the three is the builder's plan's (`Reference/Hostettler_Cessna_150_merged.pdf`):
    // width 0.111, depth 0.101 and chord 0.153 of the span — 0.135 m, 0.123 m and 0.187 m on the
    // published 1.22 m span, against the 0.1067 m, 0.1145 m and 0.2082 m they replaced.
    expect(FUSELAGE_WIDTH_TO_WINGSPAN).toBeCloseTo(0.111, 12);
    expect(FUSELAGE_HEIGHT_TO_WINGSPAN).toBeCloseTo(0.101, 12);
    expect(WING_CHORD_TO_SPAN).toBeCloseTo(0.153, 12);
    expect(dimensions.fuselageWidth).toBeCloseTo(span * FUSELAGE_WIDTH_TO_WINGSPAN, 12);
    expect(dimensions.fuselageHeight).toBeCloseTo(span * FUSELAGE_HEIGHT_TO_WINGSPAN, 12);
    expect(dimensions.wing.rootChord).toBeCloseTo(span * WING_CHORD_TO_SPAN, 12);
    expect(dimensions.fuselageWidth).toBeCloseTo(0.135, 3);
    expect(dimensions.fuselageHeight).toBeCloseTo(0.123, 3);
    expect(dimensions.wing.rootChord).toBeCloseTo(0.187, 3);
    // The cabin's greenhouse reads the same two hull dimensions, so it is wider and deeper too.
    expect(dimensions.cabin.halfWidth).toBeCloseTo(
      (dimensions.fuselageWidth / 2) * CABIN_WIDTH_TO_FUSELAGE_WIDTH,
      9,
    );
    expect(dimensions.cabin.height).toBeCloseTo(
      dimensions.fuselageHeight * CABIN_RISE_TO_FUSELAGE_DEPTH,
      12,
    );
  });

  it('follows a wider span with the hull and with the chord', () => {
    // Never a typed metre: the same three ratios on a 1.5 m span move all three, and the mesh's own
    // width follows the hull's.
    const wider = airframeDimensions(variant({ geometry: { wingspan: 1.5 } }));
    expect(wider.fuselageWidth).toBeCloseTo(1.5 * FUSELAGE_WIDTH_TO_WINGSPAN, 12);
    expect(wider.fuselageHeight).toBeCloseTo(1.5 * FUSELAGE_HEIGHT_TO_WINGSPAN, 12);
    expect(wider.wing.rootChord).toBeCloseTo(1.5 * WING_CHORD_TO_SPAN, 12);
    expect(extent(fuselageGeometry(wider), 'z')).toBeCloseTo(wider.fuselageWidth, 5);
    expect(extent(wingGeometry(wider), 'z')).toBeCloseTo(1.5, 5);
  });

  it('keeps the published wing area for the physics, and says the visible one is smaller', () => {
    // The one divergence the plan's chord accepts: `wingArea` is a published fact the lift model
    // reads, so the data file is untouched and only the drawn panel shrank (L25).
    expect(AIRCRAFT.geometry.wingArea).toBe(0.254);
    expect(AIRCRAFT.geometry.wingspan).toBe(1.22);
    expect(dimensions.wing.area / AIRCRAFT.geometry.wingArea).toBeCloseTo(0.897, 3);
    // The section's thickness still reads the published mean chord: a tenth of 0.2082 m over the
    // visible 0.1867 m chord, which is 11 % of the chord of the panel it is drawn on.
    expect(dimensions.wing.thickness).toBeCloseTo(
      (AIRCRAFT.geometry.wingArea / AIRCRAFT.geometry.wingspan) * WING_THICKNESS_TO_CHORD,
      12,
    );
    expect(dimensions.wing.thickness / dimensions.wing.rootChord).toBeGreaterThan(0.11);
  });
});

describe('a published dimension moved in the data file moves the mesh', () => {
  it('follows a wider span', () => {
    const wider = variant({ geometry: { wingspan: 1.5 } });
    const dimensions = airframeDimensions(wider);
    expect(dimensions.wing.span).toBe(1.5);
    expect(extent(wingGeometry(dimensions), 'z')).toBeCloseTo(1.5, 5);
  });

  it('follows a longer fuselage', () => {
    const longer = variant({ geometry: { overallLength: 1.1 } });
    const dimensions = airframeDimensions(longer);
    expect(extent(fuselageGeometry(dimensions), 'x')).toBeCloseTo(1.1, 5);
  });

  it('follows a wider track', () => {
    const wide = variant({ gear: { halfTrack: 0.2 } });
    const dimensions = airframeDimensions(wide);
    expect(dimensions.gear.track).toBeCloseTo(0.4, 12);
    expect(bounds(gearLegGeometry(dimensions)).max.z).toBeCloseTo(0.2, 2);
  });

  it('follows a bigger wheel', () => {
    const big = variant({ gear: { wheelRadius: 0.04 } });
    const dimensions = airframeDimensions(big);
    expect(dimensions.gear.wheelRadius).toBe(0.04);
    const span = extent(wheelGeometry(dimensions.gear), 'x');
    expect(span).toBeGreaterThanOrEqual(0.08 * Math.cos(Math.PI / WHEEL_SEGMENTS) - 1e-6);
    expect(span).toBeLessThanOrEqual(0.08 + 1e-6);
  });

  it('follows a bigger horizontal tail', () => {
    const bigger = variant({
      geometry: { horizontalTailSpan: 0.5, horizontalTailArea: 0.05, verticalTailArea: 0.03 },
    });
    const dimensions = airframeDimensions(bigger);
    expect(extent(tailplaneGeometry(dimensions), 'z')).toBeCloseTo(0.5, 5);
    expect(dimensions.fin.area).toBeCloseTo(0.03, 12);
  });
});
