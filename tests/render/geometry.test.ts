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

import { Box3, Quaternion, Vector3, type BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';

import {
  flapDeflectionRad,
  gearStations,
  validateAircraft,
  type Aircraft,
} from '../../src/core/aircraft';
import { AIRCRAFT } from '../../src/app/flight';
import { aircraftById } from '../../src/data/aircraft/registry';
import {
  airframeDimensions,
  aileronGeometry,
  cabinDeckAt,
  cabinGeometry,
  cabinSillAt,
  canopyFrameGeometry,
  canopyGeometry,
  elevatorGeometry,
  finGeometry,
  finHingeAt,
  finLeadingEdgeAt,
  finOutline,
  finTrailingEdgeAt,
  flapGeometry,
  fuselageBottomAt,
  fuselageGeometry,
  fuselageRingPoints,
  fuselageSectionRadii,
  fuselageShapeAt,
  fuselageTopAt,
  gearLegGeometry,
  mainGearGeometry,
  panelChordAt,
  panelPlanformAt,
  propellerDiscGeometry,
  propellerGeometry,
  propellerTipsGeometry,
  rudderGeometry,
  rudderOutline,
  shapeProfileFor,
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
  AIRFRAME_CREASE_ANGLE_DEG,
  CHAMFER_WIDTH_M,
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
    // The tail wheel's axle line is its own vertical station, not the mains': -0.037 m against
    // -0.120 m. It used to be the mains' drop under a smaller tyre, which drew the Cub's tail leg
    // as if it were on the tall gear (finding F5).
    expect(cub.gear.thirdAxleY).toBeCloseTo(-PA18.gear.tailWheelAxleHeightBelowCg, 12);
    expect(cub.gear.axleY).toBeCloseTo(-PA18.gear.axleHeightBelowCg, 12);
    expect(cub.gear.thirdAxleY).toBeGreaterThan(cub.gear.axleY);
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
    // One axle line for a tricycle: its nose wheel stands on the same drop as its mains, and the
    // taildragger's extra vertical station is absent from its data (NaN), not defaulted to a number
    // somebody typed.
    expect(ranger.gear.thirdAxleY).toBe(ranger.gear.axleY);
    expect(Number.isNaN(AIRCRAFT.gear.tailWheelAxleHeightBelowCg)).toBe(true);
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

/**
 * Two airframes, one set of builders, one seam: the shape profile.
 *
 * The owner's second model is not a Ranger (S5 of `odd/tasks/pa18-super-cub.md`): a Super
 * Cub is a tube-and-fabric taildragger with a boxy cabin under a 39.5° windshield, a round
 * cowling, a high wing seated on the cabin's roof, its own drawn tail and a single-colour
 * livery. These tests pin that seam where it can be measured: each airframe reads its own
 * profile, the profiles really differ, and the two shapes that must not be copied across —
 * the Ranger's flush-crown wing and its checker block — stay where they belong.
 */
describe('each airframe is drawn from its own shape profile', () => {
  const ranger = shapeProfileFor(AIRCRAFT);
  const cub = shapeProfileFor(PA18);
  const cubDimensions = airframeDimensions(PA18);

  it('gives each aircraft a profile of its own, and refuses one it does not know', () => {
    expect(ranger).not.toBe(cub);
    expect(ranger.label).toBe('Ranger V2 1220');
    expect(cub.label).toBe('PA-18 Super Cub 1700');
    // The schema has no field for shapes, so the airframe's own name is what selects one.
    // An airframe no profile claims is an error naming the aircraft and not a quiet fallback
    // to the Ranger's shapes.
    const stranger = { ...AIRCRAFT, name: 'hand-built test airframe' };
    expect(() => shapeProfileFor(stranger)).toThrow(/no shape profile for aircraft/);
    expect(() => shapeProfileFor(stranger)).toThrow('hand-built test airframe');
    expect(() => shapeProfileFor(stranger)).toThrow(/Ranger V2 1220/);
    expect(() => shapeProfileFor(stranger)).toThrow(/PA-18 Super Cub 1700/);
  });

  it('reads every shape it draws from the profile that airframe declares', () => {
    expect(cubDimensions.profile).toBe(cub);
    expect(cubDimensions.stations).toBe(cub.fuselage.stations);
    expect(airframeDimensions(AIRCRAFT).profile).toBe(ranger);
    // The hull, the panel's chord and its tip rounding, the cabin's corner: each one is the
    // Cub's own declaration, and the same expressions on the two aircraft give different
    // shapes because the profiles differ.
    expect(cubDimensions.fuselageWidth).toBe(
      PA18.geometry.wingspan * cub.fuselage.widthToWingspan,
    );
    expect(cubDimensions.wing.rootChord).toBe(
      PA18.geometry.wingspan * cub.wing.chordToSpan,
    );
    expect(cubDimensions.wing.cornerToTipChord).toBe(cub.wing.tipCornerToTipChord);
    expect(cubDimensions.cabin.corner).toBeCloseTo(
      cubDimensions.cabin.halfWidth * cub.cabin.cornerToHalfWidth,
      12,
    );
    // The sections are the profile's table, station by station, not the Ranger's — and the Cub's is
    // **measured**, so its cabin is not the data's single width times a share: at the box the drawing
    // draws across the wing's chord it is 0.0696 m a side, 3.9 % wider than the 0.0669 m estimate, and
    // aft of that box it is the drawing's own taper (`L16`).
    const cubCabin = fuselageShapeAt(cubDimensions, 0.35);
    expect(cubCabin.halfWidth).toBeCloseTo(0.069569, 5);
    expect(cubCabin.halfWidth / (cubDimensions.fuselageWidth / 2)).toBeCloseTo(1.0395, 3);
    expect(fuselageShapeAt(cubDimensions, 0.5).halfWidth).toBeCloseTo(0.051984, 5);
    const rangerCabin = fuselageShapeAt(airframeDimensions(AIRCRAFT), 0.5);
    expect(cub.fuselage.stations).not.toBe(ranger.fuselage.stations);
    // The Cub's hull is narrower in proportion than the Ranger's, and the Ranger's is
    // unchanged: 7.9 % of its span against 11.1 %.
    expect(cubDimensions.fuselageWidth / PA18.geometry.wingspan).toBeCloseTo(0.0788, 3);
    const rangerDimensions = airframeDimensions(AIRCRAFT);
    expect(rangerDimensions.fuselageWidth / AIRCRAFT.geometry.wingspan).toBeCloseTo(
      FUSELAGE_WIDTH_TO_WINGSPAN,
      12,
    );
    // The Ranger's hull is still exactly the data's half width at that station, because its profile's
    // table is the fractional family's: one width for the airframe, times the station's own share.
    expect(rangerCabin.halfWidth).toBeCloseTo(rangerDimensions.fuselageWidth / 2, 12);
  });

  it('builds the Cub\'s cabin at the stations the owner\'s drawing draws', () => {
    const { cabin } = cubDimensions;
    const length = cubDimensions.length;
    // The greenhouse — the windshield's base to the wing's trailing edge — is 28.1 % of the
    // length, 0.3187 m. The flat crown is the wing's seat, so it ends with the wing it carries:
    // the roof runs 0.2126 L from the roof's front corner (0.23755 L) to the wing's trailing edge
    // (0.45012 L). `L13` moved the roof's rear from the DWG's handle `4DB` (0.6073 m) to the wing's
    // own trailing edge (0.5114 m) because the three-view's top line starts down there.
    expect((cabin.frontX - cabin.roofRearX) / length).toBeCloseTo(0.28057, 4);
    expect(cabin.frontX - cabin.roofRearX).toBeCloseTo(0.31873, 4);
    expect((cabin.roofFrontX - cabin.roofRearX) / length).toBeCloseTo(0.21257, 4);
    // The roof is the wing's seat by rule: its rear *is* the wing's trailing edge.
    expect(cabin.roofRearX).toBeCloseTo(cubDimensions.wing.leadingEdgeX - cubDimensions.wing.rootChord, 9);
    // The windshield's base is 169.79 units behind the spinner, the roof's front corner
    // 232.96, and the wing's leading edge is that same corner (232.97).
    expect((cubDimensions.noseX - cabin.frontX) / length).toBeCloseTo(0.16955, 4);
    expect((cubDimensions.noseX - cabin.roofFrontX) / length).toBeCloseTo(0.2375, 3);
    expect((cubDimensions.noseX - cubDimensions.wing.leadingEdgeX) / length).toBeCloseTo(
      0.23266,
      4,
    );
    // The Ranger keeps its own table, unchanged: its roof starts at 0.30 L.
    const rangerDimensions = airframeDimensions(AIRCRAFT);
    expect(
      (rangerDimensions.noseX - rangerDimensions.cabin.roofFrontX) / rangerDimensions.length,
    ).toBeCloseTo(0.3, 9);
    expect(rangerDimensions.cabin.frontX).not.toBeCloseTo(cubDimensions.cabin.frontX, 2);
  });

  it('puts the Cub\'s main gear at the station the drawing draws, as the data means it', () => {
    // The drawing's wheel circles `443`-`447` sit 228.17 units (0.25883 m) behind the
    // spinner; the data file estimates the mains 0.09 m ahead of the CG. The published CG
    // is 0.0825 m behind the leading edge, so the two independent statements of the same
    // station agree to 2 mm — the check L7 recorded.
    const drawn = 0.25883;
    expect(cubDimensions.noseX - cubDimensions.gear.mainStationX).toBeCloseTo(drawn, 2);
    expect(Math.abs(cubDimensions.noseX - cubDimensions.gear.mainStationX - drawn)).toBeLessThan(
      0.003,
    );
  });
});

/**
 * The windshield's rake, measured off the greenhouse the model draws.
 *
 * The DWG's windshield runs 68.1 units along the fuselage and rises 59.6: **41.2° above the
 * horizontal**, 48.8° from the vertical (L7); the three-view's own base-to-top line is 40.2°
 * (L12). The greenhouse's front ramp *is* that plane, so the rake is measured where it can be
 * argued with: the crown of the cabin's own front station and the crown of the roof's front
 * station, and the run between them. After `L13` it is **39.5°**, because the crown it rises
 * to dropped 39 mm to put the wing's top on the drawing's own peak.
 */
describe('the windshield rake is the profile\'s, measured on the cabin', () => {
  /** The rake of a greenhouse's front ramp, in degrees above the horizontal. */
  function rampRakeOf(geometry: BufferGeometry, roofFrontX: number): number {
    const points = pointsOf(geometry);
    const stations = [...new Set(points.map((point) => point.x.toFixed(9)))].map(Number);
    const forward = Math.max(...stations);
    const aft = stations.reduce((nearest, x) =>
      Math.abs(x - roofFrontX) < Math.abs(nearest - roofFrontX) ? x : nearest,
    );
    const crown = (x: number): number =>
      Math.max(
        ...points.filter((point) => Math.abs(point.x - x) < 1e-9).map((point) => point.y),
      );
    return (Math.atan2(crown(aft) - crown(forward), forward - aft) * 180) / Math.PI;
  }

  it('is the drawn rake above the horizontal on the Cub, measured on its own ramp', () => {
    const cub = airframeDimensions(PA18);
    const rake = rampRakeOf(cabinGeometry(cub), cub.cabin.roofFrontX);
    // 35.7° on the drawn ramp, and both numbers that make it are `L14`'s: the windshield's base sits
    // on the drawing's hood line (0.0712 m) and the crown is the wing's seat (0.1278 m, so the wing's
    // top is the drawing's own 0.1416 m peak). The greenhouse's front edge starts a fiftieth of the
    // way up that rise, so the drawn ramp is 0.98 of the 36.2° deck-to-crown line — it was 39.5°
    // when the front edge started a sixth of the way up over a hood 19 mm lower, and the 4.5° it
    // gave up is the hood coming onto the drawing's own smooth line.
    //
    // `F6` re-read this pin on the **skin** instead of on the straight deck line, and it did not
    // move: both of the ramp's two points were already off that line (see the F6 suite below), so
    // the rake is re-derived here to four decimals rather than inherited at one.
    expect(rake).toBeCloseTo(35.6954, 3);
    // ...and the glazing sits on that plane rather than tilting off it: the pane stands proud
    // of the section it follows, which flattens its own measured rise by a whisker.
    const paneStations = [
      ...new Set(pointsOf(canopyGeometry(cub)).map((point) => point.x.toFixed(9))),
    ].map(Number);
    const panePoints = pointsOf(canopyGeometry(cub));
    const paneCrown = (x: number): number =>
      Math.max(
        ...panePoints.filter((point) => Math.abs(point.x - x) < 1e-9).map((point) => point.y),
      );
    const forward = Math.max(...paneStations);
    const aft = Math.min(...paneStations);
    const paneRake =
      (Math.atan2(paneCrown(aft) - paneCrown(forward), forward - aft) * 180) / Math.PI;
    expect(Math.abs(paneRake - 35.7)).toBeLessThan(0.3);
  });

  it('is not the Cub\'s rake on the Ranger, whose ramp is its own', () => {
    const ranger = airframeDimensions(AIRCRAFT);
    const cub = airframeDimensions(PA18);
    const rangerRake = rampRakeOf(cabinGeometry(ranger), ranger.cabin.roofFrontX);
    const cubRake = rampRakeOf(cabinGeometry(cub), cub.cabin.roofFrontX);
    // The Ranger's own table gives a 0.05 L run and a 0.42 cabin step: 42.6°, not the Cub's
    // 39.5°, and the two profiles do not share a station table.
    expect(rangerRake).toBeCloseTo(42.6, 1);
    expect(Math.abs(rangerRake - cubRake)).toBeGreaterThan(1);
  });

  it('rounds the Cub\'s greenhouse instead of the box slice 4 drew', () => {
    const cub = airframeDimensions(PA18);
    const ranger = airframeDimensions(AIRCRAFT);
    // The corner radius against the half width. It used to be 0.12 — a box with clipped
    // corners, which is what the owner read as "la cabina está rara modelada": his photograph
    // shows a deep, rounded greenhouse. It is now a large share of the half width, and the
    // Ranger keeps its own foamy 0.35.
    expect(cub.cabin.corner / cub.cabin.halfWidth).toBeGreaterThan(0.4);
    expect(cub.profile.cabin.cornerToHalfWidth).toBeGreaterThan(0.4);
    expect(ranger.cabin.corner / ranger.cabin.halfWidth).toBeCloseTo(0.35, 9);
  });
});

/**
 * F6: the greenhouse's floor is the hull's own skin, station by station.
 *
 * `L16` measured this defect and left it open. `cabinDeckAt` interpolated the greenhouse's base as a
 * **straight line** between the cabin's two ends, and the hull's crown dips below that line through
 * the cabin's middle: at **0.2727 m aft of the nose** the floor stood **16.79 mm** above the crown,
 * a slit under the glazing between two surfaces that should meet. The owner, looking at the model:
 * "Tiene como un hoyo en medio de la cabina". `profile.cabin.deckFrom` `'skin'` makes the floor
 * `fuselageTopAt` at every station; `'line'` is the Ranger's deck, unchanged to the last bit.
 */
describe('the greenhouse is seated on the hull\'s own skin (F6)', () => {
  const cub = airframeDimensions(PA18);
  const ranger = airframeDimensions(AIRCRAFT);

  /** The cabin's stations, front to rear: the range the defect ran across. */
  const stationsAcross = (cabin: { frontX: number; rearX: number }, samples = 2000): number[] => {
    const xs: number[] = [];
    for (let index = 0; index <= samples; index += 1) {
      xs.push(cabin.frontX - ((cabin.frontX - cabin.rearX) * index) / samples);
    }
    return xs;
  };

  it('follows the skin across the whole cabin, with no gap anywhere', () => {
    expect(cub.profile.cabin.deckFrom).toBe('skin');
    let worst = { gap: 0, x: 0 };
    for (const x of stationsAcross(cub.cabin)) {
      const gap = Math.abs(cabinDeckAt(cub.cabin, x) - fuselageTopAt(cub, x));
      if (gap > worst.gap) {
        worst = { gap, x };
      }
    }
    // The line this replaces was 16.79 mm above the crown, and this is the whole curve, not the two
    // ends the line already shared with the skin.
    expect(worst.gap).toBeLessThan(1e-9);
    // ...and the station the defect is named at is seated on the crown.
    expect(cabinDeckAt(cub.cabin, cub.noseX - 0.2727)).toBeCloseTo(
      fuselageTopAt(cub, cub.noseX - 0.2727),
      12,
    );
  });

  it('makes the declared greenhouse height true at the cabin\'s middle', () => {
    // The crown is the wing's seat and does not move — 0.12779 m, one 0.0148 m section under the
    // drawing's own 0.1416 m peak — and its rise above the deck under it *is* the declared 0.0589 m
    // now, where the straight line lifted the base 11.47 mm off the skin there and shrank the drawn
    // greenhouse. At the dip's bottom the base drops the full 16.79 mm and the drawn rise grows by it.
    expect(cub.cabin.roofY).toBeCloseTo(0.12779, 5);
    expect(cub.cabin.roofY - cabinDeckAt(cub.cabin, cub.cabin.stationX)).toBeCloseTo(
      cub.cabin.height,
      9,
    );
    expect(cub.cabin.height).toBeCloseTo(0.0588931, 7);
  });

  it('keeps the glazing\'s sill clear of the hull at every station', () => {
    let least = Number.POSITIVE_INFINITY;
    for (const x of stationsAcross(cub.cabin)) {
      least = Math.min(least, cabinSillAt(cub.cabin, x) - fuselageTopAt(cub, x));
    }
    // The sill is a share of the greenhouse's own rise above the deck, so it stands 2.3 mm above the
    // crown at the cabin's rear and 4.2 mm at the dip's bottom: a band on the greenhouse, never a
    // pane coplanar with the deck it sits on — no z-fighting, and no pane below the hull's surface.
    expect(least).toBeGreaterThan(0.002);
  });

  it('leaves the Ranger\'s deck one line, exactly the height its mesh always had', () => {
    expect(ranger.profile.cabin.deckFrom).toBe('line');
    for (const x of stationsAcross(ranger.cabin)) {
      expect(cabinDeckAt(ranger.cabin, x)).toBe(ranger.cabin.deckY);
    }
  });
});

/**
 * The wing's mount: on the cabin's roof, or flush with it.
 *
 * The Ranger's owner: "la altura máxima de la cabina debe de ser la altura máxima del ala
 * también" — the roof and the wing's top surface are one level. A Super Cub's wing stands on
 * the cabin instead: its underside is the ceiling, and the whole section is above the crown.
 * So the two aircraft are pinned on opposite sides of the same line, and the Ranger's own
 * relationship is asserted to be exactly what it was.
 */
describe('the wing is mounted where its profile says', () => {
  const cub = airframeDimensions(PA18);
  const ranger = airframeDimensions(AIRCRAFT);

  it('seats the Cub\'s wing on the cabin\'s roof, above its roofline', () => {
    expect(cub.wing.midPlaneY).toBeGreaterThan(cub.cabin.roofY);
    // The wing's lowest skin *is* the roof: one surface, no gap and no pedestal.
    expect(bounds(wingGeometry(cub)).min.y).toBeCloseTo(cub.cabin.roofY, 6);
    // And the strut tips meet that same underside, because the airframe is braced.
    for (const strut of cub.struts) {
      expect(strut.tip.y).toBeCloseTo(cub.cabin.roofY, 6);
    }
  });

  it('keeps the Ranger\'s wing flush with its own crown', () => {
    expect(ranger.wing.midPlaneY).toBeLessThan(ranger.cabin.roofY);
    // The cabin's highest point is the wing's highest point: its top skin is the roof.
    expect(bounds(wingGeometry(ranger)).max.y).toBeCloseTo(ranger.cabin.roofY, 6);
    expect(ranger.cabin.roofY - ranger.wing.midPlaneY).toBeCloseTo(0.0099545, 6);
  });

  it('holds the Cub\'s drawn wing, and the area the physics flies', () => {
    // The published mean chord (0.420 / 1.700) is the visible chord, so the panel's span
    // times its chord is the published area — the one divergence the Ranger records is not
    // repeated here.
    expect(cub.wing.area).toBeCloseTo(PA18.geometry.wingArea, 12);
    expect(cub.wing.rootChord).toBeCloseTo(0.24706, 5);
    // The drawing's rounded tip: 13.2 % of the half span, as a corner of 0.442 of the chord.
    expect(cub.wing.tipChord * cub.wing.cornerToTipChord).toBeCloseTo(0.1093, 3);
    expect(extent(wingGeometry(cub), 'z')).toBeCloseTo(PA18.geometry.wingspan, 5);
  });
});

/**
 * The Cub's tail is the owner's **three-view**, traced, and not the DWG's box fill.
 *
 * `L14` of `odd/tasks/pa18-super-cub.md` records the ruling: the tail's three figures used to come
 * from `Reference/Super_Cub.dwg`, whose areas are a 65 % fill of outlined boxes and which carries no
 * dimension at all; the owner then supplied a genuine three-view (`Reference/piper_pa_18_super_cub.jpg`,
 * extracted into `tools/fit/pa18-reference.json`), and an outline drawn is what an area is. So the
 * panels below are the traced curves, the data file's areas are the areas those outlines enclose,
 * and the DWG's 0.432 m / 0.0402 m² / 0.031 m² are history.
 */
describe('the Cub\'s tail is the drawing\'s outlines', () => {
  const cub = airframeDimensions(PA18);

  it('gives the stabiliser the traced span and root chord, at the area the outline encloses', () => {
    expect(cub.tailplane.span).toBe(PA18.geometry.horizontalTailSpan);
    expect(extent(tailplaneGeometry(cub), 'z')).toBeCloseTo(0.4567, 4);
    // The traced root chord: 0.16946 m on the drawing's own top view, carried onto the published
    // length by 1.0338 (that view draws the aircraft 1.0988 m long against 1.136).
    expect(cub.tailplane.rootChord).toBeCloseTo(0.1752, 4);
    expect(cub.tailplane.area).toBeCloseTo(PA18.geometry.horizontalTailArea, 12);
    // The drawing's own proportions, read off the two aircraft: the stabiliser is 467.47 units of
    // span inside the drawing's 1839.34, and its planform encloses 0.067998 m² of a 0.420 m² wing.
    // 256 of the drawing's 953 top-view pixels, tip to tip: 0.2686 of the published span.
    expect(cub.tailplane.span / cub.wing.span).toBeCloseTo(0.268647, 5);
    expect(cub.tailplane.area / cub.wing.area).toBeCloseTo(0.067998 / 0.42, 6);
  });

  it('gives the fin the traced height and chord, and stands it on the skin', () => {
    // The side view's fin: 0.1534 m above its own skin over a 0.2367 m chord at the base, and one
    // curved silhouette whose area is the data file's 0.022344 m².
    expect(cub.fin.height).toBeCloseTo(0.1534, 4);
    expect(cub.fin.rootChord).toBeCloseTo(0.2367, 4);
    expect(cub.fin.area).toBeCloseTo(PA18.geometry.verticalTailArea, 12);
    // The depth the plate reaches **above the skin** it stands on is that same height — the fin's
    // bounding box is not, because the spine under it drops 6.7 mm from end to end.
    const depth = Math.max(
      ...pointsOf(finGeometry(cub)).map((point) => point.y - fuselageTopAt(cub, point.x)),
    );
    expect(depth).toBeCloseTo(0.1534, 4);
    // Nothing of the plate is below the skin, so nothing is buried in the hull either.
    const deepest = Math.min(
      ...pointsOf(finGeometry(cub)).map((point) => point.y - fuselageTopAt(cub, point.x)),
    );
    expect(deepest).toBeGreaterThanOrEqual(-cub.fin.thickness * 0.25);
  });

  it('hinges the elevator on the one straight line its planform allows', () => {
    // The traced planform's chord shrinks about its mid-chord, so the one straight hinge across the
    // tail that stays behind its own leading edge is a constant share of the **root** chord. On the
    // Cub that share is the data file's own elevator chord: 0.070 m of the 0.1752 m root, 0.3996.
    expect(cub.elevator.chordFraction).toBeCloseTo(0.3996, 4);
    expect(cub.elevator.chordFraction * cub.tailplane.rootChord).toBeCloseTo(
      PA18.control.controlSurfaceChordM.elevator,
      4,
    );
    // A straight hinge at that absolute chord would run past the tailplane's own trailing edge
    // at the tip — 0.105 m of fixed chord on a planform that closes to nothing — which is exactly
    // why the surface follows the drawn *share* of each station's chord instead.
    expect(cub.elevator.fixedChord).toBeGreaterThan(cub.tailplane.tipChord);
    // The Ranger's straight hinge is not clamped, and fits inside its own tip chord.
    const ranger = airframeDimensions(AIRCRAFT);
    expect(ranger.elevator.fixedChord).toBeLessThan(ranger.tailplane.tipChord);
    expect(ranger.elevator.chordFraction).toBeCloseTo(
      AIRCRAFT.control.controlSurfaceChordM.elevator / ranger.tailplane.rootChord,
      12,
    );
  });

  it('carries the traced planform station by station, both edges included', () => {
    // The panel's own table is the drawing's: the chord and the leading edge's shift are read at
    // every traced station, so the planform drawn is the planform measured — not a taper fitted to
    // it. Full chord across the inner 0.469 of the semi-span, then an elliptical tip whose leading
    // edge moves 0.6 of the root chord aft as the chord closes. `tests/fit.test.ts` compares this
    // table with `tools/fit/pa18-reference.json` row by row; here the shape it draws is measured.
    const panel = cub.tailplane;
    const planform = panel.planform;
    if (planform === undefined) {
      throw new Error('the Cub declares no traced planform');
    }
    expect(planform.length).toBe(14);
    expect(planform[1]?.u).toBeCloseTo(0.46875, 5);
    expect(planform[1]?.chordToRootChord).toBeCloseTo(1, 9);
    expect(planform.at(-1)?.chordToRootChord).toBe(0);
    expect(planform.at(-1)?.leadingShiftToRootChord).toBeCloseTo(0.6, 5);
    // The drawn panel's own edges, in metres: full chord at the root, and the leading edge aft of
    // the root's station by 0.6 root chords at the tip.
    const semi = panel.span / 2;
    const root = panelPlanformAt(panel, 0);
    const midSpan = panelPlanformAt(panel, semi * 0.75);
    const tip = panelPlanformAt(panel, semi);
    expect(root.chord).toBeCloseTo(panel.rootChord, 12);
    expect(root.leadingX).toBeCloseTo(panel.leadingEdgeX, 12);
    expect(midSpan.chord / panel.rootChord).toBeCloseTo(0.75789, 4);
    expect((panel.leadingEdgeX - midSpan.leadingX) / panel.rootChord).toBeCloseTo(0.16842, 4);
    expect(tip.chord).toBeCloseTo(0, 9);
    expect((panel.leadingEdgeX - tip.leadingX) / panel.rootChord).toBeCloseTo(0.6, 5);
    // Its trailing edge is the elevator's: the same curve, closing on the leading edge at the tip.
    const trailing = (absZ: number): number => {
      const at = panelPlanformAt(panel, absZ);
      return at.leadingX - at.chord;
    };
    expect(trailing(semi) - trailing(semi * 0.9)).toBeGreaterThan(0.02);
  });
});

/**
 * The Cub's outlines are curves, and the owner saw why.
 *
 * > "La cola del cub se ve un poco rara, pensé que la forma era diferente. […] Así debería de verse
 * > la cola, de hecho así se debería de ver todo el avión, es muy cuadrado y la cabina está rara
 * > modelada también"
 *
 * The photograph he sent (`/tmp/rc-ref/cub-tail.png`) says three things the mesh did not draw: a
 * fin and rudder whose outline curves out of a dorsal fillet, a stabiliser whose tips round off
 * instead of ending square, and a rear fuselage that tapers to the tailpost along a curve whose
 * sections get rounder aft — over a cabin whose greenhouse is rounded rather than a box with 0.12
 * corners. Every assertion below is a property a box cannot have, and every one is measured on
 * the geometry (or on the outline the geometry is extruded from) rather than on an adjective.
 *
 * The areas are the contract's own: L7 measured 0.0402 m² of tailplane and 0.031 m² of fin off the
 * owner's drawing, and a rounded tip is not licence to lose them. Where a curve necessarily moves
 * an area, the tolerance below is the stated size of that move and `L10` says by how much and why.
 */
describe('the Cub\'s outlines are curves, not boxes', () => {
  const cub = airframeDimensions(PA18);
  const ranger = airframeDimensions(AIRCRAFT);

  /** The planform's trailing edge at a spanwise station: what the elevator hinges behind. */
  const trailingEdgeAt = (panel: typeof cub.tailplane, absZ: number): number => {
    const planform = panelPlanformAt(panel, absZ);
    return planform.leadingX - planform.chord;
  };

  /** A horizontal panel's drawn area, integrated over the planform the builders loft. */
  function drawnPanelArea(panel: typeof cub.tailplane, steps = 4000): number {
    const semi = panel.span / 2;
    let area = 0;
    for (let index = 0; index < steps; index += 1) {
      const from = (semi * index) / steps;
      const to = (semi * (index + 1)) / steps;
      area += ((panelChordAt(panel, from) + panelChordAt(panel, to)) / 2) * (to - from);
    }
    return 2 * area;
  }

  /** The area a closed outline encloses, by the shoelace rule. */
  function outlineArea(points: readonly { x: number; y: number }[]): number {
    let sum = 0;
    for (let index = 0; index < points.length; index += 1) {
      const a = points[index] as { x: number; y: number };
      const b = points[(index + 1) % points.length] as { x: number; y: number };
      sum += a.x * b.y - b.x * a.y;
    }
    return Math.abs(sum) / 2;
  }

  /** The fuselage's own top line: the skin a fin stands on. */
  const skinAt = (x: number): number => fuselageTopAt(cub, x);

  it('rounds the cabin\'s section into the belly instead of meeting it at an edge', () => {
    // The section the greenhouse is lofted from, read off its own ring at the roof's rear
    // station. Its turn-under is the largest radius the section's own **depth** allows — the
    // greenhouse is shallow there (0.045 m between the roof and the deck that rises under it), so
    // the radius is half of it rather than the half width the corner declares, and the cabin still
    // curves into the deck instead of ending in a corner.
    const ring = pointsOf(cabinGeometry(cub)).filter(
      (point) => Math.abs(point.x - cub.cabin.roofRearX) < 1e-6,
    );
    const halfWidth = Math.max(...ring.map((point) => Math.abs(point.z)));
    const keel = Math.min(...ring.map((point) => point.y));
    const crown = Math.max(...ring.map((point) => point.y));
    const slabBottom = Math.min(
      ...ring
        .filter((point) => Math.abs(Math.abs(point.z) - halfWidth) < 1e-6)
        .map((point) => point.y),
    );
    expect((slabBottom - keel) / (crown - keel)).toBeGreaterThan(0.4);
    // An arc, not an edge: the belly has ring points *between* its keel and its turn-under.
    const between = ring.filter((point) => point.y > keel + 1e-9 && point.y < slabBottom - 1e-9);
    expect(between.length).toBeGreaterThanOrEqual(2);
  });

  it('draws the stabiliser as a rounded planform whose chord falls to the tip', () => {
    const tail = cub.tailplane;
    const semi = tail.span / 2;
    // A square tip keeps its chord to the last vertex; a rounded one gives it up over the last
    // few per cent of the span and closes on the tip itself.
    expect(panelChordAt(tail, semi * 0.9)).toBeLessThan(tail.rootChord * 0.5);
    expect(panelChordAt(tail, semi * 0.98)).toBeLessThan(tail.rootChord * 0.25);
    expect(panelChordAt(tail, semi)).toBeLessThan(tail.rootChord * 0.002);
    // The trailing edge — which is the elevator's trailing edge — is a curve: at mid semi-span
    // it lies well aft of the straight line between its root and its tip.
    const straight = (trailingEdgeAt(tail, 0) + trailingEdgeAt(tail, semi)) / 2;
    expect(straight - trailingEdgeAt(tail, semi / 2)).toBeGreaterThan(0.15 * tail.rootChord);
    // And the drawn outline still encloses the published 0.0402 m²: integrated, not trusted.
    const drawn = drawnPanelArea(tail);
    const declared = PA18.geometry.horizontalTailArea;
    expect(Math.abs(drawn / declared - 1)).toBeLessThan(0.03);
    // The declared area is still the taper's: the curve is a shape, not a second area.
    expect(tail.area).toBeCloseTo(declared, 12);
  });

  it('draws the fin as the traced silhouette, not as a trapezium', () => {
    const fin = cub.fin;
    // The leading edge leaves the straight line between its base and its apex by a stated share of
    // the root chord at mid height: it is forward of that line, which is the arc the drawing shows.
    const straight = (finLeadingEdgeAt(fin, 0) + finLeadingEdgeAt(fin, 1)) / 2;
    const drawn = finLeadingEdgeAt(fin, 0.5) - straight;
    expect(drawn).toBeGreaterThan(fin.rootChord * 0.03);
    expect(drawn).toBeLessThan(fin.rootChord * 0.15);
    // The rudder's trailing edge **sweeps forward with height**: the aft-most point of the whole
    // model is that edge at its *base*, exactly the station the published 1.136 m puts it at, and
    // from there it sweeps forward in a curve (forward is the model's +x, so each height is a
    // larger number than the one below it).
    expect(finTrailingEdgeAt(fin, 0)).toBeCloseTo(cub.tailX, 9);
    expect(finTrailingEdgeAt(fin, 0.5)).toBeGreaterThan(finTrailingEdgeAt(fin, 0) + 0.002);
    expect(finTrailingEdgeAt(fin, 1)).toBeGreaterThan(finTrailingEdgeAt(fin, 0.5) + 0.002);
    // The sweep is the curve the drawing's own trailing edge follows — it leaves the tailpost
    // almost vertically and rakes late — not a straight chamfer.
    const quarter = finTrailingEdgeAt(fin, 0.25) - finTrailingEdgeAt(fin, 0);
    const full = finTrailingEdgeAt(fin, 1) - finTrailingEdgeAt(fin, 0);
    expect(quarter / full).toBeLessThan(0.2);
    // The built plate samples the traced leading edge, so the mesh is the curve and not one
    // straight edge between its ends.
    const plate = pointsOf(finGeometry(cub));
    let onCurve = 0;
    for (const point of plate) {
      const depth = point.y - skinAt(point.x);
      const v = depth / fin.height;
      if (v <= 0 || v >= 1) {
        continue;
      }
      if (Math.abs(point.x - finLeadingEdgeAt(fin, v)) < 1e-6) {
        onCurve += 1;
      }
    }
    expect(onCurve).toBeGreaterThanOrEqual(6);
    // The plate's forward-most point **is** the traced base of the leading edge, on the skin: the
    // outline starts where the drawing's does and grows the dorsal fairing out of the same curve,
    // so there is no separate fillet run bolted on ahead of it.
    expect(bounds(finGeometry(cub)).max.x).toBeCloseTo(finLeadingEdgeAt(fin, 0), 5);
  });

  it('keeps the fin\'s drawn outline on the area the data file publishes', () => {
    // The outline's own integral: the chord measured between the traced edges, over the fin's
    // height, **is** the area the data file carries — that is what `finEdgeMeanChord` solves the
    // root chord from, so the plate drawn and the surface the tail volume divides are one shape.
    const fin = cub.fin;
    const steps = 4000;
    let integral = 0;
    for (let index = 0; index < steps; index += 1) {
      const from = index / steps;
      const to = (index + 1) / steps;
      const chord = (v: number): number => finLeadingEdgeAt(fin, v) - finTrailingEdgeAt(fin, v);
      integral += ((chord(from) + chord(to)) / 2) * (to - from);
    }
    const drawn = integral * fin.height;
    const declared = PA18.geometry.verticalTailArea;
    expect(Math.abs(drawn / declared - 1)).toBeLessThan(2e-4);
    expect(fin.area).toBeCloseTo(declared, 12);
  });

  it('seats the fin on the airframe\'s own skin, with nothing buried', () => {
    const fin = cub.fin;
    // The outline the plate is extruded from: the fin stands on the fuselage's top line, not on the
    // *bottom* of the tail cone, where a third of it used to be drawn through the hull.
    const outline = finOutline(cub);
    for (const point of outline) {
      expect(point.y - skinAt(point.x)).toBeGreaterThanOrEqual(-1e-12);
    }
    // ... and its bottom edge *is* that line: the shallowest points sit exactly on it.
    const depths = outline.map((point) => point.y - skinAt(point.x));
    expect(Math.min(...depths)).toBeCloseTo(0, 12);
    expect(depths.filter((depth) => Math.abs(depth) < 1e-12).length).toBeGreaterThanOrEqual(4);
    // The built plate agrees, within the plate's own **bevel**: the extrusion's 0.25-thickness band
    // is the one thing allowed below the outline.
    const bevel = fin.thickness * 0.25;
    const plate = pointsOf(finGeometry(cub));
    expect(Math.min(...plate.map((point) => point.y - skinAt(point.x)))).toBeGreaterThanOrEqual(
      -bevel,
    );
    // The drawn height is the fin's height **above the skin**, which is the number the owner's
    // three-view measures — 0.1534 m, not the 0.2212 m the DWG's box fill needed.
    expect(Math.max(...depths)).toBeCloseTo(fin.height, 12);
    expect(fin.height).toBeCloseTo(0.1534, 4);
    // The apex is the drawing's: `v = 1` is one point where the two edges meet, so the top chord
    // the traced outline closes to is the drawing's own zero.
    expect(finLeadingEdgeAt(fin, 1)).toBeCloseTo(finTrailingEdgeAt(fin, 1), 9);
  });

  it('seats the rudder on the same skin, with no gap at the hinge\'s base', () => {
    const outline = rudderOutline(cub);
    const depths = outline.map((point) => point.y - skinAt(point.x));
    for (const depth of depths) {
      expect(depth).toBeGreaterThanOrEqual(-1e-12);
    }
    expect(Math.min(...depths)).toBeCloseTo(0, 12);
    // Both plates pass through the hinge's base point, and that point is on the skin: the two
    // surfaces meet there, with no gap under the rudder and no overlap onto the fin.
    const base = finHingeAt(cub, 0);
    expect(base.y - skinAt(base.x)).toBeCloseTo(0, 12);
    expect(finOutline(cub)[0]).toEqual(base);
    expect(outline[0]).toEqual(base);
    // The built rudder is seated too: every vertex, back in the airframe's own axes, within the
    // plate's own bevel.
    const bevel = cub.fin.thickness * 0.16;
    const part = rudderGeometry(cub);
    const positions = part.geometry.getAttribute('position');
    expect(positions.count).toBeGreaterThan(0);
    for (let index = 0; index < positions.count; index += 1) {
      const point = new Vector3(
        positions.getX(index),
        positions.getY(index),
        positions.getZ(index),
      )
        .applyQuaternion(part.orientation)
        .add(part.origin);
      expect(point.y - skinAt(point.x)).toBeGreaterThanOrEqual(-bevel);
    }
  });

  it('keeps the visible fin the area the drawing measured', () => {
    // The plate *is* the visible fin, so the two outlines' areas add up to the data file's
    // 0.022344 m² — measured on the built outlines, not read back off the number that produced
    // them: 0.0223441 m², +0.0003 % of the declared area, the rounding of the two plates' shared
    // hinge line.
    const visible = outlineArea(finOutline(cub)) + outlineArea(rudderOutline(cub));
    const declared = PA18.geometry.verticalTailArea;
    // The plate drawn and the area flown are one number: the outline's own integral is the ratio the
    // data file's area was solved on, so the two agree to 0.01 %. The residual is the 1 mm the
    // plate's base moved when the spine it stands on became the traced line (`L16`).
    expect(Math.abs(visible / declared - 1)).toBeLessThan(2e-4);
  });

  it('sweeps the elevator under that curve on a straight hinge', () => {
    const part = elevatorGeometry(cub);
    const positions = part.geometry.getAttribute('position');
    expect(positions.count).toBeGreaterThan(0);
    for (let index = 0; index < positions.count; index += 1) {
      expect(Number.isFinite(positions.getX(index))).toBe(true);
      expect(Number.isFinite(positions.getY(index))).toBe(true);
      expect(Number.isFinite(positions.getZ(index))).toBe(true);
    }
    // It reaches the rounded tip instead of stopping where the straight taper used to.
    expect(extent(part.geometry, 'z')).toBeGreaterThan(cub.tailplane.span * 0.95);
    // Its hinge is one straight line, which is the axis the part swings about: the axis's own
    // direction, read back through the orientation, lies in the tailplane's mid-plane.
    const axis = new Vector3(1, 0, 0).applyQuaternion(part.orientation);
    expect(axis.y).toBeCloseTo(0, 12);
    expect(part.origin.y).toBeCloseTo(cub.tailplane.midPlaneY, 12);
  });

  it('tapers the rear fuselage to the tailpost along the drawing\'s spine', () => {
    const samples = 600;
    const from = 0.625;
    const top: number[] = [];
    const bottom: number[] = [];
    for (let index = 0; index <= samples; index += 1) {
      const t = from + ((1 - from) * index) / samples;
      const x = cub.noseX - t * cub.length;
      top.push(fuselageTopAt(cub, x));
      bottom.push(fuselageBottomAt(cub, x));
    }
    // The top line drops at every sample until the fin, and the belly rises — never falls — and it
    // reaches the thrust line **before** the tailpost, which is where the drawing's own belly line
    // goes (0.0008 m at 1.07 m aft of the nose). `L13`: the old formula held a full-depth keel to
    // 0.72 L and was still 48 mm low at the tailpost.
    for (let index = 1; index <= samples; index += 1) {
      // **Never rises** rather than "drops at every sample": the drawing's own spine has a plateau
      // from 0.71 m to 0.745 m (three of its 1.8 mm pixels read the same height), so equality is the
      // drawing and a rise would not be.
      expect(top[index] as number).toBeLessThanOrEqual(top[index - 1] as number);
      expect(bottom[index] as number).toBeGreaterThanOrEqual(bottom[index - 1] as number);
    }
    // ...and it does fall, by the drawing's own 10.9 mm over that run. The staircase is the trace's:
    // its lines are 1-3 px thick, so three consecutive stations read the same height.
    expect((top[0] as number) - (top[samples] as number)).toBeGreaterThan(0.008);
    expect(bottom[samples] as number).toBeGreaterThan(-1e-6);
    expect(bottom[Math.round(samples * 0.8)] as number).toBeCloseTo(0, 6);
    // The aft body is a curve and not four straight panels: the loft is drawn through 24 sampled
    // stations, so the top line's slope changes at more than twenty of them, and the belly's **is** a
    // curve — a ^1.15 rise that departs its chord by more than a millimetre before the keel goes flat
    // at 0.98 L. The top line is *nearly* straight on purpose: it is the drawing's own spine (0.0893 m
    // at the cabin's rear to 0.0787 at the tailpost), which departs the straight chord between its
    // ends by 0.7 mm and is what the traced fin's base sits on (`L14`).
    const kinks = (line: readonly number[]): number => {
      let count = 0;
      for (let index = 1; index < samples; index += 1) {
        const second =
          (line[index + 1] as number) - 2 * (line[index] as number) + (line[index - 1] as number);
        if (Math.abs(second) > 1e-7) {
          count += 1;
        }
      }
      return count;
    };
    // The **belly** is the curved line (its rise turns over twice and then holds flat); the top is the
    // drawing's own spine, which `L14` measured as departing the straight chord between its ends by
    // only 0.7 mm — so its kinks are the trace's staircase, not a formula's curvature, and what says
    // the aft body is not four straight panels is the 24 stations the loft is drawn through.
    expect(kinks(top)).toBeGreaterThanOrEqual(6);
    expect(kinks(bottom)).toBeGreaterThanOrEqual(15);
    const depart = (line: readonly number[]): number => {
      const first = line[0] as number;
      const last = line[samples] as number;
      let worst = 0;
      for (let index = 0; index <= samples; index += 1) {
        const straight = first + ((last - first) * index) / samples;
        worst = Math.max(worst, Math.abs((line[index] as number) - straight));
      }
      return worst;
    };
    expect(depart(bottom)).toBeGreaterThan(0.001);
    expect(depart(top)).toBeLessThan(0.0015);
  });

  it('gets the sections rounder toward the tailpost', () => {
    const roundness = (t: number): number => {
      const section = fuselageShapeAt(cub, t);
      const radii = fuselageSectionRadii(section);
      return (radii.shoulder + radii.belly) / section.halfWidth;
    };
    expect(roundness(0.7)).toBeGreaterThan(roundness(0.6));
    expect(roundness(1)).toBeGreaterThan(roundness(0.7));
    // The tailpost is nearly a round section, not a rectangle with clipped corners.
    expect(roundness(1)).toBeGreaterThan(1.5);
  });

  it('leaves the Ranger\'s squared tail and straight fin exactly as they were', () => {
    // S5's seam, kept: none of these families is the Ranger's, and its planform, its fin's
    // straight sweep and its vertical trailing edge are untouched by the Cub's curves.
    expect(ranger.tailplane.planform).toBeUndefined();
    expect(ranger.fin.outline).toBeUndefined();
    // Its fin still starts at the tail cone's bottom, buried in the hull: the mesh the
    // differential pins vertex for vertex.
    const rangerOutlinePoints = finOutline(ranger);
    expect(Math.min(...rangerOutlinePoints.map((point) => point.y))).toBe(ranger.fin.baseY);
    expect(panelChordAt(ranger.tailplane, ranger.tailplane.span / 2)).toBeGreaterThan(
      ranger.tailplane.tipChord * 0.5,
    );
    const fin = ranger.fin;
    expect(finLeadingEdgeAt(fin, 0.5)).toBeCloseTo(
      (finLeadingEdgeAt(fin, 0) + finLeadingEdgeAt(fin, 1)) / 2,
      12,
    );
    expect(finTrailingEdgeAt(fin, 0.5)).toBeCloseTo(finTrailingEdgeAt(fin, 0), 12);
  });
});

/**
 * The marking set, and the livery, are the profile's.
 *
 * The Cub is a **single-colour** airframe with its own trim, not the Ranger's red-and-white
 * with a checker block on each tip (S5, requirement 5 of T4). So the checker part emits no
 * geometry at all on the Cub — not a block painted body-colour — and the two tones its
 * profile declares are the same colour.
 */
describe('the marking set and the livery are the profile\'s', () => {
  const cub = airframeDimensions(PA18);
  const ranger = airframeDimensions(AIRCRAFT);

  it('gives the Cub no checker geometry, and leaves the Ranger its own', () => {
    expect(wingTipCheckersGeometry(ranger).getAttribute('position').count).toBeGreaterThan(100);
    expect(wingTipCheckersGeometry(cub).getAttribute('position').count).toBe(0);
    expect(cub.profile.markings.wingTipCheckers).toBe(false);
    expect(ranger.profile.markings.wingTipCheckers).toBe(true);
  });

  it('paints the Cub one colour, and the Ranger its red over white', () => {
    expect(cub.profile.livery.body).toBe(cub.profile.livery.underside);
    expect(ranger.profile.livery.body).not.toBe(ranger.profile.livery.underside);
    // The fuselage's own vertex colours say it, not only the palette: one colour on the skin,
    // with the light spinner ahead of the propeller disc as the only other tone.
    const geometry = fuselageGeometry(cub);
    const colours = geometry.getAttribute('color');
    const positions = geometry.getAttribute('position');
    const skin = new Set<string>();
    for (let index = 0; index < colours.count; index += 1) {
      // The spinner is tinted from `stationX - 1 mm` (the builder's own boundary); the test skips
      // exactly that, so a vertex on the boundary is not mistaken for a second skin tone.
      if (positions.getX(index) > cub.propeller.stationX - 0.001) {
        expect(
          Math.min(colours.getX(index), colours.getY(index), colours.getZ(index)),
        ).toBeGreaterThan(0.5);
        continue;
      }
      skin.add(
        `${colours.getX(index).toFixed(6)},${colours.getY(index).toFixed(6)},${colours.getZ(index).toFixed(6)}`,
      );
    }
    expect(skin.size).toBe(1);
    // The Ranger's own fuselage is still two tones, so this is the profile at work and not a
    // test that could not fail.
    const rangerColours = fuselageGeometry(ranger).getAttribute('color');
    const rangerSkin = new Set<string>();
    const rangerPositions = fuselageGeometry(ranger).getAttribute('position');
    for (let index = 0; index < rangerColours.count; index += 1) {
      if (rangerPositions.getX(index) > ranger.propeller.stationX - 0.001) {
        continue;
      }
      rangerSkin.add(
        `${rangerColours.getX(index).toFixed(6)},${rangerColours.getY(index).toFixed(6)},${rangerColours.getZ(index).toFixed(6)}`,
      );
    }
    expect(rangerSkin.size).toBe(2);
  });
});

/**
 * The propeller stands in front of the cowling, on both aircraft.
 *
 * Requirement 3 of T4 is "a round cowling with the engine inside it, and the spinner and
 * propeller in front of it": a cowl whose front face stood ahead of the disc would bury the
 * blade roots in the cowling. So the relation is measured on the two meshes — the front-most
 * station where the hull is at nearly its full width is the cowl's face, and the disc and the
 * outer blade have to be ahead of it. The *hub* reaching aft into the cowl is not a defect but
 * what a spinner's backplate does, so the hub is deliberately not part of the claim.
 */
describe('the propeller stands in front of the cowling', () => {
  /** The front-most station where the hull is at nearly its full width: the cowl's face. */
  function cowlFaceX(dimensions: ReturnType<typeof airframeDimensions>): number {
    const points = pointsOf(fuselageGeometry(dimensions));
    const widest = Math.max(...points.map((point) => Math.abs(point.z)));
    let frontMost = Number.NEGATIVE_INFINITY;
    for (const point of points) {
      if (Math.abs(point.z) >= widest * 0.8) {
        frontMost = Math.max(frontMost, point.x);
      }
    }
    return frontMost;
  }

  it('keeps the disc and the outer blades clear of the cowl face, on both aircraft', () => {
    for (const aircraft of [AIRCRAFT, PA18]) {
      const dimensions = airframeDimensions(aircraft);
      const face = cowlFaceX(dimensions);
      expect(dimensions.propeller.stationX, aircraft.name).toBeGreaterThan(face);
      const bladeAft = bounds(propellerTipsGeometry(dimensions.propeller)).min.x;
      expect(dimensions.propeller.stationX + bladeAft, aircraft.name).toBeGreaterThan(face);
    }
  });
});

/**
 * The tyre, and the flap the airframe declares.
 *
 * Two things the owner asked for, measured the same way as everything else here: a tyre is the
 * profile it is revolved from and **nothing else** — the bead rings that used to be merged into it
 * stood across the wheel rather than in its sidewall (their assemblies reached 32.8 mm along the
 * axle of a tyre 12.6 mm half wide), and the owner asked for them gone — and the
 * Super Cub's flaps are a **surface**, driven by the airframe's own throw and chord instead of being
 * a row in the HUD and a clean wing on the model.
 */
describe('a tyre is one lathe, and an airframe keeps the flap it declares', () => {
  /**
   * The points of the revolved tyre profile: the hub face and the shoulder on each side, the tread's
   * two edges and the tread itself. One lathe of `WHEEL_SEGMENTS` around a profile of
   * `TYRE_PROFILE_POINTS` draws a ring of that many points per segment, plus the seam ring that
   * closes it — and that is the whole tyre. Anything added to it is vertices with no profile point
   * behind them, which is exactly how the bead rings this replaced would be caught today.
   */
  const TYRE_PROFILE_POINTS = 7;
  const ONE_LATHE_VERTICES = (WHEEL_SEGMENTS + 1) * TYRE_PROFILE_POINTS;

  it('revolves the tyre exactly once, and puts nothing else in the wheel', () => {
    for (const aircraft of [AIRCRAFT, PA18]) {
      const { gear } = airframeDimensions(aircraft);
      for (const [name, tyre] of [
        ['main', wheelGeometry(gear)],
        ['third', thirdWheelGeometry(gear)],
      ] as const) {
        expect(tyre.getAttribute('position').count, `${aircraft.name} ${name} tyre`).toBe(
          ONE_LATHE_VERTICES,
        );
      }
    }
  });

  it('gives a flap to the airframe that declares one, and to no other', () => {
    // S8: `control.flaps` is optional, and an airframe without the group has a clean wing.
    expect(airframeDimensions(PA18).flaps, 'the Cub declares control.flaps').toBeDefined();
    expect(airframeDimensions(AIRCRAFT).flaps, 'the Ranger declares no flaps').toBeUndefined();
    // And a builder asked for one it does not have says so rather than drawing an empty part.
    expect(() => flapGeometry(airframeDimensions(AIRCRAFT), 1)).toThrow(/declares no flaps/);
  });

  it('refuses a flap longer than the panel it is cut from, naming the field and the aircraft', () => {
    // The loader compares the flap's chord with the wing's **mean** chord (0.2082 m on the Ranger)
    // while the mesh draws a narrower panel (0.1867 m), so a chord that loads can still not fit the
    // wing that is drawn. That band is exactly what this guard is for: a hinge ahead of the trailing
    // edge is a surface that cannot be built, so it is refused rather than drawn.
    const raw = JSON.parse(RAW) as Record<string, unknown> & { control: Record<string, unknown> };
    const flapped = validateAircraft({
      ...raw,
      control: {
        ...raw.control,
        flaps: {
          provenance: 'estimated',
          assumption: 'a test fixture, not a measurement',
          controlSurfaceChordM: 0.19,
          spanwiseFraction: 0.6,
          settingsMm: { takeoff: 20, landing: 40 },
        },
      },
    });
    expect(() => airframeDimensions(flapped)).toThrow(
      /control\.flaps\.controlSurfaceChordM is 0\.19 m on aircraft/,
    );
  });

  it('takes the flap\'s chord and span from the file, and hinges it on the wing\'s bay edge', () => {
    const dimensions = airframeDimensions(PA18);
    const flaps = dimensions.flaps;
    const declared = PA18.control.flaps;
    if (flaps === undefined || declared === undefined) {
      throw new Error('the PA-18 data declares control.flaps');
    }
    const wing = dimensions.wing;

    // The chord is the data file's own, because it is the number the core divides the declared
    // throw by: a flap drawn to the drawing's 0.0597 m instead would show an angle the physics
    // never flies.
    expect(flaps.chord).toBe(declared.controlSurfaceChordM);
    // The span is the declared share of each semi-span, from the centreline out; the drawing
    // labels no split between flap and aileron, which is the one part of this that is an estimate.
    expect(flaps.innerZ).toBe(0);
    expect(flaps.outerZ).toBeCloseTo((wing.span / 2) * declared.spanwiseFraction, 12);

    // The hinge is the wing's own bay edge at every station: one flap chord forward of the
    // trailing edge, so the surface is the aft slice of the panel it is cut from.
    for (const absZ of [flaps.innerZ, (flaps.innerZ + flaps.outerZ) / 2, flaps.outerZ]) {
      expect(flaps.fixedChord).toBeCloseTo(panelChordAt(wing, absZ) - flaps.chord, 12);
    }
    expect(flaps.hingeX).toBeCloseTo(wing.leadingEdgeX - flaps.fixedChord, 12);
    expect(flaps.hingeX - flaps.chord).toBeCloseTo(
      wing.leadingEdgeX - panelChordAt(wing, flaps.innerZ),
      12,
    );
  });

  it('swings the built surface about that line, by the declared throw over its chord', () => {
    const dimensions = airframeDimensions(PA18);
    const flaps = dimensions.flaps;
    const declared = PA18.control.flaps;
    if (flaps === undefined || declared === undefined) {
      throw new Error('the PA-18 data declares control.flaps');
    }
    const wing = dimensions.wing;
    // The landing stop: 40 mm of throw over a 0.070 m chord, the airframe's own angle.
    const delta = flapDeflectionRad(PA18, 1);
    expect(delta).toBeCloseTo(
      Math.asin(declared.settingsMm.landing / 1000 / declared.controlSurfaceChordM),
      12,
    );

    const part = flapGeometry(dimensions, 1);
    // A straight spanwise hinge on the wing's mid-plane, at the bay's inboard corner.
    expect(part.origin.x).toBeCloseTo(flaps.hingeX, 12);
    expect(part.origin.y).toBeCloseTo(wing.midPlaneY, 12);
    expect(part.origin.z).toBe(0);
    const axis = new Vector3(0, 0, 1).applyQuaternion(part.orientation);
    expect(axis.x).toBeCloseTo(0, 12);
    expect(axis.z).toBeGreaterThan(0);
    expect(axis.y / axis.z).toBeCloseTo(Math.tan(WING_DIHEDRAL_RAD), 12);

    // A deflection is a rotation about the hinge frame's own +z, so every vertex of the surface
    // has to move by exactly `2 d sin(delta/2)` where `d` is its distance from the hinge line.
    const positions = part.geometry.getAttribute('position');
    const rotation = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), delta);
    let lowest = 0;
    let highest = 0;
    let mostAftToHinge = 0;
    for (let index = 0; index < positions.count; index += 1) {
      const point = new Vector3(
        positions.getX(index),
        positions.getY(index),
        positions.getZ(index),
      );
      const deflected = point.clone().applyQuaternion(rotation);
      const distance = Math.hypot(point.x, point.y);
      expect(deflected.distanceTo(point)).toBeCloseTo(
        2 * distance * Math.sin(delta / 2),
        12,
      );
      const rise = deflected.y - point.y;
      lowest = Math.min(lowest, rise);
      highest = Math.max(highest, rise);
      mostAftToHinge = Math.max(mostAftToHinge, -point.x);
    }
    // Rotating about that line turns the whole surface down: only the section's own thickness at
    // the hinge can lift, by the small cosine it loses.
    expect(highest).toBeLessThan(1e-5);
    // The surface reaches one flap chord aft of the hinge, and at the landing stop its trailing
    // edge is 40 mm lower — the declared throw, drawn.
    expect(mostAftToHinge).toBeCloseTo(flaps.chord + 0.001, 6);
    expect(-lowest).toBeGreaterThan(0.039);
    expect(-lowest).toBeLessThan(0.041);
  });
});

