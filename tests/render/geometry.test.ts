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

import { Box3, type BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';

import { validateAircraft, type Aircraft } from '../../src/core/aircraft';
import { AIRCRAFT } from '../../src/app/flight';
import {
  airframeDimensions,
  canopyGeometry,
  finGeometry,
  fuselageGeometry,
  gearLegGeometry,
  propellerDiscGeometry,
  propellerGeometry,
  tailplaneGeometry,
  wheelGeometry,
  wingGeometry,
  CABIN_RISE_TO_FUSELAGE_DEPTH,
  CABIN_WIDTH_TO_FUSELAGE_WIDTH,
  FUSELAGE_HEIGHT_TO_WINGSPAN,
  FUSELAGE_WIDTH_TO_WINGSPAN,
  WHEEL_SEGMENTS,
  WING_CHORD_TO_SPAN,
  WING_THICKNESS_TO_CHORD,
} from '../../src/render/geometry';

const RAW = readFileSync(
  new URL('../../src/data/aircraft/ranger-v2-1220.json', import.meta.url),
  'utf8',
);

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

  it('takes the three gear stations, the track and the wheel radius', () => {
    expect(dimensions.gear.noseStationX).toBe(AIRCRAFT.gear.noseWheelArmAheadOfCg);
    expect(dimensions.gear.mainStationX).toBe(-AIRCRAFT.gear.mainWheelArmBehindCg);
    expect(dimensions.gear.halfTrack).toBe(AIRCRAFT.gear.halfTrack);
    expect(dimensions.gear.track).toBe(2 * AIRCRAFT.gear.halfTrack);
    expect(dimensions.gear.wheelRadius).toBe(AIRCRAFT.gear.wheelRadius);
    expect(dimensions.gear.axleY).toBe(-AIRCRAFT.gear.axleHeightBelowCg);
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