/**
 * The three shape properties `L13`'s refit must not trade away, asserted on the built parts.
 *
 * A millimetre of silhouette error can be bought with a wrong shape — a roof lowered until it is
 * no longer the wing's seat, a fin whose height is its bounding box rather than its depth above its
 * own skin, a rudder whose trailing edge is moved off the station the published 1.136 m fixes. Each
 * one is measured here on the geometry, not read back off the profile that produced it.
 */
describe('the refitted Cub keeps the shapes the drawing demands', () => {
  const cub = airframeDimensions(PA18);

  it('keeps a flat roof over the wing\'s seat, and the drawing\'s wing top on it', () => {
    const { cabin, wing } = cub;
    // The flat crown is the wing's seat: its rear is the wing's trailing edge, so the seat and the
    // wing end together instead of the cabin running on under a shorter wing.
    expect(cabin.roofRearX).toBeCloseTo(wing.leadingEdgeX - wing.rootChord, 9);
    // Level, station by station: every station the greenhouse is lofted through between those two
    // ends tops out at exactly the roof's height. A dome or a slope here would put the wing's
    // underside off its seat, which is the defect the first Cub had (a flat top over nothing).
    const plate = pointsOf(cabinGeometry(cub));
    // A float32 position attribute, so a station matches its dimension to a few 1e-8 m (`L10`).
    const stations = [...new Set(plate.map((point) => point.x.toFixed(9)))]
      .map(Number)
      .filter((x) => x <= cabin.roofFrontX + 1e-6 && x >= cabin.roofRearX - 1e-6);
    expect(stations.length).toBeGreaterThanOrEqual(2);
    for (const x of stations) {
      const top = Math.max(...plate.filter((point) => Math.abs(point.x - x) < 1e-6).map((p) => p.y));
      expect(top).toBeCloseTo(cabin.roofY, 6);
    }
    // The wing's lowest skin *is* that level, and its top is the drawing's own line: 0.1416 m above
    // the thrust line at its thickest, the peak `L12` measured on the three-view.
    expect(bounds(wingGeometry(cub)).min.y).toBeCloseTo(cabin.roofY, 6);
    expect(bounds(wingGeometry(cub)).max.y).toBeCloseTo(0.142, 3);
    expect(cub.wing.thickness).toBeCloseTo(0.0148, 4);
  });

  it('stands the fin the traced height above its own skin, not a bounding box', () => {
    const fin = cub.fin;
    const depth = Math.max(
      ...pointsOf(finGeometry(cub)).map((point) => point.y - fuselageTopAt(cub, point.x)),
    );
    // 0.1534 m: the height the owner's three-view gives (`L14`), against the 0.2212 m the DWG's box
    // fill needed — the difference the owner saw by eye.
    expect(fin.height).toBeCloseTo(0.1534, 4);
    expect(depth).toBeCloseTo(fin.height, 4);
  });

  it('leaves the rudder\'s trailing edge at the published tail station', () => {
    const fin = cub.fin;
    // The aft-most point of the whole model is the rudder's trailing edge at its base, which is the
    // station the published length fixes: the rake above it sweeps forward, so no height adds a
    // millimetre of length.
    const outlines = [...finOutline(cub), ...rudderOutline(cub)];
    expect(Math.min(...outlines.map((point) => point.x))).toBeCloseTo(cub.tailX, 9);
    expect(cub.noseX - Math.min(...outlines.map((point) => point.x))).toBeCloseTo(
      PA18.geometry.overallLength,
      9,
    );
    expect(Math.min(...rudderOutline(cub).map((point) => point.x))).toBeCloseTo(cub.tailX, 9);
    // The built rudder's own vertices reach it too, back in the airframe's axes.
    const part = rudderGeometry(cub);
    const positions = part.geometry.getAttribute('position');
    let mostAft = Infinity;
    for (let index = 0; index < positions.count; index += 1) {
      const point = new Vector3(
        positions.getX(index),
        positions.getY(index),
        positions.getZ(index),
      )
        .applyQuaternion(part.orientation)
        .add(part.origin);
      mostAft = Math.min(mostAft, point.x);
    }
    expect(mostAft).toBeCloseTo(cub.tailX, 4);
    // And the fin's own trailing edge is the rake, not a mid-height bow: it moves forward with
    // every step up, so the tailpost's station belongs to the base alone.
    expect(finTrailingEdgeAt(fin, 0)).toBeCloseTo(cub.tailX, 9);
    expect(finTrailingEdgeAt(fin, 0.25)).toBeGreaterThan(finTrailingEdgeAt(fin, 0));
    expect(finTrailingEdgeAt(fin, 0.75)).toBeGreaterThan(finTrailingEdgeAt(fin, 0.5));
    expect(finTrailingEdgeAt(fin, 1)).toBeGreaterThan(cub.tailX + 0.002);
  });

  it('ends the stabiliser at the station the three-view draws, short of the rudder', () => {
    const tail = cub.tailplane;
    const trailing = tail.leadingEdgeX - tail.rootChord;
    // The drawing's stabiliser stops 1.0721 m aft of the nose on its own 1.0988 m aircraft; carried
    // onto the published 1.136 m that is 1.1084 m, which is the station the mesh now uses.
    expect(cub.noseX - trailing).toBeCloseTo(1.1084, 3);
    expect(1.136 - 1.0721 * (1.136 / 1.0988)).toBeCloseTo(0.0276, 3);
    // So it is 27.6 mm short of the tailpost instead of flush with the rudder's trailing edge, and
    // its own trailing edge is the drawing's — the elevator ends there with it.
    expect(Math.abs(cub.tailX - trailing)).toBeCloseTo(0.0276, 4);
    expect(bounds(tailplaneGeometry(cub)).min.x).toBeCloseTo(trailing, 4);
  });
});


/**
 * The finishing pass: crease-angle normals, and the chamfers that keep a hard intersection from
 * reading as a knife edge at 2 m.
 *
 * `odd/tasks/realism-pass.md` T3 replaces the flat per-face normals every surface used to carry
 * with explicit ones: welded by position, averaged over the faces that reach a corner through
 * smoothed edges, and split where the surface creases. This block tests the **rule**, not the
 * numbers `tools/fit/quality.ts` pins: an edge below the declared crease angle renders one normal on
 * both sides (a smoothed edge reads exactly 0°, not "nearly"), and an edge above it renders two.
 *
 * The chamfers are measured where they are: the trailing edge is a land of `CHAMFER_WIDTH_M` at the
 * station the knife point stood at, and the wing's tip cap is pulled in by the same width, so the
 * span the published wingspan pins does not move.
 */
describe('the crease-angle finishing pass and its chamfers', () => {
  const ranger = airframeDimensions(AIRCRAFT);
  const cub = airframeDimensions(PA18);

  /** A soup's welded corner ids, its corner normals and its face normals, in one walk. */
  function cornerTable(geometry: BufferGeometry): {
    readonly count: number;
    readonly welded: Int32Array;
    readonly cornerNormal: Float64Array;
    readonly faceNormal: Float64Array;
  } {
    const position = geometry.getAttribute('position');
    const normal = geometry.getAttribute('normal');
    const count = position.count;
    const welded = new Int32Array(count);
    const ids = new Map<string, number>();
    for (let corner = 0; corner < count; corner += 1) {
      const key = `${Math.round(position.getX(corner) / 1e-6)}:${Math.round(
        position.getY(corner) / 1e-6,
      )}:${Math.round(position.getZ(corner) / 1e-6)}`;
      let id = ids.get(key);
      if (id === undefined) {
        id = ids.size;
        ids.set(key, id);
      }
      welded[corner] = id;
    }
    const cornerNormal = new Float64Array(count * 3);
    const faceNormal = new Float64Array(count);
    for (let triangle = 0; triangle < count / 3; triangle += 1) {
      const a = triangle * 3;
      const ax = position.getX(a);
      const ay = position.getY(a);
      const az = position.getZ(a);
      const ux = position.getX(a + 1) - ax;
      const uy = position.getY(a + 1) - ay;
      const uz = position.getZ(a + 1) - az;
      const vx = position.getX(a + 2) - ax;
      const vy = position.getY(a + 2) - ay;
      const vz = position.getZ(a + 2) - az;
      let nx = uy * vz - uz * vy;
      let ny = uz * vx - ux * vz;
      let nz = ux * vy - uy * vx;
      const length = Math.hypot(nx, ny, nz) || 1;
      nx /= length;
      ny /= length;
      nz /= length;
      faceNormal[a] = nx;
      faceNormal[a + 1] = ny;
      faceNormal[a + 2] = nz;
      for (let one = 0; one < 3; one += 1) {
        let cx = normal.getX(a + one);
        let cy = normal.getY(a + one);
        let cz = normal.getZ(a + one);
        const norm = Math.hypot(cx, cy, cz) || 1;
        cx /= norm;
        cy /= norm;
        cz /= norm;
        cornerNormal[(a + one) * 3] = cx;
        cornerNormal[(a + one) * 3 + 1] = cy;
        cornerNormal[(a + one) * 3 + 2] = cz;
      }
    }
    return { count, welded, cornerNormal, faceNormal };
  }

  /** The angle in degrees between two unit triples, clamped against rounding. */
  function angleBetween(a: readonly number[], b: readonly number[]): number {
    const dot = (a[0] as number) * (b[0] as number) + (a[1] as number) * (b[1] as number) + (a[2] as number) * (b[2] as number);
    return (Math.acos(Math.max(-1, Math.min(1, dot))) * 180) / Math.PI;
  }

  /** One face's rendered normal on the edge between two of its corners. */
  function edgeNormal(table: ReturnType<typeof cornerTable>, face: number, u: number, v: number): number[] {
    const cornerOf = (vertex: number): number => {
      for (let one = 0; one < 3; one += 1) {
        if ((table.welded[face * 3 + one] as number) === vertex) {
          return face * 3 + one;
        }
      }
      return face * 3;
    };
    const a = cornerOf(u) * 3;
    const b = cornerOf(v) * 3;
    const nx = (table.cornerNormal[a] as number) + (table.cornerNormal[b] as number);
    const ny = (table.cornerNormal[a + 1] as number) + (table.cornerNormal[b + 1] as number);
    const nz = (table.cornerNormal[a + 2] as number) + (table.cornerNormal[b + 2] as number);
    const length = Math.hypot(nx, ny, nz) || 1;
    return [nx / length, ny / length, nz / length];
  }

  const parts: readonly (readonly [string, BufferGeometry])[] = [
    ['fuselage', fuselageGeometry(ranger)],
    ['wing', wingGeometry(ranger)],
    ['tailplane', tailplaneGeometry(ranger)],
    ['fin', finGeometry(ranger)],
    ['rudder', rudderGeometry(ranger).geometry],
    ['cabin', cabinGeometry(ranger)],
    ['canopy', canopyGeometry(ranger)],
    ['canopyFrame', canopyFrameGeometry(ranger)],
    ['aileron', aileronGeometry(ranger, 1).geometry],
    ['cub fuselage', fuselageGeometry(cub)],
    ['cub wing', wingGeometry(cub)],
    ['cub tailplane', tailplaneGeometry(cub)],
    ['cub fin', finGeometry(cub)],
  ];

  it('writes explicit normals and splits exactly at the declared crease angle', () => {
    for (const [name, geometry] of parts) {
      expect(geometry.getIndex(), `${name} is a corner soup once finished`).toBeNull();
      const normal = geometry.getAttribute('normal');
      expect(normal, `${name} carries explicit normals`).toBeDefined();
      expect(normal.count, `${name} has one normal per corner`).toBe(
        geometry.getAttribute('position').count,
      );

      const table = cornerTable(geometry);
      const triangles = table.count / 3;
      // How many faces claim each edge, so a non-manifold edge can be left alone: the pass calls it
      // a crease because there is no single neighbour to average with, and a pair test would be
      // asking it a question it deliberately does not answer.
      const claimants = new Map<number, number>();
      const first = new Map<number, number>();
      const key = (u: number, v: number): number => (u < v ? u * triangles + v : v * triangles + u);
      const edges: { u: number; v: number; from: number; to: number }[] = [];
      for (let triangle = 0; triangle < triangles; triangle += 1) {
        const a = table.welded[triangle * 3] as number;
        const b = table.welded[triangle * 3 + 1] as number;
        const c = table.welded[triangle * 3 + 2] as number;
        for (const [u, v] of [[a, b], [b, c], [c, a]] as [number, number][]) {
          // A sliver whose two corners welded together claims its third edge twice; that is a
          // degenerate face, not an adjacency, and the pass treats it as one.
          if (u === v) {
            continue;
          }
          const edge = key(u, v);
          claimants.set(edge, (claimants.get(edge) ?? 0) + 1);
          const from = first.get(edge);
          if (from === undefined) {
            first.set(edge, triangle);
          } else if (from >= 0) {
            edges.push({ u, v, from, to: triangle });
            first.set(edge, -1);
          }
        }
      }

      let smooth = 0;
      let split = 0;
      for (const edge of edges) {
        if (claimants.get(key(edge.u, edge.v)) !== 2 || edge.from === edge.to) {
          continue;
        }
        const dihedral = angleBetween(
          [table.faceNormal[edge.from * 3] as number, table.faceNormal[edge.from * 3 + 1] as number, table.faceNormal[edge.from * 3 + 2] as number],
          [table.faceNormal[edge.to * 3] as number, table.faceNormal[edge.to * 3 + 1] as number, table.faceNormal[edge.to * 3 + 2] as number],
        );
        const rendered = angleBetween(
          edgeNormal(table, edge.from, edge.u, edge.v),
          edgeNormal(table, edge.to, edge.u, edge.v),
        );
        // A degree of clearance either side of the threshold, so the assertion never rides on the
        // exact boundary the pass compares against.
        if (dihedral < AIRFRAME_CREASE_ANGLE_DEG - 1) {
          // Smoothed: **exactly** one normal at the shared ends, so the picture has no step here. The
          // tolerance is a thousandth of a degree and not zero because `acos` of a dot that is 1 to
          // within float64 noise already returns a few microdegrees; the metric's own floor is 0.5°,
          // five hundred times coarser than this.
          expect(rendered, `${name}: smoothed edge`).toBeLessThan(1e-3);
          smooth += 1;
        } else if (dihedral > AIRFRAME_CREASE_ANGLE_DEG + 1) {
          // A crease: the two sides keep their own normals.
          expect(rendered, `${name}: creased edge`).toBeGreaterThan(1e-9);
          split += 1;
        }
      }
      // Both halves of the rule are exercised: a pass that smoothed everything would leave no
      // creases, and one that split everything would leave no smooth edges. The glazing is the one
      // surface with no corner sharper than the threshold — it is a pane bent over the crown, and
      // `canopy` reading zero creases is the shape, not a hole in the pass.
      expect(smooth + split, `${name} was measured`).toBeGreaterThan(0);
      expect(smooth, `${name} has smoothed edges`).toBeGreaterThan(0);
      // The glazing and its frame are the two surfaces with no corner sharper than the threshold:
      // a pane bent over the crown, and three 4.8 mm staves standing 0.4 mm proud of it.
      if (name !== 'canopy' && name !== 'canopyFrame') {
        expect(split, `${name} has creased edges`).toBeGreaterThan(0);
      }
    }
  });

  it('blunts a panel\'s trailing edge into a land of the declared chamfer', () => {
    /** The y thickness of the panel's own aft-most edge: a land if it is a face, zero if a knife. */
    const landThickness = (geometry: BufferGeometry): number => {
      const position = geometry.getAttribute('position');
      const xs: number[] = [];
      const ys: number[] = [];
      for (let index = 0; index < position.count; index += 1) {
        xs.push(position.getX(index));
        ys.push(position.getY(index));
      }
      // The last weld tolerance is a micrometre; a float32 position is a few hundredths of that.
      const aft = Math.min(...xs);
      const land = ys.filter((_y, index) => (xs[index] as number) <= aft + 1e-6);
      expect(land.length).toBeGreaterThanOrEqual(2);
      return Math.max(...land) - Math.min(...land);
    };
    // The wing is a rectangle in plan, so every station's trailing edge is the same section and the
    // land is the full declared width — and it stands where the knife point stood, so the planform
    // the silhouette measures is the same outline.
    for (const dimensions of [ranger, cub]) {
      const geometry = wingGeometry(dimensions);
      expect(landThickness(geometry)).toBeCloseTo(CHAMFER_WIDTH_M, 5);
      const aft = Math.min(
        ...[...Array(geometry.getAttribute('position').count).keys()].map((index) =>
          geometry.getAttribute('position').getX(index),
        ),
      );
      const planform = panelPlanformAt(dimensions.wing, 0);
      expect(aft).toBeCloseTo(planform.leadingX - planform.chord, 6);
    }
    // The tailplane's aft-most drawn station is the outboard full-chord one — its inner stations are
    // cut at the elevator's bay — and its section is thinner there, so the land tapers with it. It
    // is a face on both aircraft and never the zero of a knife edge.
    for (const dimensions of [ranger, cub]) {
      const thickness = landThickness(tailplaneGeometry(dimensions));
      expect(thickness).toBeGreaterThan(0.0001);
      expect(thickness).toBeLessThanOrEqual(CHAMFER_WIDTH_M + 1e-9);
    }
  });

  it('chamfers the wing tip by the declared width without moving the span', () => {
    for (const dimensions of [ranger, cub]) {
      const wing = dimensions.wing;
      const geometry = wingGeometry(dimensions);
      const position = geometry.getAttribute('position');
      let capMinX = Number.POSITIVE_INFINITY;
      let capMaxX = Number.NEGATIVE_INFINITY;
      let span = 0;
      let capCorners = 0;
      for (let index = 0; index < position.count; index += 1) {
        const z = Math.abs(position.getZ(index));
        span = Math.max(span, z);
        // A float32 position is a few hundredths of a micrometre out at this radius.
        if (Math.abs(z - wing.span / 2) < 1e-5) {
          capCorners += 1;
          capMinX = Math.min(capMinX, position.getX(index));
          capMaxX = Math.max(capMaxX, position.getX(index));
        }
      }
      // The cap is the inset ring the band meets, and it is a real face rather than a single point.
      expect(capCorners).toBeGreaterThan(3);
      // The tip section is the profile's chord minus the chamfer at each edge...
      expect(capMaxX - capMinX).toBeCloseTo(
        panelChordAt(wing, wing.span / 2) - 2 * CHAMFER_WIDTH_M,
        5,
      );
      // ...and the span is untouched: the cap sits at the published station.
      expect(span).toBeCloseTo(wing.span / 2, 6);
    }
  });
});
