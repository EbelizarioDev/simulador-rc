/**
 * The assembled aircraft mesh: what the viewer actually hangs in the scene.
 *
 * Slice 1 pinned that the model *is* the airframe: the parts a pilot would name,
 * the wheels on the contact geometry the core derives, the CG at the height that
 * leaves all three tyres on the strip, and the attitude taken from the core's
 * state and from nothing else. The owner's verdict on that model was that it read
 * as something *like* an aeroplane, not as his Ranger (S1 of
 * `odd/tasks/airframe-fidelity.md`), so this file also pins what makes the airframe
 * recognisable — ailerons, elevator, rudder, struts, the sprung nose leg, the
 * navigation lights, three pneumatic tyres with hubs — and that every published
 * dimension drives the result.
 *
 * What no test here can judge is the visual reading itself: whether the silhouette
 * looks like a Cessna-shaped high-wing trainer is the owner's call in the browser
 * (`odd/tasks/airframe-fidelity.md` T5). Every check below is a structural stand-in
 * for it: the part exists, it is where the axes say, and it comes from the data.
 */

import { readdirSync, readFileSync } from 'node:fs';

import { Box3, Color, Vector3, type Mesh, type MeshStandardMaterial } from 'three';
import { describe, expect, it } from 'vitest';

import { AIRCRAFT, stripState } from '../../src/app/flight';
import { Pilot } from '../../src/app/input';
import {
  FLAP_SETTINGS,
  flapDeflectionRad,
  flapSettingPosition,
  validateAircraft,
  flownDeflectionRad,
  type Aircraft,
} from '../../src/core/aircraft';
import { NEUTRAL_CONTROLS, type ControlInputs } from '../../src/core/forces';
import {
  FORWARD,
  RIGHT,
  quatFromAxisAngle,
  quatMultiply,
  rotateBodyToWorld,
  vec3,
} from '../../src/core/frames';
import { restHeight, restingPitchRad, steerAngle } from '../../src/core/ground';
import { initialState } from '../../src/core/simulation';
import { buildAirframe, propellerRevolutionsPerSecond, type AirframePartName } from '../../src/render/airframe';
import { AIRFRAME_TEXTURE_FILES, airframeTextureRasters } from '../../src/render/airframe';
import { artFiles, provenanceSidecar } from '../../tools/art/generate';
import { uvFamilyForPart } from '../../src/render/geometry';
import { aircraftById } from '../../src/data/aircraft/registry';
import {
  airframeDimensions,
  finLeadingEdgeAt,
  finTrailingEdgeAt,
  fuselageClearance,
  fuselageRingPoints,
  fuselageSectionRadii,
  fuselageShapeAt,
  fuselageTopAt,
  CABIN_CORNER_TO_HALF_WIDTH,
  CABIN_LAYOUT,
  CABIN_LAYOUTS,
  CABIN_RISE_TO_FUSELAGE_DEPTH,
  CABIN_WIDTH_TO_FUSELAGE_WIDTH,
  CANOPY_FRONT_TO_LENGTH,
  CHECKER_SPAN_TO_TIP_CHORD,
  FUSELAGE_HEIGHT_TO_WINGSPAN,
  FUSELAGE_SECTION_SAMPLES,
  FUSELAGE_WIDTH_TO_WINGSPAN,
  SECTION_BELLY_CENTRE,
  SECTION_RIGHT_SLAB_BOTTOM,
  SECTION_RIGHT_SLAB_MIDDLE,
  SECTION_RIGHT_SLAB_TOP,
  SECTION_ROOF_CENTRE,
  SECTION_PROUD_FACTOR,
  SECTION_ROOF_RIGHT,
  TIP_CORNER_TO_TIP_CHORD,
  WING_CHORD_TO_SPAN,
  panelChordAt,
  panelPlanformAt,
  WING_DIHEDRAL_RAD,
  WHEEL_HUB_RADIUS_TO_RADIUS,
} from '../../src/render/geometry';
import { attitudeToThree, nedToThree } from '../../src/render/frame';

const DIMENSIONS = airframeDimensions(AIRCRAFT);

/** The owner's second airframe: the taildragger whose gear the tricycle's names cannot describe. */
const PA18 = aircraftById('pa18-super-cub-1700').aircraft;

/**
 * The cabin/wing station table the geometry builds, and the station arithmetic that reads it.
 *
 * Every station below is asserted **through this table** instead of against a literal, so that
 * flipping `CABIN_LAYOUT` moves the model and the assertions together rather than turning the
 * suite red. Both tables are real: `spoken` is what the owner described in words over several
 * rounds, `reference` is what the factory lateral photograph measures, and the owner has ruled
 * for the photograph ("hazlo como en la foto entonces"). His latest correction moves the wing's
 * leading edge onto the roof's *front* station in both tables — the windshield's end — and shrinks
 * the reference cabin so a small part of the wing flies over the rear ramp. The numbers are in
 * L21 of `odd/tasks/airframe-fidelity.md`.
 */
const LAYOUT = CABIN_LAYOUTS[CABIN_LAYOUT];

/** A station's fraction of the visible length, measured aft from the spinner. */
function stationFraction(x: number): number {
  return (DIMENSIONS.noseX - x) / DIMENSIONS.length;
}

/**
 * The roof's rear station as a fraction of the visible length.
 *
 * The table states it, except where the roof is *coupled to the wing's chord*: then the roof's
 * length is the chord, so its rear follows from the roof's front plus the chord, and the spoken
 * table's 0.5116 is the rounded record of that (0.51165 built). Under the reference layout the
 * roof is the table's own 0.08 L, so its rear is the table's 0.3800.
 */
function roofRearFraction(): number {
  // The Ranger's two layouts both declare a `roofRear`; the key is optional because the Cub's
  // profile resolves its roof's rear to the wing's trailing edge instead (`L13`).
  return LAYOUT.roofIsChord
    ? LAYOUT.roofFront + DIMENSIONS.wing.rootChord / DIMENSIONS.length
    : (LAYOUT.roofRear ?? NaN);
}

const RAW = readFileSync(
  new URL('../../src/data/aircraft/ranger-v2-1220.json', import.meta.url),
  'utf8',
);

/** The same data file with two numbers moved, to prove the mesh follows. */
function variant(patch: {
  geometry?: Record<string, number>;
  gear?: Record<string, number>;
  prop?: Record<string, number>;
}): Aircraft {
  const raw = JSON.parse(RAW) as {
    geometry: Record<string, number>;
    gear: Record<string, number>;
    prop: Record<string, number>;
  };
  return validateAircraft({
    ...raw,
    geometry: { ...raw.geometry, ...patch.geometry },
    gear: { ...raw.gear, ...patch.gear },
    prop: { ...raw.prop, ...patch.prop },
  });
}

const STICK: ControlInputs = { ...NEUTRAL_CONTROLS, throttle: 0 };

/** The glazing's lower edge, which the cabin's own dimensions state. */
function canopySill(dimensions: typeof DIMENSIONS): number {
  return dimensions.cabin.sillY;
}

/** A part's own geometry box, in the airframe's local axes. */
function localBox(mesh: Mesh): Box3 {
  mesh.updateMatrix();
  const geometry = mesh.geometry;
  geometry.computeBoundingBox();
  return geometry.boundingBox?.clone() ?? new Box3();
}

/** A part's box in the assembled model's axes, placement included. */
function modelBox(mesh: Mesh): Box3 {
  mesh.updateWorldMatrix(true, false);
  return localBox(mesh).applyMatrix4(mesh.matrixWorld);
}

/**
 * The box of the model's **vertices**, in the assembled axes.
 *
 * `Box3.setFromObject` transforms each geometry's cached box, so a child rotated
 * inside its pivot — the rudder on its raked hinge, the ailerons on theirs — reports
 * a box up to a few centimetres larger than the surface the renderer draws. What a
 * test about the model's length should measure is the vertices.
 */
function verticesBox(group: { traverse(callback: (object: unknown) => void): void }): Box3 {
  const box = new Box3();
  group.traverse((object) => {
    const mesh = object as Mesh;
    if (mesh.geometry === undefined) {
      return;
    }
    mesh.updateWorldMatrix(true, false);
    const attribute = mesh.geometry.getAttribute('position');
    const point = new Vector3();
    for (let index = 0; index < attribute.count; index += 1) {
      point.set(attribute.getX(index), attribute.getY(index), attribute.getZ(index));
      box.expandByPoint(point.applyMatrix4(mesh.matrixWorld));
    }
  });
  return box;
}

/**
 * A vector in three's local axes as the core's body axes: X forward, Y right,
 * Z down (`src/core/units.ts`). The mapping is `frame.ts`'s `(x, -Z, Y)` inverted,
 * so a test can state the axis placement in the frame the physics uses.
 */
function bodyAxes(v: Vector3): { x: number; y: number; z: number } {
  return { x: v.x, y: v.z, z: -v.y };
}

describe('the airframe reads as the owner\'s Ranger, part by part', () => {
  const model = buildAirframe(AIRCRAFT);

  it('has every part a Ranger V2 pilot would name', () => {
    const expected: AirframePartName[] = [
      'fuselage',
      'wing',
      'canopy',
      'aileronLeft',
      'aileronRight',
      'wingStruts',
      'tailplane',
      'elevator',
      'fin',
      'rudder',
      'mainGear',
      'wingTipCheckers',
      'panelLines',
      'externalHardware',
      'fuselageStripe',
      'canopyFrame',
      'propellerTips',
      'navLightLeft',
      'navLightRight',
      'navLightTail',
      'propellerDisc',
    ];
    for (const name of expected) {
      expect(model.parts[name], `${name} is missing`).toBeDefined();
      expect(model.group.getObjectByName(name)).toBe(model.parts[name]);
    }
  });

  it('carries three pneumatic tyres with a visible hub each, and a sprung nose leg', () => {
    for (const wheel of ['mainLeft', 'mainRight'] as const) {
      expect(model.group.getObjectByName(`wheel-${wheel}`)).toBe(model.wheels[wheel]);
      expect(model.wheelHubs[wheel]).toBeDefined();
      // A hub is a child of its tyre, so it turns with it without a second path.
      expect(model.wheels[wheel].children).toContain(model.wheelHubs[wheel]);
    }
    // The third wheel is the one the layout names: the tricycle's nose wheel.
    expect(model.thirdWheelId).toBe('nose');
    expect(model.group.getObjectByName('wheel-nose')).toBe(model.thirdWheel);
    expect(model.thirdWheel.children).toContain(model.thirdWheelHub);
    // The nose leg steers: the leg and its wheel are one assembly on a pivot.
    expect(model.steer.name).toBe('noseSteer');
    expect(model.steer.children.length).toBeGreaterThanOrEqual(2);
  });

  it('shares the geometry of the parts that repeat instead of copying it', () => {
    // Three tyres, three hubs, three lights: one geometry each, five draw calls
    // saved rather than five copies of the same vertices (S5).
    expect(model.wheels.mainLeft.geometry).toBe(model.wheels.mainRight.geometry);
    expect(model.wheels.mainLeft.geometry).toBe(model.thirdWheel.geometry);
    expect(model.wheelHubs.mainLeft.geometry).toBe(model.thirdWheelHub.geometry);
    expect(model.parts.navLightLeft.geometry).toBe(model.parts.navLightTail.geometry);

    // Both main legs are one merged mesh, and both struts are one merged mesh: the
    // repetition is a mesh each, not a part each.
    const gear = localBox(model.parts.mainGear);
    expect(gear.max.z).toBeGreaterThan(AIRCRAFT.gear.halfTrack);
    expect(gear.min.z).toBeLessThan(-AIRCRAFT.gear.halfTrack);
    const struts = localBox(model.parts.wingStruts);
    expect(struts.max.z).toBeGreaterThan(0.2);
    expect(struts.min.z).toBeLessThan(-0.2);
  });

  it('paints the airframe from its generated image assets, and nowhere else', () => {
    const painted = new Set([
      'fuselage',
      'cabin',
      'wing',
      'tailplane',
      'fin',
      'trim',
      'aileronLeft',
      'aileronRight',
      'elevator',
      'rudder',
    ]);
    let materials = 0;
    let paintedParts = 0;
    model.group.traverse((object) => {
      const mesh = object as Mesh;
      if (mesh.material === undefined) {
        return;
      }
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        const standard = material as MeshStandardMaterial;
        materials += 1;
        // The airframe's exemption is for the livery atlas and the two material maps beside it; a
        // normal map, an environment map or an alpha map would be a second, unmeasured source.
        expect(standard.alphaMap).toBeNull();
        expect(standard.normalMap).toBeNull();
        expect(standard.envMap).toBeNull();
        if (painted.has(mesh.name)) {
          paintedParts += 1;
          expect(standard.map, `${mesh.name} map`).not.toBeNull();
          expect(standard.roughnessMap, `${mesh.name} roughnessMap`).not.toBeNull();
          // `L10` shipped a bump map beside the paint. T5 drops it from the materials with a number:
          // the bump is authored at 1 024 texels over the same uv space as the 2 048 atlas, so a
          // bump texel is ~1.5 mm on the hull, while S2's 2 m condition is 1.8 mm to the pixel —
          // the relief it carries is sub-pixel where the owner judges the finish, and the same
          // texels are already dark in the livery and dull in the roughness map. It is the
          // 4 194 304 bytes the texture budget is brought down by; the authored raster stays on
          // disk, versioned and reproducible, for a round that measures it.
          expect(standard.bumpMap, `${mesh.name} bumpMap`).toBeNull();
          expect(standard.roughness).toBeGreaterThan(0.5);
          const image = standard.map?.image as { data?: Uint8Array } | undefined;
          expect(image?.data, `${mesh.name} map pixels`).toBeDefined();
        } else {
          // The propeller disc, the nav lights, the tyres, the hubs, the hardware and the checker
          // block keep their flat colours: T4 did not turn every surface into a texture.
          expect(standard.map, `${mesh.name} map`).toBeNull();
        }
      }
    });
    expect(materials).toBeGreaterThan(8);
    expect(paintedParts).toBeGreaterThan(5);

    // The boundary, in source: the airframe may load a file, what it must never do is make an image
    // at runtime or fetch one from outside the repository. `\.load(` is not itself forbidden here —
    // it is the airframe's own `TextureLoader` — only the data URL, element, canvas and CDN forms.
    const airframeSource = readFileSync(
      new URL('../../src/render/airframe.ts', import.meta.url),
      'utf8',
    );
    expect(airframeSource).toMatch(/TextureLoader/);
    expect(airframeSource).toMatch(/\.\.\/assets\/airframe\//);
    for (const file of ['airframe.ts', 'geometry.ts', 'viewer.ts'] as const) {
      const source = readFileSync(new URL(`../../src/render/${file}`, import.meta.url), 'utf8');
      expect(source, file).not.toMatch(/data:image|CanvasTexture|toDataURL|https?:\/\//);
    }
  });

  it('gives every mounted surface a uv from its declared projection', () => {
    let meshes = 0;
    model.group.traverse((object) => {
      const mesh = object as Mesh;
      if (mesh.geometry === undefined) {
        return;
      }
      meshes += 1;
      expect(mesh.geometry.getAttribute('uv'), `${mesh.name} uv`).toBeDefined();
      // The family is declared for every part the builders name; `side` is the small hardware's own
      // frame, not a fallback that swallowed an unnamed part.
      expect(['hull', 'panel', 'plate', 'side', 'wheel', 'lens', 'front']).toContain(
        uvFamilyForPart(mesh.name),
      );
    });
    expect(meshes).toBeGreaterThan(20);
  });

  it('generates the same bytes every time, and the committed assets are those bytes', () => {
    const first = artFiles();
    const second = artFiles();
    expect(first.length).toBe(6);
    expect(second.map((file) => file.file)).toEqual(first.map((file) => file.file));
    for (let index = 0; index < first.length; index += 1) {
      const one = first[index] as (typeof first)[number];
      const again = second[index] as (typeof first)[number];
      // Same input, identical bytes: the generator has no clock, no `Math.random` and no third-party
      // encoder, so a re-run is a byte comparison and not a diff.
      expect(again.png.equals(one.png), `${one.file} is reproducible`).toBe(true);
      const committed = readFileSync(
        new URL(`../../src/assets/airframe/${one.file}`, import.meta.url),
      );
      expect(committed.equals(one.png), `${one.file} matches its committed bytes`).toBe(true);
    }
  }, 60_000);

  it('paints a livery, a roughness map and a bump map for each airframe', () => {
    for (const aircraft of [AIRCRAFT, PA18]) {
      const profile = airframeDimensions(aircraft).profile;
      const rasters = airframeTextureRasters(profile);
      expect(rasters.map((raster) => raster.kind)).toEqual(['livery', 'roughness', 'bump']);
      expect(rasters[0]?.width).toBe(2048);
      expect(rasters[1]?.width).toBe(1024);
      expect(rasters[2]?.width).toBe(1024);
      for (const raster of rasters) {
        expect(raster.data.length).toBe(raster.width * raster.height * 3);
        // A painted map, not a flat fill: the grain, the seams and the lettering all land in it.
        const values = new Set<number>();
        for (let index = 0; index < raster.data.length; index += 997) {
          values.add(raster.data[index] as number);
        }
        expect(values.size, `${profile.label} ${raster.kind} is painted`).toBeGreaterThan(4);
      }
    }
  });

  it('gives every asset a provenance sidecar and keeps the directory to images only', () => {
    const directory = new URL('../../src/assets/airframe/', import.meta.url);
    const files = artFiles();
    const expected = files.flatMap((file) => [file.file, `${file.file}.provenance.md`]).sort();
    expect(readdirSync(directory).sort()).toEqual(expected);
    // Every image named in the table is one of the generated files and nothing else is in the
    // directory: no mesh, no data URL, no external reference.
    const generated = new Set(files.map((file) => file.file));
    for (const file of Object.values(AIRFRAME_TEXTURE_FILES).flatMap((set) => Object.values(set))) {
      expect(generated.has(file), `${file} is generated`).toBe(true);
    }
    for (const file of files) {
      const sidecar = readFileSync(new URL(`${file.file}.provenance.md`, directory), 'utf8');
      expect(sidecar).toContain('tools/art/generate.ts');
      expect(sidecar).toMatch(/commit: [0-9a-f]{40}/);
      expect(sidecar).toContain('third-party: **none**');
      expect(sidecar).toContain('reproducible: yes');
      // The licence is the owner's ruling, not the deferral ADR 0005 recorded: CC-BY 4.0, with the
      // line a reuser has to cite (`S6` of `odd/tasks/polish-delivery.md`, ADR 0006). The emphasised
      // form is asserted, so a sidecar that says "deferred" or names another licence fails here.
      expect(sidecar, `${file.file} licence`).toMatch(/^- licence: \*\*CC-BY 4\.0\*\*/m);
      expect(sidecar, `${file.file} attribution`).toMatch(
        /^- attribution: "Airframe textures © 2026 EbelizarioDev, CC-BY 4\.0"/m,
      );
      expect(sidecar, `${file.file} licence is settled`).not.toMatch(/deferred/i);
      // And the committed text is the generator's own: the commit each sidecar records is the only
      // thing the generator cannot reproduce, so with that value handed back the two are identical
      // to the byte. A hand-edited sidecar fails here even when every assertion above still holds.
      const commit = /commit: ([0-9a-f]{40})/.exec(sidecar)?.[1] as string;
      expect(provenanceSidecar(file, commit), `${file.file} is the generator's sidecar`).toBe(
        sidecar,
      );
    }
  }, 30_000);
});

describe('the model sits on the airframe axes', () => {
  const model = buildAirframe(AIRCRAFT);
  model.update(stripState(AIRCRAFT), 0, STICK);

  it('puts the nose at +X, the left wing at -Y and the fin up at -Z in body axes', () => {
    const fuselage = modelBox(model.parts.fuselage);
    expect(bodyAxes(fuselage.max).x).toBeGreaterThan(0);
    expect(bodyAxes(fuselage.max).x).toBeCloseTo(DIMENSIONS.noseX, 4);
    expect(bodyAxes(fuselage.min).x).toBeCloseTo(DIMENSIONS.tailX, 4);

    const left = modelBox(model.parts.aileronLeft);
    const right = modelBox(model.parts.aileronRight);
    expect(bodyAxes(left.min).y).toBeLessThan(-0.3);
    expect(bodyAxes(right.max).y).toBeGreaterThan(0.3);
    // The navigation lights are red on the left and green on the right.
    expect(bodyAxes(model.parts.navLightLeft.position).y).toBeLessThan(0);
    expect(bodyAxes(model.parts.navLightRight.position).y).toBeGreaterThan(0);

    const fin = modelBox(model.parts.fin);
    expect(bodyAxes(fin.max).z).toBeLessThan(-DIMENSIONS.fin.height * 0.9);
    expect(bodyAxes(fin.min).z).toBeLessThan(0);
    // The wing is a high wing: its lowest point is still well above the fuselage's
    // centre, which is what puts it on the cabin roof instead of through it.
    const wing = localBox(model.parts.wing);
    expect(wing.min.y).toBeGreaterThan(DIMENSIONS.fuselageHeight * 0.3);
    expect(bodyAxes(wing.min).z).toBeLessThan(0);
  });

  it('is as long as the published overall length, and as wide as the wingspan', () => {
    // The fuselage is the published length; the whole model is longer than that, because the
    // core's nose-wheel station now falls ahead of the visible spinner. Both are stated, and
    // its own test in the layout block gives the numbers.
    const fuselage = verticesBox(model.parts.fuselage);
    expect(fuselage.max.x - fuselage.min.x).toBeCloseTo(AIRCRAFT.geometry.overallLength, 5);
    expect(fuselage.max.x).toBeCloseTo(DIMENSIONS.noseX, 6);
    const box = verticesBox(model.group);
    expect(box.max.z - box.min.z).toBeCloseTo(AIRCRAFT.geometry.wingspan, 5);
    expect(box.max.x - box.min.x).toBeGreaterThan(AIRCRAFT.geometry.overallLength);
  });

  it('draws the tail cap where the core puts the tail hard point (M10 T8, S10)', () => {
    // The point the ground solver and the damage model strike is the drawn tail's own lowest,
    // aft-most point: if the drawing moves, this fails rather than letting the tail sink again.
    const point = AIRCRAFT.tailHardPoint;
    expect(point).toBeDefined();
    const mesh = model.parts.fuselage;
    mesh.updateWorldMatrix(true, false);
    const positions = mesh.geometry.getAttribute('position');
    const vertex = new Vector3();
    let aftMost = Number.POSITIVE_INFINITY;
    const tailCap: { x: number; z: number }[] = [];
    for (let i = 0; i < positions.count; i += 1) {
      vertex.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld);
      const body = bodyAxes(model.group.worldToLocal(vertex.clone()));
      aftMost = Math.min(aftMost, body.x);
      tailCap.push({ x: body.x, z: body.z });
    }
    // The aft-most 5 mm of the fuselage is the tail cap; its lowest vertex is the hard point.
    const lowest = Math.max(...tailCap.filter(({ x }) => x < aftMost + 0.005).map(({ z }) => z));
    expect(point!.offset.x).toBeCloseTo(aftMost, 2);
    expect(Math.abs(point!.offset.z - lowest)).toBeLessThan(0.002);
    // The PA-18 rests its tail on a wheel and declares no hard point.
    expect(PA18.tailHardPoint).toBeUndefined();
  });

  it('puts the three tyres on the strip, on the contact geometry the core derives', () => {
    const box = verticesBox(model.group);
    expect(model.group.position.y).toBeCloseTo(restHeight(AIRCRAFT), 9);
    expect(box.min.y).toBeCloseTo(0, 6);

    // The airframe's own axes, with the model's placement divided out.
    const local = (mesh: Mesh): Vector3 => {
      mesh.updateWorldMatrix(true, false);
      return model.group.worldToLocal(
        new Vector3().setFromMatrixPosition(mesh.matrixWorld),
      );
    };
    const left = local(model.wheels.mainLeft);
    const right = local(model.wheels.mainRight);
    const nose = local(model.thirdWheel);
    expect(Math.abs(left.z - right.z)).toBeCloseTo(2 * AIRCRAFT.gear.halfTrack, 9);
    expect(nose.x - left.x).toBeCloseTo(
      AIRCRAFT.gear.noseWheelArmAheadOfCg + AIRCRAFT.gear.mainWheelArmBehindCg,
      9,
    );
    expect(nose.z).toBeCloseTo(0, 9);
    for (const wheel of [left, right, nose]) {
      expect(wheel.y).toBeCloseTo(-AIRCRAFT.gear.axleHeightBelowCg, 9);
    }
  });

  it('takes its attitude from the state, not from an animation', () => {
    const attitude = quatMultiply(
      quatFromAxisAngle(vec3(0, 1, 0), 0.25),
      quatFromAxisAngle(vec3(1, 0, 0), -0.15),
    );
    model.update(initialState({ position: vec3(3, 4, -12), attitude }), 0, STICK);
    const position = nedToThree(vec3(3, 4, -12));
    expect(model.group.position.toArray()).toEqual([position.x, position.y, position.z]);
    const nose = new Vector3(1, 0, 0).applyQuaternion(model.group.quaternion);
    const expectedNose = nedToThree(rotateBodyToWorld(attitude, FORWARD));
    expect(nose.x).toBeCloseTo(expectedNose.x, 12);
    expect(nose.y).toBeCloseTo(expectedNose.y, 12);
    expect(nose.z).toBeCloseTo(expectedNose.z, 12);
    const right = new Vector3(0, 0, 1).applyQuaternion(model.group.quaternion);
    const expectedRight = nedToThree(rotateBodyToWorld(attitude, RIGHT));
    expect(right.x).toBeCloseTo(expectedRight.x, 12);
    expect(right.z).toBeCloseTo(expectedRight.z, 12);

    // The per-frame path conjugates the frame turn in place to allocate nothing;
    // this pins that in-place arithmetic against the canonical helper.
    for (const candidate of [
      attitude,
      quatFromAxisAngle(vec3(0, 0, 1), 1.2),
      quatMultiply(
        quatFromAxisAngle(vec3(1, 0, 0), 0.4),
        quatFromAxisAngle(vec3(0, 0, 1), -2.1),
      ),
    ]) {
      model.update(initialState({ attitude: candidate }), 0, STICK);
      const canonical = attitudeToThree(candidate);
      for (const axis of ['x', 'y', 'z', 'w'] as const) {
        expect(model.group.quaternion[axis]).toBeCloseTo(canonical[axis], 12);
      }
    }
  });

  it('does not distort the dimensions it was built with', () => {
    expect(model.dimensions.length).toBe(DIMENSIONS.length);
    expect(model.group.scale.toArray()).toEqual([1, 1, 1]);
  });
});

describe('a published dimension moved in the data file moves the model', () => {
  it('follows a longer wingspan, and carries the tip lights with it', () => {
    const wider = variant({ geometry: { wingspan: 1.5 } });
    const dimensions = airframeDimensions(wider);
    expect(dimensions.wing.span).toBe(1.5);
    const model = buildAirframe(wider);
    const box = verticesBox(model.group);
    expect(box.max.z - box.min.z).toBeCloseTo(1.5, 5);
    // The lights sit on the tips, inboard only by their own radius.
    const radius = dimensions.navLights[0]?.radius ?? 0;
    expect(dimensions.navLights.find((light) => light.name === 'right')?.z).toBeCloseTo(
      0.75 - radius,
      12,
    );
    expect(model.parts.navLightRight.position.z).toBeCloseTo(0.75 - radius, 12);
  });

  it('follows a longer fuselage and a bigger wheel', () => {
    const longer = variant({ geometry: { overallLength: 1.1 }, gear: { wheelRadius: 0.04 } });
    const dimensions = airframeDimensions(longer);
    expect(dimensions.length).toBe(1.1);
    expect(dimensions.gear.wheelRadius).toBe(0.04);
    const model = buildAirframe(longer);
    const box = verticesBox(model.parts.fuselage);
    expect(box.max.x - box.min.x).toBeCloseTo(1.1, 5);
    // The tyre is the published radius, measured on the shared geometry.
    const tyre = localBox(model.thirdWheel);
    expect(tyre.max.y - tyre.min.y).toBeGreaterThan(0.079);
    expect(tyre.max.y - tyre.min.y).toBeLessThan(0.0801);
  });

  it('follows a bigger propeller and a bigger tail', () => {
    const bigger = variant({
      prop: { diameter: 0.3 },
      geometry: { horizontalTailSpan: 0.5, horizontalTailArea: 0.05, verticalTailArea: 0.03 },
    });
    const dimensions = airframeDimensions(bigger);
    expect(dimensions.propeller.diameter).toBe(0.3);
    expect(dimensions.tailplane.span).toBe(0.5);
    expect(dimensions.fin.area).toBeCloseTo(0.03, 12);
    const model = buildAirframe(bigger);
    const elevator = localBox(model.parts.elevator);
    expect(elevator.max.z - elevator.min.z).toBeGreaterThan(0.4);
  });
});

describe('the controls and the propeller follow the pilot', () => {
  const model = buildAirframe(AIRCRAFT);
  const state = stripState(AIRCRAFT);

  it('deflects the surfaces by the throws the core derives, not by new numbers', () => {
    const aileron = flownDeflectionRad(AIRCRAFT, 'aileron');
    const elevator = flownDeflectionRad(AIRCRAFT, 'elevator');
    const rudder = flownDeflectionRad(AIRCRAFT, 'rudder');

    model.update(state, 0.1, { ...STICK, aileron: 1, elevator: 1, rudder: 1 });
    // Stick right: the right aileron goes up (trailing edge up, negative about
    // +z in the hinge frame) and the left one down.
    expect(model.surfaces.aileronRight.rotation.z).toBeCloseTo(-aileron, 12);
    expect(model.surfaces.aileronLeft.rotation.z).toBeCloseTo(aileron, 12);
    // Pull: the elevator's trailing edge goes up.
    expect(model.surfaces.elevator.rotation.z).toBeCloseTo(-elevator, 12);
    // Right pedal: the rudder's trailing edge goes right, positive about +y.
    expect(model.surfaces.rudder.rotation.y).toBeCloseTo(rudder, 12);

    // The throws are the core's own: a derived angle from a published millimetre
    // throw over an estimated chord, never a literal in the renderer.
    expect(aileron).toBeCloseTo(Math.asin(0.008 / 0.055), 12);
    expect(elevator).toBeCloseTo(Math.asin(0.01 / 0.06), 12);
    expect(rudder).toBeCloseTo(Math.asin(0.015 / 0.07), 12);
  });

  it('comes back to neutral, and never exceeds the flown throw', () => {
    model.update(state, 0.1, { ...STICK, aileron: -1, elevator: -1, rudder: -1 });
    expect(model.surfaces.aileronRight.rotation.z).toBeCloseTo(
      flownDeflectionRad(AIRCRAFT, 'aileron'),
      12,
    );
    model.update(state, 0.1, STICK);
    expect(model.surfaces.aileronRight.rotation.z).toBe(0);
    expect(model.surfaces.aileronLeft.rotation.z).toBe(0);
    expect(model.surfaces.elevator.rotation.z).toBe(0);
    expect(model.surfaces.rudder.rotation.y).toBe(0);
    expect(model.steer.rotation.y).toBe(0);

    // The stick is clamped by the core, so a caller cannot get more than the
    // airframe's own throw out of it.
    model.update(state, 0.1, { ...STICK, elevator: 4 });
    expect(model.surfaces.elevator.rotation.z).toBeCloseTo(
      -flownDeflectionRad(AIRCRAFT, 'elevator'),
      12,
    );
  });

  it('steers the nose wheel with the rudder, through the core\'s own limit', () => {
    model.update(state, 0.1, { ...STICK, rudder: 1 });
    expect(model.steer.rotation.y).toBeCloseTo(-steerAngle(AIRCRAFT, 1), 12);
    expect(Math.abs(model.steer.rotation.y)).toBeCloseTo(
      AIRCRAFT.gear.steeringLimitRad,
      12,
    );
    model.update(state, 0.1, { ...STICK, rudder: -0.5 });
    expect(model.steer.rotation.y).toBeCloseTo(-steerAngle(AIRCRAFT, -0.5), 12);
  });

  it('spins the propeller with throttle and the wheels at the ground speed', () => {
    model.update(initialState({ velocity: vec3(5, 0, 0) }), 0.1, STICK);
    expect(model.propeller.rotation.x).toBe(0);
    const wheelBefore = model.wheels.mainLeft.rotation.z;
    model.update(initialState({ velocity: vec3(5, 0, 0) }), 0.1, {
      ...STICK,
      throttle: 1,
    });
    // 9000 rpm is 150 revolutions per second, over a tenth of a second: 15 turns.
    expect(Math.abs(model.propeller.rotation.x)).toBeCloseTo(
      2 * Math.PI * (AIRCRAFT.thrust.designRpm / 60) * 0.1,
      6,
    );
    const wheelDelta = model.wheels.mainLeft.rotation.z - wheelBefore;
    expect(Math.abs(wheelDelta)).toBeCloseTo((5 / AIRCRAFT.gear.wheelRadius) * 0.1, 6);
  });

  it('rebuilds no geometry per frame', () => {
    const geometries = Object.values(model.parts).map((part) => part.geometry);
    for (let frame = 0; frame < 50; frame += 1) {
      model.update(state, 1 / 60, { ...STICK, aileron: 0.5, rudder: -0.3, throttle: 0.4 });
    }
    expect(Object.values(model.parts).map((part) => part.geometry)).toEqual(geometries);
  });

  it('turns the propeller at the shared derivation the sound is built from', () => {
    // T6 moved the revolutions-per-second arithmetic out of the per-frame block
    // into `propellerRevolutionsPerSecond`, so `src/app/audio.ts` could ask the same
    // function instead of keeping a second copy of "design rpm x throttle". This is
    // the regression that pins the picture: the mesh still turns at exactly that
    // rate, on the airframe's own data, for both models.
    for (const aircraft of [AIRCRAFT, PA18]) {
      const airframe = buildAirframe(aircraft);
      const seconds = 0.05;
      const throttle = 0.8;
      airframe.update(initialState(), seconds, { ...STICK, throttle });
      expect(propellerRevolutionsPerSecond(aircraft, throttle)).toBeCloseTo(
        (aircraft.thrust.designRpm / 60) * throttle,
        12,
      );
      expect(Math.abs(airframe.propeller.rotation.x)).toBeCloseTo(
        2 * Math.PI * propellerRevolutionsPerSecond(aircraft, throttle) * seconds,
        9,
      );
    }
    // The Ranger's full throttle is still 9 000 rpm: 150 revolutions a second, 6
    // turns in 50 ms.
    expect(propellerRevolutionsPerSecond(AIRCRAFT, 1)).toBe(150);
  });

  it('allocates nothing and reads no clock in its per-frame path', () => {
    // A structural guard, not a profiler: the block between the markers is the
    // whole per-frame path, and a `new` inside it would be an allocation per
    // frame. The clock is already covered repo-wide by
    // `tests/unit/simulation.test.ts`, which scans every file under `src/`.
    const source = readFileSync(new URL('../../src/render/airframe.ts', import.meta.url), 'utf8');
    const start = source.indexOf('// per-frame start');
    const end = source.indexOf('// per-frame end');
    expect(start).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(start);
    const perFrame = source.slice(start, end);
    expect(perFrame).not.toMatch(/\bnew\b/);
    expect(perFrame).not.toMatch(/performance\.now|Date\.now|Math\.random/);
  });
});

/**
 * The browser's own line.
 *
 * `Viewer.render` accepts either the stick the core was handed or a bare throttle,
 * and for one slice it was handed the throttle: the model built its ailerons,
 * elevator, rudder and steerable nose leg and pinned their response here, while the
 * browser passed only a number to the renderer and they never moved. A test cannot
 * mount the viewer in Node — `WebGLRenderer` needs a canvas and a context — so the
 * honest place to pin the wiring is the call site itself, the way
 * `tests/render/architecture.test.ts` pins the two import boundaries. Passing the
 * throttle again is now a red test, not a quiet regression.
 */
describe('the browser hands the renderer the whole stick', () => {
  it('passes flight.controls, and not flight.controls.throttle, to the model', () => {
    const source = readFileSync(new URL('../../src/app/main.ts', import.meta.url), 'utf8');
    const call = /viewer\.render\(([\s\S]*?)\);/.exec(source);
    expect(call, 'main.ts no longer calls viewer.render').not.toBeNull();
    const args = (call as RegExpExecArray)[1] as string;

    expect(args).toMatch(/flight\.state/);
    // The clamped real time the model may see, still the second argument.
    expect(args).toMatch(/Math\.min\(/);
    // The whole stick: `flight.controls`, not a field of it.
    expect(args).toMatch(/flight\.controls\s*[,)]/);
    expect(args).not.toMatch(/flight\.controls\./);
  });
});

/**
 * The shapes the owner's photographs settle.
 *
 * They are the authority now (they live in the untracked `Reference/` directory and
 * are evidence, never build input): `Tres cuartos lateral.jpg` is the cleanest full
 * view, `Tres cuartos - superior.jpg` the planform, `Lateral.jpg` the red scheme in
 * the air, `Morro.jpg` the nose and cowl, and `Tren de aterrizaje-Vista inferior.jpg`
 * the underside with the gear. What is testable from them is pinned here — the
 * squared tips, the fin's swept leading edge with a vertical trailing edge, the
 * pair of struts per side, the wheel-to-hub ratio and the livery. What is not
 * testable is whether it now *looks* like his aeroplane, which stays the owner's.
 */
/**
 * The assembly the owner rejected.
 *
 * His verdict on the second round was not about the parts but about how they were
 * put together: "la cabina queda al mismo nivel del fuselaje y las alas también …
 * el ala es alta … para ello debe de haber un nivel extra y no todo pegado al
 * fuselaje". `Reference/Tres cuartos lateral.jpg` shows exactly that — the wing
 * carried on the cabin's roof, which is the wing's own top surface,
 * between the two, and the canopy flush in the roof instead of raised. This block
 * pins the assembly, the detail level and the proportions against the photographs.
 */
/**
 * The two defects the owner found in the last round.
 *
 * "La cabina no tiene nada de profundidad, está pegada directamente al fuselaje. Tiene
 * que estar más alta que el fuselaje y tiene que juntarse con las alas. En este momento
 * parece que el fuselaje simplemente tiene un sticker negro, también el ala izquierda
 * tiene un sticker mal colocado."
 *
 * So: the cabin is a **raised greenhouse** whose roof carries the wing, not a
 * dark skin on the hull; and one of the painted bands on the left wing was mirrored
 * wrongly. Both are pinned as measurements.
 */
describe('the cabin is a greenhouse with a volume, not a decal', () => {
  const model = buildAirframe(AIRCRAFT);
  model.update(stripState(AIRCRAFT), 0, STICK);
  const { cabin } = DIMENSIONS;

  it('raises the cabin clear of the fuselage deck, as two measured heights', () => {
    // The rise, against the published cabin depth: a step a viewer reads at a glance.
    expect(cabin.height / DIMENSIONS.fuselageHeight).toBeGreaterThan(0.35);
    expect(cabin.height / DIMENSIONS.fuselageHeight).toBeLessThan(0.45);
    expect(cabin.roofY - cabin.deckY).toBeCloseTo(cabin.height, 12);
    // The deck is the fuselage's own top line under the cabin, and the roof is well
    // above it — two different heights at the same station, from the geometry.
    expect(fuselageTopAt(DIMENSIONS, cabin.stationX)).toBeCloseTo(cabin.deckY, 9);
    expect(cabin.roofY - fuselageTopAt(DIMENSIONS, cabin.stationX)).toBeGreaterThan(
      DIMENSIONS.fuselageHeight * 0.35,
    );
    const fuselage = localBox(model.parts.fuselage);
    const greenhouse = localBox(model.parts.cabin);
    expect(greenhouse.max.y).toBeCloseTo(cabin.roofY, 4);
    expect(greenhouse.min.y).toBeLessThanOrEqual(cabin.deckY + 0.002);
    expect(greenhouse.max.y - fuselage.max.y).toBeGreaterThan(
      DIMENSIONS.fuselageHeight * 0.35,
    );
    // A volume, not a shell: the greenhouse has depth in x and in z as well.
    expect(greenhouse.max.x - greenhouse.min.x).toBeCloseTo(cabin.length, 3);
    expect(greenhouse.max.z - greenhouse.min.z).toBeGreaterThan(cabin.halfWidth * 1.5);
  });

  it('seats the glazing in the greenhouse sides, above the deck', () => {
    const glazing = localBox(model.parts.canopy);
    expect(glazing.min.y).toBeGreaterThan(cabin.deckY);
    expect(glazing.max.y).toBeLessThanOrEqual(cabin.roofY + 0.002);
    // The panes are on the greenhouse's own width, which is narrower than the hull.
    expect(glazing.max.z).toBeLessThanOrEqual(cabin.halfWidth + 0.002);
    expect(cabin.halfWidth).toBeLessThan(DIMENSIONS.fuselageWidth / 2);
    // And the frame is around them, on the same surface.
    const frame = localBox(model.parts.canopyFrame);
    expect(frame.max.z).toBeLessThanOrEqual(cabin.halfWidth + 0.004);
    expect(frame.min.y).toBeLessThan(canopySill(DIMENSIONS) + 0.004);
  });

  // The glazing lives on the front ramp and stops where the roof's flat begins, which is the
  // station the wing's leading edge sits on. That is what keeps it inside the crown: the round
  // where the panes ran aft under the flat roof had the front ramp's line extended past its own
  // top, climbing to 0.1611 m against a 0.0999 m roof (0.0572 m of glazing floating out of the
  // body and through the wing), and `cabinTopAt` is the helper that stops it happening again.
  it('keeps the glazing inside the crown, ahead of the wing', () => {
    const positions = model.parts.canopy.geometry.getAttribute('position');
    let highest = Number.NEGATIVE_INFINITY;
    let aftMost = Number.POSITIVE_INFINITY;
    for (let index = 0; index < positions.count; index += 1) {
      highest = Math.max(highest, positions.getY(index));
      aftMost = Math.min(aftMost, positions.getX(index));
    }
    // No pane climbs out of the roof: the crown is the glass's ceiling.
    expect(highest).toBeGreaterThan(canopySill(DIMENSIONS));
    expect(highest).toBeLessThan(cabin.roofY);
    // And no pane reaches aft of the roof's front station, where the wing begins.
    expect(aftMost).toBeGreaterThan(cabin.roofFrontX);
  });

  it('carries the wing on the cabin roof, with no pedestal', () => {
    // The cabin's highest point is the wing's highest point: the wing fairings out of the roof.
    const cabinBox = localBox(model.parts.cabin);
    const wingBox = localBox(model.parts.wing);
    expect(Math.abs(cabinBox.max.y - wingBox.max.y)).toBeLessThan(0.002);
    expect(DIMENSIONS.cabin.roofY).toBeCloseTo(wingBox.max.y, 3);
    expect(wingBox.min.y).toBeGreaterThan(cabin.deckY);
    expect(wingBox.min.y).toBeLessThan(cabin.roofY);
  });
});

/**
 * The owner's correction of the cabin and the wing's station.
 *
 * "el ala no debe de ir montada tan atrás, debe de estar un poco más al medio, a la hora
 * de que la cabina llegue hasta su tope de alto, el ala debe de juntarse con la cabina
 * hasta arriba, además la cabina es básicamente un cubo negro de mal tamaño, el tamaño de
 * ancho debe de ser junto al fuselaje y el alto proporcional al de las fotos. No es un
 * cubo, es más bien un trapecio con un ángulo un poco más agresivo al frente, y hacia
 * atrás es una curva un poco menos pronunciada."
 *
 * Every claim below is a number: the wing's leading edge inside the cabin's roof span, the
 * cabin's wall on the fuselage's, the roof shorter than the base, the front slope steeper
 * than the rear's, the stack deck → cabin → wing, and the dark confined to the panes.
 */
/**
 * The cabin's size, given directly.
 *
 * "la cabina (sin rampas, cortando el trapecio para que sea un cuadrado) tiene como largo el
 * tamaño del ala, o sea el ancho de la misma, no el largo. El ancho de las alas, es el largo
 * que tiene la cabina sin contar las rampas."
 *
 * So the flat roof — the trapezoid with both ramps cut off — is exactly one **wing chord** long,
 * front to back: the roof's front is the wing's leading edge and the roof's rear is its trailing
 * edge, with the gentle rear ramp descending aft from there.
 */
/**
 * The taildragger is drawn on its own three wheels.
 *
 * S3 of `odd/tasks/pa18-super-cub.md` records the defect these close: the gear dimensions read the
 * tricycle's two arms, which are `NaN` on this airframe, so selecting the PA-18 built the main legs,
 * the third leg and the steer group at `NaN` — three geometries with a non-finite bounding box and a
 * model drawn without gear. The dimensions now come from `gearStations`, so the third station is the
 * **tail** leg behind the CG with the tail wheel's own smaller radius, and the row that used to
 * apologise for it no longer has anything to say (see `tests/render/hud.test.ts`).
 */
describe('the taildragger is drawn on its own three wheels', () => {
  const dimensions = airframeDimensions(PA18);
  const model = buildAirframe(PA18);
  model.update(stripState(PA18), 0, STICK);

  const local = (mesh: Mesh): Vector3 => {
    mesh.updateWorldMatrix(true, false);
    return model.group.worldToLocal(new Vector3().setFromMatrixPosition(mesh.matrixWorld));
  };

  it('is built from the dimensions `airframeDimensions` reports, for both aircraft', () => {
    // What the viewer hangs in the scene is `buildAirframe(aircraft).dimensions`, so those have to
    // be the dimensions a test measures rather than a second, independently derived set.
    for (const aircraft of [AIRCRAFT, PA18]) {
      expect(buildAirframe(aircraft).dimensions).toEqual(airframeDimensions(aircraft));
    }
  });

  it('names the third leg and its wheel for the role the layout gives it', () => {
    expect(model.thirdWheelId).toBe('tail');
    expect(model.group.getObjectByName('wheel-tail')).toBe(model.thirdWheel);
    expect(model.thirdWheel.children).toContain(model.thirdWheelHub);
    expect(model.steer.name).toBe('tailSteer');
    expect(model.steer.getObjectByName('tailLeg')).toBeDefined();
    // And there is no nose wheel left over from the tricycle's names.
    expect(model.group.getObjectByName('wheel-nose')).toBeUndefined();
  });

  it('puts the tail wheel behind the CG, on its own axle drop and its own small tyre', () => {
    const tail = local(model.thirdWheel);
    expect(tail.x).toBeCloseTo(dimensions.gear.thirdStationX, 9);
    expect(tail.x).toBeLessThan(0);
    expect(tail.z).toBeCloseTo(0, 9);
    expect(tail.y).toBeCloseTo(dimensions.gear.thirdAxleY, 9);
    // The tail leg is its own vertical station: the wheel hangs 0.037 m below the CG where the
    // mains hang 0.120 m, which is why the airframe stands at 10.4776 deg instead of 4.4112.
    expect(tail.y).toBeCloseTo(-PA18.gear.tailWheelAxleHeightBelowCg, 9);
    const main = local(model.wheels.mainLeft);
    expect(main.y).toBeCloseTo(-PA18.gear.axleHeightBelowCg, 9);
    expect(tail.y).toBeGreaterThan(main.y);
    const tyre = localBox(model.thirdWheel);
    const diameter = tyre.max.y - tyre.min.y;
    expect(diameter).toBeGreaterThan(2 * PA18.gear.tailWheelRadius - 1e-6);
    expect(diameter).toBeLessThan(2 * PA18.gear.tailWheelRadius + 1e-6);
    // It is a smaller wheel than the balloon tyre on the mains.
    const mainBox = localBox(model.wheels.mainLeft);
    expect(diameter).toBeLessThan(mainBox.max.y - mainBox.min.y);
  });

  it('draws a finite airframe, with every wheel on the strip at its own rest attitude', () => {
    model.group.traverse((object) => {
      const mesh = object as Mesh;
      if (mesh.geometry === undefined) {
        return;
      }
      const attribute = mesh.geometry.getAttribute('position');
      for (let index = 0; index < attribute.count; index += 1) {
        expect(Number.isFinite(attribute.getX(index)), mesh.name).toBe(true);
        expect(Number.isFinite(attribute.getY(index)), mesh.name).toBe(true);
        expect(Number.isFinite(attribute.getZ(index)), mesh.name).toBe(true);
      }
    });
    // The taildragger rests nose-up (10.4776 deg) on all three contacts: every drawn point is at the
    // strip. The core places a contact one **body-axis** radius below its axle, so a pitched tyre —
    // a circle rigidly attached to the airframe — reaches r(1 - cos p) below the plane: 1.325 mm at
    // this stance where the old 4.4112 deg one left 0.235 mm. That is why the bound is derived from
    // the main tyre and the rest attitude rather than pinned at the 0.5 mm a flatter airframe
    // allowed — the geometry cannot be tighter than the contact model it is seated on, and measured
    // the drawn mesh's deepest point is 1.217 mm under the plane, its inscribed vertices a little
    // shallower than the circle's 1.325 mm.
    const box = verticesBox(model.group);
    const dip = PA18.gear.wheelRadius * (1 - Math.cos(restingPitchRad(PA18)));
    expect(-box.min.y).toBeLessThan(dip);
    expect(-box.min.y).toBeGreaterThan(0);
    expect(model.group.position.y).toBeCloseTo(restHeight(PA18), 9);
  });

  it('turns the tail wheel so a right pedal still yaws the nose right', () => {
    model.update(stripState(PA18), 0, { ...STICK, rudder: 1 });
    // The tail wheel is behind the CG, so the linkage turns it the other way and the steer group's
    // own rotation is positive where a nose wheel's was negative.
    expect(steerAngle(PA18, 1)).toBeLessThan(0);
    expect(steerAngle(AIRCRAFT, 1)).toBeGreaterThan(0);
    expect(model.steer.rotation.y).toBeCloseTo(-steerAngle(PA18, 1), 12);
    expect(model.steer.rotation.y).toBeGreaterThan(0);
  });

  it('spins the small tyre faster, at the ground speed over its own radius', () => {
    model.update(initialState({ velocity: vec3(5, 0, 0) }), 0, STICK);
    const before = model.thirdWheel.rotation.z;
    model.update(initialState({ velocity: vec3(5, 0, 0) }), 0.1, STICK);
    const turned = model.thirdWheel.rotation.z - before;
    expect(Math.abs(turned)).toBeCloseTo((5 / PA18.gear.tailWheelRadius) * 0.1, 6);
    expect(Math.abs(turned)).toBeGreaterThan((5 / PA18.gear.wheelRadius) * 0.1);
  });
});

/**
 * The nose gear, placed by the owner.
 *
 * "Recorre la rueda hacia atrás, un poco más atrás del cowling. (5.08 * 6.35 * 5.08 cm)"
 *
 * A data correction, not a mesh fudge: the arm in the data file moves, the leg, fork, spring,
 * collars and steering arm rebuild from the new station, and nothing of the nose gear stands in
 * the air ahead of the spinner any more.
 */
describe('the nose gear sits behind the cowling', () => {
  const model = buildAirframe(AIRCRAFT);
  model.update(stripState(AIRCRAFT), 0, STICK);
  /** The cowl's seam, which the panel-line pass draws at 0.2 of the length. */
  const cowlSeamX = DIMENSIONS.noseX - 0.2 * DIMENSIONS.length;

  const local = (mesh: Mesh): Vector3 => {
    mesh.updateWorldMatrix(true, false);
    return model.group.worldToLocal(new Vector3().setFromMatrixPosition(mesh.matrixWorld));
  };

  it('puts the axle behind the cowling and inside the visible nose', () => {
    const nose = local(model.thirdWheel);
    // Behind the cowl's seam…
    expect(nose.x).toBeLessThan(cowlSeamX);
    // …and inside the nose, aft of the spinner, with the whole unit clear of the spinner.
    expect(nose.x).toBeLessThan(DIMENSIONS.noseX);
    expect(nose.x).toBeGreaterThan(0);
    expect(DIMENSIONS.noseX - nose.x).toBeGreaterThan(0.15);
    // Every part of the nose gear is inside the visible airframe as well.
    let furthest = Number.NEGATIVE_INFINITY;
    for (const mesh of [model.thirdWheel, ...model.steer.children] as Mesh[]) {
      const attribute = mesh.geometry.getAttribute('position');
      mesh.updateWorldMatrix(true, false);
      for (let index = 0; index < attribute.count; index += 1) {
        const point = model.group.worldToLocal(
          new Vector3(attribute.getX(index), attribute.getY(index), attribute.getZ(index)).applyMatrix4(
            mesh.matrixWorld,
          ),
        );
        furthest = Math.max(furthest, point.x);
      }
    }
    expect(furthest).toBeLessThan(DIMENSIONS.noseX);
  });

  it('takes the arm from the data file, and keeps the tyre on the ground', () => {
    const nose = local(model.thirdWheel);
    expect(nose.x).toBeCloseTo(AIRCRAFT.gear.noseWheelArmAheadOfCg, 9);
    expect(AIRCRAFT.gear.noseWheelArmAheadOfCg).toBeGreaterThan(0.05);
    expect(AIRCRAFT.gear.noseWheelArmAheadOfCg).toBeLessThan(0.16);
    // The tyre still rests on the strip with its own radius, as every wheel does.
    const box = verticesBox(model.group);
    expect(box.min.y).toBeCloseTo(0, 3);
    expect(nose.y).toBeCloseTo(-AIRCRAFT.gear.axleHeightBelowCg, 9);
  });
});

/**
 * The owner's three corrections.
 *
 * "no te olvides de pintar el windshield negro … el ala aún se debe de subir un poco más para que
 * se solape con el alto de la cabina, no debe de quedar por abajo de la cabina ni por arriba …
 * la parte más alta del ala junto con la parte más alta de la cabina deben de estar a la misma
 * altura, y otra vez el ala sigue sin ser cuadrada, justo antes de comenzar los alerones se hacen
 * como un corte que va hacia arriba del ala, no debe de ser así, debe continuar junto a los
 * alerones, es un rectángulo completo más los alerones."
 */
describe('the three corrections: black windshield, one height, a square wing', () => {
  const model = buildAirframe(AIRCRAFT);
  model.update(stripState(AIRCRAFT), 0, STICK);
  const wing = DIMENSIONS.wing;

  it('brings the cabin crown and the wing to one level, root and tip', () => {
    const cabin = localBox(model.parts.cabin);
    const wingBox = localBox(model.parts.wing);
    // The wing's highest point and the cabin's highest point are the same level…
    expect(Math.abs(wingBox.max.y - cabin.max.y)).toBeLessThan(0.002);
    // …and the ROOT's top is that same level too, which is what he sees: with dihedral the root
    // sat 21 mm below the crown and the cabin read as taller than the wing.
    const attribute = model.parts.wing.geometry.getAttribute('position');
    let rootTop = Number.NEGATIVE_INFINITY;
    let tipTop = Number.NEGATIVE_INFINITY;
    for (let index = 0; index < attribute.count; index += 1) {
      if (Math.abs(attribute.getZ(index)) < 0.01) {
        rootTop = Math.max(rootTop, attribute.getY(index));
      }
      if (Math.abs(Math.abs(attribute.getZ(index)) - wing.span / 2) < 0.004) {
        tipTop = Math.max(tipTop, attribute.getY(index));
      }
    }
    expect(Number.isFinite(rootTop)).toBe(true);
    expect(Math.abs(rootTop - cabin.max.y)).toBeLessThan(0.002);
    expect(Math.abs(tipTop - cabin.max.y)).toBeLessThan(0.002);
    expect(Math.abs(rootTop - tipTop)).toBeLessThan(0.002);
    // Neither above nor below: the wing does not stick up over the cabin.
    expect(wingBox.max.y).toBeLessThanOrEqual(cabin.max.y + 0.002);
  });

  it('keeps one complete rectangle: no notch where the ailerons begin', () => {
    const semi = wing.span / 2;
    const chord = wing.rootChord;
    // The chord at the stations either side of the aileron bay, and inside it, is the root chord.
    const stations = [
      DIMENSIONS.aileron.innerZ - 0.02,
      DIMENSIONS.aileron.innerZ + 0.01,
      (DIMENSIONS.aileron.innerZ + DIMENSIONS.aileron.outerZ) / 2,
      DIMENSIONS.aileron.outerZ - 0.01,
      semi * 0.95,
    ];
    for (const station of stations) {
      expect(panelChordAt(wing, station), `chord at ${station}`).toBeCloseTo(chord, 9);
    }
    // The trailing edge is one straight line from root to tip, measured on the mesh: the minimum
    // x in every span band is the same.
    const attribute = model.parts.wing.geometry.getAttribute('position');
    const trailingAt = (low: number, high: number): number => {
      let minX = Number.POSITIVE_INFINITY;
      for (let index = 0; index < attribute.count; index += 1) {
        const band = Math.abs(attribute.getZ(index)) / semi;
        if (band >= low && band <= high + 1e-6) {
          minX = Math.min(minX, attribute.getX(index));
        }
      }
      return minX;
    };
    const inboard = trailingAt(0.1, 0.3);
    const bay = trailingAt(0.7, 0.8);
    const outboard = trailingAt(0.9, 0.99);
    expect(Number.isFinite(inboard) && Number.isFinite(bay) && Number.isFinite(outboard)).toBe(true);
    expect(Math.abs(bay - inboard)).toBeLessThan(0.001);
    expect(Math.abs(outboard - inboard)).toBeLessThan(0.001);
    // The ailerons are separate surfaces on it, outboard.
    expect(DIMENSIONS.aileron.innerZ).toBeGreaterThan(0);
    expect(DIMENSIONS.aileron.outerZ).toBeLessThanOrEqual(semi);
  });

  it('paints the windshield black, with no body colour showing through', () => {
    const material = model.parts.canopy.material as MeshStandardMaterial;
    // Dark and essentially opaque: the panes and the windshield are the same glazing.
    expect(Math.max(material.color.r, material.color.g, material.color.b)).toBeLessThan(0.1);
    expect(material.opacity).toBeGreaterThanOrEqual(0.95);
    // The windshield exists and is part of that mesh, ahead of the roof's front station.
    const attribute = model.parts.canopy.geometry.getAttribute('position');
    let aheadOfRoof = 0;
    for (let index = 0; index < attribute.count; index += 1) {
      if (attribute.getX(index) > DIMENSIONS.cabin.roofFrontX + 0.002) {
        aheadOfRoof += 1;
      }
    }
    expect(aheadOfRoof).toBeGreaterThan(0);
  });
});

describe.runIf(CABIN_LAYOUT === 'spoken')('the cabin roof is one wing chord long', () => {
  const model = buildAirframe(AIRCRAFT);
  model.update(stripState(AIRCRAFT), 0, STICK);
  const { cabin, wing } = DIMENSIONS;

  it('measures the flat roof by the wing chord, and derives it from there', () => {
    // The number is the wing's own chord, not a literal: change the published span and both move
    // together.
    expect(cabin.roofLength).toBeCloseTo(wing.rootChord, 6);
    // The chord is the plan's 0.153 of the published span (0.187 m), not area/span (0.2082 m): the
    // spoken roof is therefore 21 mm shorter than it was, and still exactly one chord.
    expect(wing.rootChord).toBeCloseTo(AIRCRAFT.geometry.wingspan * WING_CHORD_TO_SPAN, 6);
    // From the mesh: the flat run at the crown is one chord long, to the millimetre.
    const attribute = model.parts.cabin.geometry.getAttribute('position');
    let roofMin = Number.POSITIVE_INFINITY;
    let roofMax = Number.NEGATIVE_INFINITY;
    for (let index = 0; index < attribute.count; index += 1) {
      if (Math.abs(attribute.getY(index) - cabin.roofY) < 0.002) {
        roofMin = Math.min(roofMin, attribute.getX(index));
        roofMax = Math.max(roofMax, attribute.getX(index));
      }
    }
    expect(roofMax - roofMin).toBeCloseTo(wing.rootChord, 3);
  });

  it('puts the roof front on the leading edge and the roof rear on the trailing edge', () => {
    expect(cabin.roofFrontX).toBeCloseTo(wing.leadingEdgeX, 9);
    expect(cabin.roofRearX).toBeCloseTo(wing.leadingEdgeX - wing.rootChord, 9);
    expect(Math.abs(cabin.roofRearX - (wing.leadingEdgeX - wing.rootChord))).toBeLessThan(1e-3);
    // The fractions he will check: the roof's rear lands where the wing's trailing edge is, which
    // with the plan's 0.187 m chord is 0.4889 L rather than the 0.5117 L the published chord gave.
    const roofRearFraction = (DIMENSIONS.noseX - cabin.roofRearX) / DIMENSIONS.length;
    expect(roofRearFraction).toBeCloseTo(
      LAYOUT.roofFront + wing.rootChord / DIMENSIONS.length,
      6,
    );
    // The rear ramp descends aft from the trailing edge, and the cabin's rear lands past half.
    expect(cabin.rearX).toBeLessThan(cabin.roofRearX);
    const cabinRearFraction = (DIMENSIONS.noseX - cabin.rearX) / DIMENSIONS.length;
    expect(cabinRearFraction).toBeCloseTo(0.604, 2);
  });

  it('keeps the front ramp starting at a quarter of the length', () => {
    const fraction = (DIMENSIONS.noseX - cabin.frontX) / DIMENSIONS.length;
    expect(fraction).toBeCloseTo(CANOPY_FRONT_TO_LENGTH, 6);
    expect(cabin.frontX).toBeGreaterThan(cabin.roofFrontX);
    // The trapezoid's three parts still add up to its base.
    expect(cabin.frontRun + cabin.roofLength + cabin.rearRun).toBeCloseTo(cabin.length, 9);
    // The rear ramp is the shallower of the two.
    expect(cabin.rearRun).toBeGreaterThan(cabin.frontRun);
  });
});

/**
 * The layout read off `Reference/Lateral.jpg`, in fractions of the visible length.
 *
 * "revisa la foto de ranger lateral, ahí se puede apreciar que donde comienza la rampa de
 * la cabina, está como a 1/4 de la longitud y acaba casi a la mitad del largo del avión …
 * el frente del ala comienza justo donde acaba la rampa de la cabina … la rampa posterior
 * del trapecio es menos pronunciada."
 *
 * The fractions are the authority: 0.25 of the length for the cabin's front ramp, 0.48 for
 * its rear edge, and the wing's leading edge on that rear edge.
 */
/**
 * Two shape corrections from the owner.
 *
 * "El ala ya no es un rectángulo, lo cual debe de ser... además el ala está sobre un pequeño
 * cuadrado o rectángulo, la altura máxima de la cabina debe de ser la altura máxima del ala
 * también."
 *
 * So: the planform is a rectangle — constant chord root to tip — and the little block under
 * the wing is gone, with the cabin growing up to the wing's own top surface so the wing
 * fairings out of its roof.
 */
describe('the wing is a rectangle and the cabin reaches its top', () => {
  const model = buildAirframe(AIRCRAFT);
  model.update(stripState(AIRCRAFT), 0, STICK);

  it('keeps one constant chord from root to tip', () => {
    const wing = DIMENSIONS.wing;
    const semi = wing.span / 2;
    const chords = [0.25, 0.5, 0.75, 0.95].map((fraction) => panelChordAt(wing, semi * fraction));
    for (const chord of chords) {
      expect(chord).toBeCloseTo(chords[0] as number, 5);
    }
    // The chord is the plan's share of the **published span** (`WING_CHORD_TO_SPAN`), not the
    // published area over the span: that divergence is the owner's visual ruling and is pinned in
    // `the plan's three proportions` (L25). The span, and the published area the physics reads,
    // still hold.
    expect(chords[0]).toBeCloseTo(AIRCRAFT.geometry.wingspan * WING_CHORD_TO_SPAN, 6);
    expect(wing.area).toBeCloseTo(
      AIRCRAFT.geometry.wingspan * AIRCRAFT.geometry.wingspan * WING_CHORD_TO_SPAN,
      12,
    );
    expect(AIRCRAFT.geometry.wingArea).toBe(0.254);
    expect(wing.span).toBe(AIRCRAFT.geometry.wingspan);
    expect(wing.rootChord).toBeCloseTo(wing.tipChord, 12);
    // And the mesh: the chord measured in two span bands — both of which contain full-chord
    // stations — is the same within a millimetre.
    const attribute = model.parts.wing.geometry.getAttribute('position');
    const chordInBand = (low: number, high: number): number => {
      let minX = Number.POSITIVE_INFINITY;
      let maxX = Number.NEGATIVE_INFINITY;
      for (let index = 0; index < attribute.count; index += 1) {
        const band = Math.abs(attribute.getZ(index)) / semi;
        if (band >= low && band <= high + 1e-6) {
          minX = Math.min(minX, attribute.getX(index));
          maxX = Math.max(maxX, attribute.getX(index));
        }
      }
      expect(Number.isFinite(minX)).toBe(true);
      return maxX - minX;
    };
    // Inboard the mesh carries the constant chord; at the very tip the corner radius takes its
    // small bite, which is the only place the rectangle is relieved.
    expect(chordInBand(0.1, 0.3)).toBeCloseTo(chords[0] as number, 2);
    expect(chordInBand(0.999, 1)).toBeCloseTo(
      (chords[0] as number) - 2 * wing.tipChord * TIP_CORNER_TO_TIP_CHORD,
      2,
    );
    // The ailerons follow it: their chord is the constant chord less the fixed part.
    const aileron = model.parts.aileronRight.geometry.getAttribute('position');
    let aileronMin = Number.POSITIVE_INFINITY;
    let aileronMax = Number.NEGATIVE_INFINITY;
    for (let index = 0; index < aileron.count; index += 1) {
      aileronMin = Math.min(aileronMin, aileron.getX(index));
      aileronMax = Math.max(aileronMax, aileron.getX(index));
    }
    expect(aileronMax - aileronMin).toBeGreaterThan(0.02);
  });

  it('has no separate saddle: the cabin roof is the wing top', () => {
    // The little block is gone from the inventory…
    expect(Object.keys(model.parts)).not.toContain('wingPylon');
    // …and the cabin's highest point is the wing's highest point, within a millimetre or two.
    const cabin = localBox(model.parts.cabin);
    const wing = localBox(model.parts.wing);
    expect(Math.abs(cabin.max.y - wing.max.y)).toBeLessThan(0.002);
    expect(DIMENSIONS.cabin.roofY).toBeCloseTo(wing.max.y, 3);
    // The wing's root is inside the cabin's volume, so nothing floats between them.
    expect(wing.min.y).toBeLessThan(DIMENSIONS.cabin.roofY);
    expect(wing.min.y).toBeGreaterThan(DIMENSIONS.cabin.deckY);
    // And the cabin is still a closed, body-coloured volume with its glazing in the sides.
    expect(cabin.max.y - cabin.min.y).toBeGreaterThan(DIMENSIONS.cabin.height * 0.9);
    expect(model.parts.canopy.geometry.getAttribute('position').count).toBeGreaterThan(0);
  });
});

describe('the layout in fractions of the visible length', () => {
  const model = buildAirframe(AIRCRAFT);
  const { cabin, wing } = DIMENSIONS;

  it('starts the cabin front ramp at a quarter of the length', () => {
    const fraction = stationFraction(cabin.frontX);
    expect(fraction).toBeCloseTo(LAYOUT.frontRamp, 9);
    expect(fraction).toBeGreaterThan(0.24);
    expect(fraction).toBeLessThan(0.26);
  });

  it('ends the roof on the table rear station, and the rear ramp aft of it', () => {
    // The roof's rear and the cabin's base are the selected table's stations, in fractions of the
    // visible length behind the spinner: 0.4100 and 0.5000 under the reference layout (0.5116 and
    // 0.6040 under the spoken one, "acaba casi a la mitad del largo del avión"). The table, not a
    // literal, so the switch moves both the model and this assertion.
    const roofRear = stationFraction(cabin.roofRearX);
    expect(roofRear).toBeCloseTo(roofRearFraction(), 9);
    expect(roofRear).toBeGreaterThan(LAYOUT.roofFront);
    const fraction = stationFraction(cabin.rearX);
    expect(fraction).toBeCloseTo(LAYOUT.rearRamp, 9);
    expect(fraction).toBeGreaterThan(roofRear);
    // The wing's leading edge is the station the same table names…
    expect(wing.leadingEdgeX).toBeCloseTo(
      DIMENSIONS.noseX - LAYOUT.wingLeadingEdge * DIMENSIONS.length,
      9,
    );
    // …and it is the roof's *front* station in both tables, which is the station the windshield
    // tops out on: "forzosamente el ala tiene que comenzar donde termina el windshield".
    expect(LAYOUT.wingLeadingEdge).toBe(LAYOUT.roofFront);
    expect(wing.leadingEdgeX).toBeCloseTo(cabin.roofFrontX, 9);
    // And the published CG-to-leading-edge relationship is untouched: 0.055 m.
    expect(wing.leadingEdgeX).toBe(AIRCRAFT.mass.cgFromLeadingEdge.nominal);
    // The visible airframe is still the published length.
    expect(DIMENSIONS.noseX - DIMENSIONS.tailX).toBeCloseTo(AIRCRAFT.geometry.overallLength, 6);
  });

  it('makes the rear ramp shallower than the front one', () => {
    // "la rampa posterior del trapecio es menos pronunciada": a longer run over the same
    // rise, and so a smaller angle from the horizontal. Both runs are the gaps the table leaves
    // between the cabin's ends and the roof, so they are derived here rather than typed: 0.05 L
    // and 0.09 L under the reference layout, i.e. 45.4° against 29.4° (the spoken table's 0.19 and
    // 0.42 of the chord gave 50.5° against 28.8°).
    expect(cabin.frontRun).toBeCloseTo(
      (LAYOUT.roofFront - LAYOUT.frontRamp) * DIMENSIONS.length,
      9,
    );
    expect(cabin.rearRun).toBeCloseTo(
      (LAYOUT.rearRamp - roofRearFraction()) * DIMENSIONS.length,
      9,
    );
    expect(cabin.rearRun).toBeGreaterThan(cabin.frontRun);
    const frontAngle = Math.atan(cabin.height / cabin.frontRun);
    const rearAngle = Math.atan(cabin.height / cabin.rearRun);
    expect(frontAngle).toBeGreaterThan(rearAngle);
    // The roof is the flat between them, and the longest of the three parts in both layouts:
    // 0.1042 m against 0.0473 and 0.0852 here, one wing chord against two short ramps under the
    // spoken table — and never the whole cabin.
    expect(cabin.roofLength).toBeGreaterThan(cabin.frontRun);
    expect(cabin.roofLength).toBeGreaterThan(cabin.rearRun);
    expect(cabin.roofLength / cabin.length).toBeLessThan(0.7);
    expect(cabin.frontRun + cabin.rearRun + cabin.roofLength).toBeCloseTo(cabin.length, 9);
  });

  it('re-derives every station in metres from those fractions', () => {
    // Every station, in metres, is the table's fraction of the published length behind the spinner.
    expect(cabin.frontX).toBeCloseTo(
      DIMENSIONS.noseX - LAYOUT.frontRamp * DIMENSIONS.length,
      9,
    );
    expect(cabin.roofFrontX).toBeCloseTo(
      DIMENSIONS.noseX - LAYOUT.roofFront * DIMENSIONS.length,
      9,
    );
    expect(cabin.roofRearX).toBeCloseTo(
      DIMENSIONS.noseX - roofRearFraction() * DIMENSIONS.length,
      9,
    );
    expect(cabin.rearX).toBeCloseTo(
      DIMENSIONS.noseX - LAYOUT.rearRamp * DIMENSIONS.length,
      9,
    );
    // The wing's leading edge is the table's station too, and the published CG-to-leading-edge
    // relationship is what fixes the spinner ahead of it: 0.055 m, untouched.
    expect(wing.leadingEdgeX).toBeCloseTo(
      DIMENSIONS.noseX - LAYOUT.wingLeadingEdge * DIMENSIONS.length,
      9,
    );
    expect(wing.leadingEdgeX).toBe(AIRCRAFT.mass.cgFromLeadingEdge.nominal);
    expect(DIMENSIONS.noseX).toBeCloseTo(
      AIRCRAFT.mass.cgFromLeadingEdge.nominal +
        LAYOUT.wingLeadingEdge * AIRCRAFT.geometry.overallLength,
      9,
    );
    // The rear ramp runs aft of the roof's rear, and the roof follows the layout's own rule for
    // its length: one wing chord where the two are coupled, the table's gap where they are not.
    expect(cabin.rearX).toBeLessThan(cabin.roofRearX);
    expect(cabin.roofLength).toBeCloseTo(
      LAYOUT.roofIsChord
        ? wing.rootChord
        : ((LAYOUT.roofRear ?? NaN) - LAYOUT.roofFront) * DIMENSIONS.length,
      9,
    );
    // The visible airframe is the published length, nose to tail.
    expect(DIMENSIONS.noseX - DIMENSIONS.tailX).toBeCloseTo(AIRCRAFT.geometry.overallLength, 9);
    // The cabin's roof carries the wing's top: the stack is deck -> cabin -> wing.
    expect(cabin.roofY).toBeCloseTo(localBox(model.parts.wing).max.y, 3);
    // Everything hangs off the visible airframe: the greenhouse is inside it, on the deck.
    const cabinBox = localBox(model.parts.cabin);
    expect(cabinBox.min.x).toBeCloseTo(cabin.rearX, 3);
  });

  it('keeps the wheels on the ground at the core stations, and states where they land', () => {
    // The wheels do not move: they sit on the contact geometry the core derives. What the
    // new anchor changes is where they land on the *visible* airframe, and the test states
    // both so the inconsistency is visible rather than hidden.
    const local = (mesh: Mesh): Vector3 => {
      mesh.updateWorldMatrix(true, false);
      return model.group.worldToLocal(new Vector3().setFromMatrixPosition(mesh.matrixWorld));
    };
    model.update(stripState(AIRCRAFT), 0, STICK);
    const nose = local(model.thirdWheel);
    const left = local(model.wheels.mainLeft);
    expect(nose.x).toBeCloseTo(AIRCRAFT.gear.noseWheelArmAheadOfCg, 9);
    expect(left.x).toBeCloseTo(-AIRCRAFT.gear.mainWheelArmBehindCg, 9);
    // In fractions of the visible length, from the spinner.
    const noseFraction = stationFraction(nose.x);
    const mainFraction = stationFraction(left.x);
    // Where the wheels land on the *visible* airframe is the layout's anchor plus the data's two
    // arms — 0.2314 L and 0.3824 L behind the spinner under the reference layout, 0.2231 L and
    // 0.3741 L under the spoken one. The wheels did not move; the anchor did.
    const anchor =
      (AIRCRAFT.mass.cgFromLeadingEdge.nominal +
        LAYOUT.wingLeadingEdge * AIRCRAFT.geometry.overallLength) /
      DIMENSIONS.length;
    expect(noseFraction).toBeCloseTo(
      anchor - AIRCRAFT.gear.noseWheelArmAheadOfCg / DIMENSIONS.length,
      9,
    );
    expect(mainFraction).toBeCloseTo(
      anchor + AIRCRAFT.gear.mainWheelArmBehindCg / DIMENSIONS.length,
      9,
    );
    expect(nose.x).toBeLessThan(DIMENSIONS.noseX);
    // The photograph reads the nose axle at ≈0.13 L, which would be an arm of `noseX - 0.13 L`
    // (0.2918 m here, 0.2082 m under the spoken layout); the data's own 0.12 m arm is shorter and
    // puts the axle further aft than that reading. Reported, not clamped.
    expect(AIRCRAFT.gear.noseWheelArmAheadOfCg).toBeLessThan(
      DIMENSIONS.noseX - 0.13 * DIMENSIONS.length,
    );
    expect(noseFraction).toBeGreaterThan(0.13);
    // The mains are wherever the anchor puts them: the photograph's ≈0.61 L reading is an arm of
    // ≈0.246 m against the data's 0.023 m, and the data wins.
    expect(Math.abs(left.x)).toBeCloseTo(AIRCRAFT.gear.mainWheelArmBehindCg, 9);
  });

  it('keeps both tables, and builds the one the switch selects', () => {
    // The two tables are both real — the owner's spoken instructions and the factory photograph —
    // and neither is a leftover: each one is a cabin front to rear with the flat roof inside it
    // and the wing standing on one of the roof's edges. Flipping `CABIN_LAYOUT` must move every
    // station and nothing else, which is why the table is asserted here and the build against it.
    for (const [name, layout] of Object.entries(CABIN_LAYOUTS)) {
      expect(layout.frontRamp, name).toBeGreaterThan(0);
      expect(layout.frontRamp, name).toBeLessThan(layout.roofFront);
      expect(layout.roofFront, name).toBeLessThan(layout.roofRear ?? NaN);
      expect(layout.roofRear ?? NaN, name).toBeLessThan(layout.rearRamp);
      expect(layout.rearRamp, name).toBeLessThan(1);
      // The front ramp is the one station he stated in words and the photograph agrees with:
      // "donde comienza la rampa de la cabina, está como a 1/4 de la longitud".
      expect(layout.frontRamp, name).toBe(CANOPY_FRONT_TO_LENGTH);
      // The wing's leading edge is the roof's front station, the one the windshield tops out on,
      // in both tables: "forzosamente el ala tiene que comenzar donde termina el windshield".
      expect(layout.wingLeadingEdge, name).toBe(layout.roofFront);
      // Only the spoken table couples the roof to the wing's chord ("la cabina … tiene como largo
      // el tamaño del ala"): the photograph's roof is 0.11 L against a 0.2198 L chord.
      expect(layout.roofIsChord, name).toBe(name === 'spoken');
      // Where the wing's trailing edge falls, in the same fractions of the visible length. The
      // reference table's rear ramp ends within a few millimetres of it, which is the small overhang
      // the owner asked for; the spoken table's ramp necessarily runs past it, because its roof is
      // exactly one chord long and the ramp descends from the wing's own trailing edge — that is why
      // the overhang is measured under the reference layout only, not tuned away in the spoken one.
      const trailing = layout.wingLeadingEdge + DIMENSIONS.wing.rootChord / DIMENSIONS.length;
      if (layout.roofIsChord) {
        expect(layout.rearRamp, name).toBeGreaterThan(trailing);
      } else {
        // 0.50 L against a 0.4971 L trailing edge: the reference ramp now ends 0.0027 m *past* the
        // trailing edge instead of 0.019 m ahead of it, because the plan's 0.187 m chord brought the
        // trailing edge forward while the owner's 0.50 L station stayed where he put it (L25).
        expect(Math.abs(layout.rearRamp - trailing), name).toBeLessThan(0.01);
      }
    }
    // And the geometry builds the selected one, station for station.
    expect(stationFraction(cabin.frontX)).toBeCloseTo(LAYOUT.frontRamp, 9);
    expect(stationFraction(cabin.roofFrontX)).toBeCloseTo(LAYOUT.roofFront, 9);
    expect(stationFraction(cabin.roofRearX)).toBeCloseTo(roofRearFraction(), 9);
    expect(stationFraction(cabin.rearX)).toBeCloseTo(LAYOUT.rearRamp, 9);
    expect(stationFraction(wing.leadingEdgeX)).toBeCloseTo(LAYOUT.wingLeadingEdge, 9);
  });
});

/**
 * The wing's station, corrected from the air.
 *
 * "Ahora el ala parece demasiado atrás… forzosamente el ala tiene que comenzar donde termina el
 * windshield, pero al mismo tiempo tiene que quedar un poco 'volada' de la rampa trasera, así que,
 * se podría hacer la cabina un poco más pequeña como para que una pequeña parte del ala quede
 * volando sobre la rampa trasera."
 *
 * Two statements, both measured here: the wing's leading edge *is* the roof's front station — the
 * line the windshield tops out on — and its trailing edge reaches a small distance aft of the
 * cabin's rear ramp end, so a sliver of wing flies past the ramp instead of the cabin running on to
 * the trailing edge. The overhang is a share of the chord, not of the cabin, which is the unit he
 * will see from the cockpit.
 */
describe('the wing begins where the windshield ends, and flies over the rear ramp', () => {
  const model = buildAirframe(AIRCRAFT);
  model.update(stripState(AIRCRAFT), 0, STICK);
  const { cabin, wing } = DIMENSIONS;

  /** How far the wing's trailing edge reaches aft of the cabin's rear ramp, metres. */
  const overhang = (): number => cabin.rearX - (wing.leadingEdgeX - wing.rootChord);

  it('puts the leading edge on the roof front station, within a millimetre', () => {
    // The roof's front is the front ramp's top — the crown begins there — and the wing's leading
    // edge is that station, not the roof's rear. His complaint was exactly this: the wing read as
    // mounted too far aft because it began where the flat roof ended.
    expect(cabin.roofFrontX).toBeLessThan(cabin.frontX);
    expect(Math.abs(wing.leadingEdgeX - cabin.roofFrontX)).toBeLessThan(0.001);
    // The published CG-to-leading-edge relationship is untouched: only the airframe behind it moved.
    expect(wing.leadingEdgeX).toBe(AIRCRAFT.mass.cgFromLeadingEdge.nominal);
    // From the mesh: the glazing's aft-most vertex is the top of the windshield, a few millimetres
    // ahead of the wing's leading edge — the two meet at one station and no glass runs under the wing.
    const glazing = localBox(model.parts.canopy);
    expect(glazing.min.x).toBeGreaterThan(wing.leadingEdgeX);
    expect(glazing.min.x - wing.leadingEdgeX).toBeLessThan(0.02);
    // And the pane that tops out at the crown does so on that same station.
    const positions = model.parts.canopy.geometry.getAttribute('position');
    let top = Number.NEGATIVE_INFINITY;
    let topX = Number.NEGATIVE_INFINITY;
    for (let index = 0; index < positions.count; index += 1) {
      if (positions.getY(index) > top) {
        top = positions.getY(index);
        topX = positions.getX(index);
      }
    }
    expect(top).toBeLessThan(cabin.roofY);
    expect(cabin.roofY - top).toBeLessThan(0.01);
    expect(Math.abs(topX - cabin.roofFrontX)).toBeLessThan(0.01);
  });

  it('lands the trailing edge inside the cabin\'s length, and states the lost overhang', () => {
    const gap = overhang();
    // The wing's trailing edge used to reach 0.019 m aft of the cabin's rear ramp end — "tiene que
    // quedar un poco 'volada' de la rampa trasera". The plan's 0.187 m chord brought it 0.0215 m
    // forward, so the trailing edge now lands 0.0027 m *ahead* of the ramp's end: the sliver is
    // gone, because the owner's 0.50 L station did not move and only the chord shrank (L25).
    expect(gap).toBeLessThan(0);
    expect(Math.abs(gap)).toBeLessThan(0.005);
    expect(Math.abs(gap) / wing.rootChord).toBeLessThan(0.03);
    // The trailing edge is still aft of the roof's rear station, so the rear ramp keeps running
    // under the wing; it is the cabin's own aft edge that now sits 2.7 mm behind it.
    expect(wing.leadingEdgeX - wing.rootChord).toBeLessThan(cabin.roofRearX);
    expect(cabin.rearX).toBeLessThan(cabin.roofRearX);
    // From the mesh: the cabin's aft-most vertex is the wing's trailing edge less the gap (so
    // ahead of it, since the gap is negative), to the millimetre.
    const wingBox = localBox(model.parts.wing);
    const cabinBox = localBox(model.parts.cabin);
    expect(cabinBox.min.x - wingBox.min.x).toBeCloseTo(gap, 3);
  });
});

describe('the wing meets the cabin, and the cabin is a trapezoid', () => {
  const model = buildAirframe(AIRCRAFT);
  const { cabin, wing } = DIMENSIONS;

  it('puts the wing leading edge inside the cabin roof span', () => {
    // The cabin's roof runs from its rear station forward, and the wing's published leading edge
    // has to land on that run instead of ahead of the whole cabin. It lands on the roof's *front*
    // station in both tables — the windshield's end — so the roof begins where the wing does and
    // the wing then overhangs the cabin's rear instead of starting halfway along it.
    expect(wing.leadingEdgeX).toBeCloseTo(
      DIMENSIONS.noseX - LAYOUT.wingLeadingEdge * DIMENSIONS.length,
      9,
    );
    expect(wing.leadingEdgeX).toBeLessThanOrEqual(cabin.roofFrontX + 1e-9);
    expect(wing.leadingEdgeX).toBeGreaterThanOrEqual(cabin.roofRearX - 1e-9);
    // The roof follows the same table's rule for its length: one wing chord where the two are
    // coupled, the table's own gap between the roof's stations where they are not.
    expect(cabin.roofLength).toBeCloseTo(
      LAYOUT.roofIsChord
        ? wing.rootChord
        : ((LAYOUT.roofRear ?? NaN) - LAYOUT.roofFront) * DIMENSIONS.length,
      9,
    );
    // The wing meets the cabin: the greenhouse reaches forward of the wing's leading edge, and the
    // roof's rear is never ahead of the wing's trailing edge — so the cabin sits under the wing's
    // chord in both layouts, with the wing overhanging the cabin's rear instead of the cabin
    // hanging off it.
    expect(cabin.roofFrontX).toBeGreaterThanOrEqual(wing.leadingEdgeX - 1e-9);
    expect(cabin.roofRearX).toBeGreaterThanOrEqual(wing.leadingEdgeX - wing.rootChord);
    // The published CG-to-leading-edge relationship is untouched: the wing did not move.
    expect(wing.leadingEdgeX).toBe(AIRCRAFT.mass.cgFromLeadingEdge.nominal);
  });

  it('makes the cabin wall the fuselage wall', () => {
    // "el tamaño de ancho debe de ser junto al fuselaje": the cabin's sides continue the
    // hull's, within a millimetre or two, in the same corner family.
    const hull = fuselageShapeAt(DIMENSIONS, (DIMENSIONS.noseX - cabin.stationX) / DIMENSIONS.length);
    expect(Math.abs(cabin.halfWidth - hull.halfWidth)).toBeLessThan(0.002);
    // Its corners are the *greenhouse's* own rounded rectangle, a declared share of its half
    // width: the hull's corners are now the plan's shoulder and belly radii, which are the
    // fuselage's family and would round the cabin's flat roof band away.
    expect(cabin.corner / cabin.halfWidth).toBeCloseTo(CABIN_CORNER_TO_HALF_WIDTH, 9);
    // The greenhouse is barely narrower than the hull, not a block on a wide body.
    expect(cabin.halfWidth * 2).toBeGreaterThan(DIMENSIONS.fuselageWidth * 0.9);
    const cabinBox = localBox(model.parts.cabin);
    expect(cabinBox.max.z * 2).toBeGreaterThan(DIMENSIONS.fuselageWidth * 0.9);
  });

  it('builds a trapezoid: a short roof, a steep front and a gentler rear', () => {
    expect(cabin.roofLength / cabin.length).toBeLessThan(0.7);
    // The front slope's run is shorter than the rear's, so the windshield is the steeper.
    expect(cabin.frontRun).toBeLessThan(cabin.rearRun);
    // The ratio is the table's arithmetic rather than an eyeballed band: the front gap over the
    // rear gap — 0.714 under the reference layout (0.05 L against 0.07 L), 0.452 under the spoken
    // one (0.19 and 0.42 of the chord).
    expect(cabin.frontRun / cabin.rearRun).toBeCloseTo(
      (LAYOUT.roofFront - LAYOUT.frontRamp) / (LAYOUT.rearRamp - roofRearFraction()),
      9,
    );
    expect(cabin.frontRun + cabin.rearRun + cabin.roofLength).toBeCloseTo(cabin.length, 9);
    // In the geometry: the roof is the highest run and it is shorter than the base.
    const attribute = model.parts.cabin.geometry.getAttribute('position');
    let roofMin = Number.POSITIVE_INFINITY;
    let roofMax = Number.NEGATIVE_INFINITY;
    let baseMin = Number.POSITIVE_INFINITY;
    let baseMax = Number.NEGATIVE_INFINITY;
    for (let index = 0; index < attribute.count; index += 1) {
      const x = attribute.getX(index);
      const y = attribute.getY(index);
      if (Math.abs(y - cabin.roofY) < 0.002) {
        roofMin = Math.min(roofMin, x);
        roofMax = Math.max(roofMax, x);
      }
      if (Math.abs(y - cabin.deckY) < 0.002) {
        baseMin = Math.min(baseMin, x);
        baseMax = Math.max(baseMax, x);
      }
    }
    expect(roofMax - roofMin).toBeLessThan(baseMax - baseMin);
    expect(roofMax - roofMin).toBeCloseTo(cabin.roofLength, 1);
  });

  it('stacks the deck, the cabin roof and the wing with no gap', () => {
    // The cabin's roof is the wing's top surface: one level, and the wing's root is inside the
    // cabin's volume.
    const wingBox = localBox(model.parts.wing);
    expect(wingBox.max.y).toBeCloseTo(cabin.roofY, 3);
    expect(wingBox.min.y).toBeLessThan(cabin.roofY);
    expect(wingBox.min.y).toBeGreaterThan(cabin.deckY);
  });

  it('keeps the dark to the panes, and the body colour on the frame and the roof', () => {
    // The cabin's own vertices carry no dark colour: it is the body.
    const cabinColours = model.parts.cabin.geometry.getAttribute('color');
    expect(cabinColours).toBeDefined();
    for (let index = 0; index < cabinColours.count; index += 1) {
      const r = cabinColours.getX(index);
      const g = cabinColours.getY(index);
      const b = cabinColours.getZ(index);
      // Body red, not a dark moulding: no vertex is the glazing's colour.
      expect(r, `cabin vertex ${index}`).toBeGreaterThan(g * 3);
      expect(r).toBeGreaterThan(b * 3);
    }

    // The panes are the dark glazing; the frame carries the body colour, so it is red.
    const panes = (model.parts.canopy.material as MeshStandardMaterial).color;
    expect(Math.max(panes.r, panes.g, panes.b)).toBeLessThan(0.1);
    const frame = (model.parts.canopyFrame.material as MeshStandardMaterial).color;
    expect(frame.r).toBeGreaterThan(frame.g * 3);
    expect(frame.r).toBeGreaterThan(frame.b * 3);

    // And the glazing stays ahead of the wing's leading edge: the cabin runs under the
    // wing, the windows do not.
    const canopyBox = localBox(model.parts.canopy);
    expect(canopyBox.min.x).toBeGreaterThan(DIMENSIONS.wing.leadingEdgeX);
  });
});

describe('every band on the left wing mirrors the right', () => {
  const model = buildAirframe(AIRCRAFT);

  /** Points of a mesh, rounded, so a mirror comparison is a set operation. */
  const pointsOf = (mesh: Mesh): string[] => {
    const attribute = mesh.geometry.getAttribute('position');
    const seen: string[] = [];
    for (let index = 0; index < attribute.count; index += 1) {
      seen.push(
        `${attribute.getX(index).toFixed(6)},${attribute.getY(index).toFixed(6)},${attribute.getZ(index).toFixed(6)}`,
      );
    }
    return seen;
  };

  it('builds the wingtip checkers as an exact mirror pair inside the planform', () => {
    const checkers = model.parts.wingTipCheckers;
    const points = pointsOf(checkers);
    // Every vertex has its mirror image: a band on the left wing that is not the
    // right wing's reflection is the defect he saw.
    const mirrored = new Set(points);
    let unmatched = 0;
    for (const point of points) {
      const [x, y, z] = point.split(',').map(Number) as [number, number, number];
      if (!mirrored.has(`${x.toFixed(6)},${y.toFixed(6)},${(-z).toFixed(6)}`)) {
        unmatched += 1;
      }
    }
    expect(unmatched).toBe(0);

    // And every checker vertex lies inside the wing's own planform at its station.
    const attribute = checkers.geometry.getAttribute('position');
    let outside = 0;
    for (let index = 0; index < attribute.count; index += 1) {
      const x = attribute.getX(index);
      const z = Math.abs(attribute.getZ(index));
      const planform = panelPlanformAt(DIMENSIONS.wing, z);
      const tolerance = 0.002;
      if (
        x > planform.leadingX + tolerance ||
        x < planform.leadingX - planform.chord - tolerance
      ) {
        outside += 1;
      }
    }
    expect(outside).toBe(0);
  });

  it('keeps the painted panel lines mirrored and inside the planform', () => {
    const lines = model.parts.panelLines;
    const attribute = lines.geometry.getAttribute('position');
    const points = pointsOf(lines);
    const mirrored = new Set(points);
    let unmatched = 0;
    let outside = 0;
    for (let index = 0; index < attribute.count; index += 1) {
      const x = attribute.getX(index);
      const y = attribute.getY(index);
      const z = attribute.getZ(index);
      const key = `${x.toFixed(6)},${y.toFixed(6)},${z.toFixed(6)}`;
      if (points[index] !== undefined && !mirrored.has(`${x.toFixed(6)},${y.toFixed(6)},${(-z).toFixed(6)}`)) {
        unmatched += 1;
      }
      // Only the wing's own bands are checked against the wing's planform: the hull
      // collars and the door posts belong to the fuselage.
      if (Math.abs(z) > DIMENSIONS.aileron.innerZ - 0.01) {
        const planform = panelPlanformAt(DIMENSIONS.wing, Math.abs(z));
        if (x > planform.leadingX + 0.003 || x < planform.leadingX - planform.chord - 0.003) {
          outside += 1;
        }
      }
      void key;
      void y;
    }
    expect(unmatched).toBe(0);
    expect(outside).toBe(0);
  });
});

/**
 * The fuselage itself.
 *
 * His verdict on the last round: "Sigues pintando sobre un misil con alas y llantas.
 * Ese es el problema que tengo. El fuselaje no es la forma de un misil, el fuselaje
 * debe de ser acorde al real". The loft was a circular tube tapering to a point — a
 * missile body. A foam trainer's fuselage is a family of **rounded rectangles**: slab
 * sides, a flat belly, a blunt cowl face, and a tail cone that steps down in section
 * while keeping its flat sides. These tests state that as geometry, because a slab
 * side is a straight vertical run of samples a circle can never have.
 */
describe('the fuselage is a foam trainer, not a missile', () => {
  const model = buildAirframe(AIRCRAFT);

  /** The ring points at a fraction of the length from the spinner. */
  const ringAt = (t: number): { y: number; z: number }[] =>
    fuselageRingPoints(fuselageShapeAt(DIMENSIONS, t));

  it('lofts rounded rectangles with flat slab sides at the cabin', () => {
    const cabin = fuselageShapeAt(DIMENSIONS, 0.5);
    const ring = ringAt(0.5);
    // The right-hand slab: every sample at the section's full half width, on one
    // vertical line. A circular or superelliptical section has no such run.
    const slab = ring.filter((point) => Math.abs(point.z - cabin.halfWidth) < 1e-12);
    expect(slab.length).toBeGreaterThanOrEqual(3);
    const slabTop = Math.max(...slab.map((point) => point.y));
    const slabBottom = Math.min(...slab.map((point) => point.y));
    const depth = cabin.top - cabin.bottom;
    const { shoulder, belly: bellyRadius } = fuselageSectionRadii(cabin);
    // Flat, and exactly the run the plan's two radii leave behind: the shoulder and the belly are
    // shares of the *half width* (0.75 and 0.80 here), so on a section 1.73 half widths deep — the
    // plan's own 1.7–2.0 — the straight side is what they do not take, 0.10 of the depth. The plan's
    // direct trace reads 18–34 % because it counts the stretch of each arc whose width is still
    // within 3 % of the maximum, about a fifth of a half width a side; with that tolerance in it the
    // two agree, and this is the straight run rather than the traced one.
    expect(slabTop - slabBottom).toBeCloseTo(depth - shoulder - bellyRadius, 12);
    expect((slabTop - slabBottom) / depth).toBeGreaterThan(0.05);
    expect((slabTop - slabBottom) / depth).toBeLessThan(0.15);
    // The same on the left.
    const leftSlab = ring.filter((point) => Math.abs(point.z + cabin.halfWidth) < 1e-12);
    expect(leftSlab.length).toBeGreaterThanOrEqual(3);
    // About as deep as it is wide, which is what the plan's formers measure — depth 1.68–2.03 half
    // widths, i.e. 0.84–1.02 of the width. The old proportions made it deeper than wide (1.07), and
    // `the plan's three proportions` is where the new depth is pinned.
    expect(depth / (cabin.halfWidth * 2)).toBeGreaterThan(0.8);
    expect(depth / (cabin.halfWidth * 2)).toBeLessThan(1.1);
    const belly = ring.filter((point) => Math.abs(point.y - cabin.bottom) < 1e-12);
    expect(belly.length).toBeGreaterThanOrEqual(3);
  });

  it('sweeps the belly up toward the tail while the top line stays high', () => {
    const cabin = fuselageShapeAt(DIMENSIONS, 0.5);
    const tail = fuselageShapeAt(DIMENSIONS, 0.9);
    // Both are fractions of the length from the nose, so the bottom rises…
    const bottomRise = tail.bottom - cabin.bottom;
    const topFall = cabin.top - tail.top;
    expect(bottomRise).toBeGreaterThan(0.02);
    // …while the top line gives up much less: a box with a rising tail cone, not a
    // cone with a point.
    expect(bottomRise).toBeGreaterThan(topFall * 1.5);
    expect(tail.top).toBeGreaterThan(cabin.top * 0.5);
  });

  it('blunts the cowl face instead of tapering to a point', () => {
    const cowl = fuselageShapeAt(DIMENSIONS, 0.08);
    const spinnerBase = fuselageShapeAt(DIMENSIONS, 0.067);
    const cabin = fuselageShapeAt(DIMENSIONS, 0.5);
    // The cowl's forward face is nearly the full section, not a tip…
    expect(cowl.halfWidth).toBeGreaterThan(cabin.halfWidth * 0.75);
    expect(cowl.top - cowl.bottom).toBeGreaterThan((cabin.top - cabin.bottom) * 0.75);
    // …and the spinner's base is a small ring inside it, which is the step that makes
    // the face blunt.
    expect(spinnerBase.halfWidth).toBeLessThan(cowl.halfWidth * 0.45);
    // No long taper from the cowl to the cabin either.
    expect(fuselageShapeAt(DIMENSIONS, 0.3).halfWidth).toBeGreaterThan(cowl.halfWidth * 0.9);
  });

  it('is still a rounded rectangle at 90 % of the length, not an apex', () => {
    const tail = fuselageShapeAt(DIMENSIONS, 0.9);
    const ring = ringAt(0.9);
    expect(tail.halfWidth).toBeGreaterThan(DIMENSIONS.fuselageWidth * 0.15);
    expect(tail.top - tail.bottom).toBeGreaterThan(DIMENSIONS.fuselageHeight * 0.25);
    // Its sides are still flat, and its corners are still a share of the section: the plan's
    // aft formers roll over 0.69–0.94 of the half width, so the belly radius is a big share of
    // the section and not a clipped corner (this read `< 0.6` while one radius served all four
    // corners at 0.19 of the half width).
    const slab = ring.filter((point) => Math.abs(point.z - tail.halfWidth) < 1e-12);
    expect(slab.length).toBeGreaterThanOrEqual(3);
    expect(fuselageSectionRadii(tail).belly / tail.halfWidth).toBeGreaterThan(0.55);
    expect(fuselageSectionRadii(tail).belly / tail.halfWidth).toBeLessThan(0.95);
  });

  it('keeps every part that hangs off the fuselage on its skin', () => {
    // Strut roots, the saddle's base and the antenna all sit on, or just inside, the
    // section at their own station. A part floating off the new skin is a defect.
    for (const strut of DIMENSIONS.struts) {
      expect(Math.abs(fuselageClearance(DIMENSIONS, strut.root))).toBeLessThan(0.005);
    }
    // Nothing floats between the cabin and the wing: the wing's lowest skin is inside the
    // cabin's volume, above the deck.
    const wingBox = localBox(model.parts.wing);
    expect(wingBox.min.y).toBeGreaterThan(DIMENSIONS.cabin.deckY);
    expect(wingBox.min.y).toBeLessThan(DIMENSIONS.cabin.roofY);
    // And the geometry itself: the fuselage's own skin at the cabin is where the
    // section says it is, on both the slab and the roof.
    const cabin = fuselageShapeAt(DIMENSIONS, 0.5);
    const x = DIMENSIONS.noseX - 0.5 * DIMENSIONS.length;
    expect(
      Math.abs(
        fuselageClearance(DIMENSIONS, { x, y: 0, z: cabin.halfWidth }),
      ),
    ).toBeLessThan(1e-9);
    expect(
      Math.abs(fuselageClearance(DIMENSIONS, { x, y: cabin.top, z: 0 })),
    ).toBeLessThan(1e-9);
    // The model's own skin agrees: nothing pokes out past the section.
    const fuselage = localBox(model.parts.fuselage);
    expect(fuselage.max.z).toBeCloseTo(DIMENSIONS.fuselageWidth / 2, 5);
  });

  it('seats the glazing in the greenhouse sides, above the deck', () => {
    const canopy = model.parts.canopy.geometry.getAttribute('position');
    const { cabin } = DIMENSIONS;
    let lowest = Number.POSITIVE_INFINITY;
    let widest = 0;
    for (let index = 0; index < canopy.count; index += 1) {
      lowest = Math.min(lowest, canopy.getY(index));
      widest = Math.max(widest, Math.abs(canopy.getZ(index)));
    }
    // The panes sit on the cabin's own width, above the deck it stands on.
    expect(widest).toBeGreaterThan(cabin.halfWidth - 0.01);
    expect(widest).toBeLessThan(cabin.halfWidth + 0.01);
    expect(lowest).toBeGreaterThan(cabin.deckY);
  });
});

/**
 * The section family, measured off the builder's plan.
 *
 * `Reference/Hostettler_Cessna_150_merged.pdf` — the Cessna 150/152 "AeroBrat" drawn by Wendell
 * Hostettler, whose own title block reads span 120", length 86.7", wing area 2208 sq in, scale
 * 30 % — draws its fuselage formers as **half-sections about a centreline** (the sheet even says
 * `€ = center line`). Each former's skin was traced with a pixel scan of the page: for every column
 * of the rotated drawing, the outer edge of the ink gives the half width at that depth, so the
 * whole outline is a table of numbers rather than an impression. Six formers, cabin to tail:
 *
 * | former | depth | half width | depth/halfW | shoulder | belly | flat crown | flat side |
 * | F2A    | 1548 px | 862 px   | 1.80        | 0.69 W   | 0.94 W | ≈0.2 W     | 20 %      |
 * | F2     | 1464   | 804        | 1.82        | 0.80 W   | 0.82 W | ≈0.0 W     | 34 %      |
 * | F1     | 1373   | 788        | 1.74        | 0.75 W   | 0.93 W | 0.18 W     | 18 %      |
 * | aft D  | 1166   | 672        | 1.74        | 0.88 W   | 0.69 W | 0.33 W     | noisy     |
 * | aft E  | 1123   | 667        | 1.68        | 0.94 W   | 0.88 W | 0.00 W     | —         |
 * | aft F  | 1129   | 555        | 2.03        | 0.94 W   | 0.94 W | —          | —         |
 *
 * (`W` is the section's **half** width, which is what the plan's half-sections measure; the two
 * radii were least-squares fitted to the trace over the top and bottom fifths of each section and
 * the flat runs are where the half width stays within 3 % of its maximum.)
 *
 * So the family is: a **rounded crown** whose shoulder is seven to nine tenths of the half width,
 * leaving a flat at the top of a fifth to a third of it; a **near-vertical slab side** over 20–35 %
 * of the depth; and a **wide belly radius** that turns the section under instead of clipping a
 * corner. The model it replaces had *one* radius of 0.35 W on all four corners, a flat crown of
 * 0.65 W and a flat side of 66 % of the depth — the rounded box the plan contradicts.
 */
describe('the fuselage sections are the plan\'s rounded-top family', () => {
  const model = buildAirframe(AIRCRAFT);
  const cabin = fuselageShapeAt(DIMENSIONS, 0.5);

  it('rolls the crown over a shoulder instead of clipping one corner', () => {
    const shoulder = fuselageSectionRadii(cabin).shoulder / cabin.halfWidth;
    // The plan's cabin formers F2/F2A read 0.69–0.80 of the half width.
    expect(shoulder).toBeGreaterThan(0.65);
    expect(shoulder).toBeLessThan(0.85);
    // Which leaves a **short** flat at the top — a fifth to a third of the half width, where the
    // old table left two thirds of it and the crown read as a lid.
    const crownRun = (cabin.halfWidth - fuselageSectionRadii(cabin).shoulder) / cabin.halfWidth;
    expect(crownRun).toBeGreaterThan(0.1);
    expect(crownRun).toBeLessThan(0.35);
    // On the ring: the apex and the end of the flat are at the section's top, and the flat ends
    // exactly where the shoulder begins.
    const ring = fuselageRingPoints(cabin);
    const apex = ring[SECTION_ROOF_CENTRE] as { y: number; z: number };
    const roofEnd = ring[SECTION_ROOF_RIGHT] as { y: number; z: number };
    expect(apex.y).toBeCloseTo(cabin.top, 12);
    expect(apex.z).toBeCloseTo(0, 12);
    expect(roofEnd.y).toBeCloseTo(cabin.top, 12);
    expect(roofEnd.z).toBeCloseTo(cabin.halfWidth - fuselageSectionRadii(cabin).shoulder, 12);
    // The shoulder's tangent is the top of the slab: the arc ends where the straight side starts.
    const slabTop = ring[SECTION_RIGHT_SLAB_TOP] as { y: number; z: number };
    expect(slabTop.y).toBeCloseTo(cabin.top - fuselageSectionRadii(cabin).shoulder, 12);
    expect(slabTop.z).toBeCloseTo(cabin.halfWidth, 12);
  });

  it('turns the belly under on a wide radius, with a short flat beneath it', () => {
    const { shoulder, belly } = fuselageSectionRadii(cabin);
    const bellyShare = belly / cabin.halfWidth;
    expect(bellyShare).toBeGreaterThan(0.6);
    expect(bellyShare).toBeLessThan(0.95);
    // Two radii, not one: the belly turns under more widely than the crown rolls over.
    expect(Math.abs(bellyShare - shoulder / cabin.halfWidth)).toBeGreaterThan(0.02);
    const ring = fuselageRingPoints(cabin);
    const slabBottom = ring[SECTION_RIGHT_SLAB_BOTTOM] as { y: number; z: number };
    const bellyEnd = ring[SECTION_BELLY_CENTRE - 1] as { y: number; z: number };
    const keel = ring[SECTION_BELLY_CENTRE] as { y: number; z: number };
    expect(slabBottom.y).toBeCloseTo(cabin.bottom + belly, 12);
    expect(slabBottom.z).toBeCloseTo(cabin.halfWidth, 12);
    expect(keel.y).toBeCloseTo(cabin.bottom, 12);
    expect(keel.z).toBeCloseTo(0, 12);
    // The flat belly run is short — this is the "flat belly" the brief keeps, not a floor pan.
    expect(bellyEnd.y).toBeCloseTo(cabin.bottom, 12);
    expect(bellyEnd.z / cabin.halfWidth).toBeLessThan(0.4);
  });

  it('keeps the slab side straight over the plan\'s share of the depth, at every station', () => {
    for (const t of [0.072, 0.12, 0.26, 0.36, 0.5, 0.62, 0.72, 0.88, 1.0]) {
      const section = fuselageShapeAt(DIMENSIONS, t);
      const ring = fuselageRingPoints(section);
      const top = ring[SECTION_RIGHT_SLAB_TOP] as { y: number; z: number };
      const middle = ring[SECTION_RIGHT_SLAB_MIDDLE] as { y: number; z: number };
      const bottom = ring[SECTION_RIGHT_SLAB_BOTTOM] as { y: number; z: number };
      // Three samples exactly on the section's full half width, straight up and down: a circle
      // can have no such run, which is what makes the slab slab.
      for (const point of [top, middle, bottom]) {
        expect(point.z).toBeCloseTo(section.halfWidth, 12);
      }
      expect(middle.y).toBeCloseTo((top.y + bottom.y) / 2, 12);
      // A real share of the depth, never most of it. The plan's radii are shares of the half width
      // and its own aspect is 1.6–2.3 half widths of depth, so the *straight* run is 8–16 % from the
      // cowl to the rear ramp and grows toward the short tail section; the plan's 3 %-width trace
      // reads 18–34 % because it counts the part of each arc that has not yet dropped 3 % of the
      // width.
      const share = (top.y - bottom.y) / (section.top - section.bottom);
      expect(share, `flat side at t=${t}`).toBeGreaterThan(0.05);
      expect(share, `flat side at t=${t}`).toBeLessThan(0.6);
    }
  });

  it('measures the same skin the ring draws, shoulder and belly included', () => {
    // The clearance function and the ring clamp the two radii through one helper, so the crown,
    // both tangent points, the keel and both slabs sit exactly on the skin.
    for (const t of [0.2, 0.5, 0.8]) {
      const x = DIMENSIONS.noseX - t * DIMENSIONS.length;
      const section = fuselageShapeAt(DIMENSIONS, t);
      const { shoulder, belly } = fuselageSectionRadii(section);
      const probes = [
        { x, y: section.top, z: 0 },
        { x, y: section.top - shoulder, z: section.halfWidth },
        { x, y: section.bottom + belly, z: section.halfWidth },
        { x, y: section.bottom, z: 0 },
        { x, y: 0, z: section.halfWidth },
        { x, y: 0, z: -section.halfWidth },
      ];
      for (const probe of probes) {
        expect(
          Math.abs(fuselageClearance(DIMENSIONS, probe)),
          `t=${t} at y=${probe.y.toFixed(4)} z=${probe.z.toFixed(4)}`,
        ).toBeLessThan(1e-9);
      }
    }
  });

  it('keeps the ring a mirror pair at every station, in its fixed index order', () => {
    for (const t of [0.07, 0.26, 0.5, 0.9]) {
      const ring = fuselageRingPoints(fuselageShapeAt(DIMENSIONS, t));
      expect(ring.length).toBe(FUSELAGE_SECTION_SAMPLES);
      const seen = new Set(ring.map((point) => `${point.y.toFixed(12)},${point.z.toFixed(12)}`));
      for (const point of ring) {
        expect(
          seen.has(`${point.y.toFixed(12)},${(-point.z).toFixed(12)}`),
          `t=${t} z=${point.z}`,
        ).toBe(true);
      }
    }
  });

  it('is a family, not one radius: the shoulder grows from the cowl to the tail', () => {
    // The plan's formers step from F1's 0.75 to the aft sections' 0.94, so the same table has to
    // vary the radius station by station — the property a single `corner` could not have.
    const shoulderAt = (t: number): number => {
      const section = fuselageShapeAt(DIMENSIONS, t);
      return fuselageSectionRadii(section).shoulder / section.halfWidth;
    };
    expect(shoulderAt(0.5)).toBeGreaterThan(shoulderAt(0.072));
    expect(shoulderAt(1)).toBeGreaterThan(shoulderAt(0.5));
    expect(shoulderAt(1) - shoulderAt(0.072)).toBeGreaterThan(0.2);
    // And the belly does not follow it: at the aft stations the crown is the wider of the two
    // radii, which is what the plan's aft formers draw (D: shoulder 0.88, belly 0.69).
    const aft = fuselageShapeAt(DIMENSIONS, 0.88);
    const radii = fuselageSectionRadii(aft);
    expect(radii.shoulder / aft.halfWidth).toBeGreaterThan(radii.belly / aft.halfWidth);
  });

  it('keeps the navy stripe on the slab it is painted on', () => {
    // The band straddles the belt line; with the plan's radii the flat side is narrower than it
    // was, so each station's band is clamped to the slab rather than left hanging off the skin.
    model.update(stripState(AIRCRAFT), 0, STICK);
    const stripe = model.parts.fuselageStripe.geometry.getAttribute('position');
    let outside = 0;
    for (let index = 0; index < stripe.count; index += 1) {
      const point = { x: stripe.getX(index), y: stripe.getY(index), z: stripe.getZ(index) };
      const scaled = point.z / SECTION_PROUD_FACTOR;
      const clearance = fuselageClearance(DIMENSIONS, { ...point, z: scaled });
      if (clearance > 0.0005) {
        outside += 1;
      }
    }
    expect(outside).toBe(0);
  });
});

/**
 * The owner's ruling on the three proportions the plan disagrees with.
 *
 * > "A ver aplica las tres entonces, lo que yo quiero es que se parezca lo más posible..."
 *
 * `Reference/Hostettler_Cessna_150_merged.pdf` — the Cessna 150/152 "AeroBrat", title block span 120",
 * length 86.7", wing area 2208 sq.in. — is a 3.05 m drawing, so only its **ratios** transfer to a
 * 1.22 m model. Its plan view reads the hull's width as 0.154 of the length and its side view the
 * depth as 0.140, against its own span/length of 1.384: **width 0.111 and depth 0.101 of the span**.
 * Its own area over its own span makes the chord **0.153 of the span**. On the published 1.22 m span
 * those are **0.135 m, 0.123 m and 0.187 m**, against the 0.1067 m, 0.1145 m and 0.2082 m the mesh
 * derived before. Each is declared as a ratio of the **published wingspan** and never as metres, so
 * the hull and the wing still follow a span moved in the data file.
 *
 * Three things have to survive it: the cabin's crown is still the wing's highest point, the wing
 * still fits its station (leading edge on the windshield's end, chord across the cabin), and both
 * cabin tables stay coherent — the spoken roof is one chord, and the chord is now the shorter one.
 *
 * **The divergence this round accepts, loudly.** `geometry.wingArea` (0.254 m²) stays as published
 * and the lift model reads it; the visible panel now carries the plan's 0.187 m chord, i.e. 0.228 m².
 * The drawn wing is 10.3 % smaller than the wing that flies. Re-deriving `wingArea` from the visible
 * chord would move the lift model, the stall speed and every measured band, and that is the owner's
 * separate decision (`odd/tasks/airframe-fidelity.md`, L25).
 */
describe('the plan\'s three proportions, applied to the visible mesh', () => {
  const model = buildAirframe(AIRCRAFT);
  model.update(stripState(AIRCRAFT), 0, STICK);
  const span = AIRCRAFT.geometry.wingspan;
  const { cabin, wing } = DIMENSIONS;

  it('widens the hull to the plan\'s 0.111 of the wingspan', () => {
    expect(FUSELAGE_WIDTH_TO_WINGSPAN).toBeCloseTo(0.111, 12);
    // The ratio is a share of the published span, in metres by derivation: 0.135 m here.
    expect(DIMENSIONS.fuselageWidth).toBeCloseTo(span * FUSELAGE_WIDTH_TO_WINGSPAN, 12);
    expect(DIMENSIONS.fuselageWidth).toBeCloseTo(0.135, 3);
    // Never a typed metre: a wider span widens the hull with it.
    const wider = airframeDimensions(variant({ geometry: { wingspan: 1.5 } }));
    expect(wider.fuselageWidth).toBeCloseTo(1.5 * FUSELAGE_WIDTH_TO_WINGSPAN, 12);
    // The cabin's wall continues the hull's — "el tamaño de ancho debe de ser junto al fuselaje" —
    // so the greenhouse is wider by the same share.
    expect(cabin.halfWidth).toBeCloseTo(
      (DIMENSIONS.fuselageWidth / 2) * CABIN_WIDTH_TO_FUSELAGE_WIDTH,
      9,
    );
    // And the mesh is that width, on the lofted hull and on the cabin alike.
    expect(localBox(model.parts.fuselage).max.z).toBeCloseTo(DIMENSIONS.fuselageWidth / 2, 5);
    expect(localBox(model.parts.cabin).max.z).toBeCloseTo(cabin.halfWidth, 3);
  });

  it('deepens the cabin to the plan\'s 0.101 of the wingspan', () => {
    expect(FUSELAGE_HEIGHT_TO_WINGSPAN).toBeCloseTo(0.101, 12);
    expect(DIMENSIONS.fuselageHeight).toBeCloseTo(span * FUSELAGE_HEIGHT_TO_WINGSPAN, 12);
    // 0.123 m against the 0.1145 m the published mean chord × 0.55 gave: 7.6 % deeper.
    expect(DIMENSIONS.fuselageHeight).toBeCloseTo(0.123, 3);
    // The depth the plan measures is the hull's at the cabin, and the greenhouse above the deck is
    // a share of that same depth, so it grew with it rather than staying behind.
    const station = (DIMENSIONS.noseX - cabin.stationX) / DIMENSIONS.length;
    const section = fuselageShapeAt(DIMENSIONS, station);
    expect(section.top - section.bottom).toBeCloseTo(DIMENSIONS.fuselageHeight * 0.95, 12);
    expect(cabin.height).toBeCloseTo(
      DIMENSIONS.fuselageHeight * CABIN_RISE_TO_FUSELAGE_DEPTH,
      12,
    );
    // The hull is now about as deep as it is wide — the plan's formers read 0.85–1.0 of the width,
    // where the old proportions gave 1.07 and the section was a deep box.
    const aspect = (section.top - section.bottom) / (section.halfWidth * 2);
    expect(aspect).toBeGreaterThan(0.8);
    expect(aspect).toBeLessThan(1.0);
    // The mesh: the hull's own skin at the cabin, crown to belly, is that depth.
    const ring = fuselageRingPoints(fuselageShapeAt(DIMENSIONS, 0.5));
    expect(Math.max(...ring.map((point) => point.y))).toBeCloseTo(
      DIMENSIONS.fuselageHeight * 0.45,
      12,
    );
    expect(Math.min(...ring.map((point) => point.y))).toBeCloseTo(
      -DIMENSIONS.fuselageHeight * 0.5,
      12,
    );
  });

  it('narrows the visible chord to the plan\'s 0.153 of the wingspan', () => {
    expect(WING_CHORD_TO_SPAN).toBeCloseTo(0.153, 12);
    expect(wing.rootChord).toBeCloseTo(span * WING_CHORD_TO_SPAN, 12);
    expect(wing.tipChord).toBeCloseTo(wing.rootChord, 12);
    // 0.187 m against the 0.2082 m of the published area and span.
    expect(wing.rootChord).toBeCloseTo(0.187, 3);
    // Measured on the panel's own vertices: one constant chord, in two span bands.
    const attribute = model.parts.wing.geometry.getAttribute('position');
    const chordInBand = (low: number, high: number): number => {
      let minX = Number.POSITIVE_INFINITY;
      let maxX = Number.NEGATIVE_INFINITY;
      for (let index = 0; index < attribute.count; index += 1) {
        const band = Math.abs(attribute.getZ(index)) / (span / 2);
        if (band >= low && band <= high + 1e-6) {
          minX = Math.min(minX, attribute.getX(index));
          maxX = Math.max(maxX, attribute.getX(index));
        }
      }
      return maxX - minX;
    };
    expect(chordInBand(0.1, 0.3)).toBeCloseTo(span * WING_CHORD_TO_SPAN, 3);
    expect(chordInBand(0.7, 0.8)).toBeCloseTo(span * WING_CHORD_TO_SPAN, 3);
    // The ailerons and the paint follow the same chord, because they are built from the planform.
    expect(DIMENSIONS.aileron.chordFraction).toBeGreaterThan(0.25);
    expect(DIMENSIONS.aileron.chordFraction).toBeLessThan(0.33);
  });

  it('flags the visible wing as smaller than the wing the physics flies', () => {
    // ⚠ The visible panel's area, from the plan's chord: 0.228 m². This is *not* `wingArea`.
    expect(wing.area).toBeCloseTo(span * span * WING_CHORD_TO_SPAN, 9);
    // The published area is untouched and is what the lift model reads, so the two numbers now
    // disagree by 10.3 % — accepted for visual fidelity, recorded rather than hidden.
    expect(AIRCRAFT.geometry.wingArea).toBe(0.254);
    expect(wing.area).toBeLessThan(AIRCRAFT.geometry.wingArea);
    expect((AIRCRAFT.geometry.wingArea - wing.area) / AIRCRAFT.geometry.wingArea).toBeCloseTo(
      0.103,
      2,
    );
    // The published mean chord still sets the section's thickness, which is why the drawn section
    // reads 11 % of its own chord; and the physics' mean chord is still area/span, unchanged.
    expect(wing.thickness).toBeCloseTo(
      (AIRCRAFT.geometry.wingArea / AIRCRAFT.geometry.wingspan) * 0.1,
      12,
    );
    expect(AIRCRAFT.geometry.wingArea / AIRCRAFT.geometry.wingspan).toBeCloseTo(0.2082, 4);
  });

  it('keeps the cabin\'s crown on the wing\'s highest point, and the wing on its station', () => {
    const cabinBox = localBox(model.parts.cabin);
    const wingBox = localBox(model.parts.wing);
    // One level, at the new width, depth and chord: the crown is still the wing's top surface.
    expect(Math.abs(cabinBox.max.y - wingBox.max.y)).toBeLessThan(0.002);
    expect(cabin.roofY).toBeCloseTo(wingBox.max.y, 3);
    // The leading edge is still the windshield's end, and the whole chord still lands across the
    // cabin: from the roof's front station to aft of the roof's rear one (exactly on it under the
    // spoken table, whose roof is one chord).
    expect(wing.leadingEdgeX).toBeCloseTo(cabin.roofFrontX, 9);
    const trailing = wing.leadingEdgeX - wing.rootChord;
    expect(trailing).toBeLessThanOrEqual(cabin.roofRearX + 1e-9);
    expect(trailing).toBeGreaterThan(DIMENSIONS.tailX);
    // The wing's root is still inside the cabin's volume: the stack deck → cabin → wing is unbroken.
    expect(wingBox.min.y).toBeGreaterThan(cabin.deckY);
    expect(wingBox.min.y).toBeLessThan(cabin.roofY);
  });

  it('keeps both cabin tables coherent under the shorter chord', () => {
    // The spoken roof is one chord by rule ("la cabina … tiene como largo el tamaño del ala"), so
    // the plan's shorter chord shortens it: 0.2918 + 0.1971 = 0.4889 L, where it recorded 0.5116 L
    // against the published 0.2082 m chord. The table records the same arithmetic it always did.
    const spoken = CABIN_LAYOUTS.spoken;
    expect(spoken.roofIsChord).toBe(true);
    expect(spoken.roofRear).toBeCloseTo(spoken.roofFront + wing.rootChord / DIMENSIONS.length, 3);
    // Both tables still order their stations, and the wing's chord still covers the roof.
    for (const [name, layout] of Object.entries(CABIN_LAYOUTS)) {
      expect(layout.frontRamp, name).toBeLessThan(layout.roofFront);
      expect(layout.wingLeadingEdge, name).toBe(layout.roofFront);
      expect(layout.roofFront, name).toBeLessThan(layout.roofRear ?? NaN);
      expect(layout.roofRear ?? NaN, name).toBeLessThan(layout.rearRamp);
      expect(layout.wingLeadingEdge + wing.rootChord / DIMENSIONS.length, name).toBeGreaterThan(
        layout.roofRear ?? NaN,
      );
    }
  });
});

describe('the wing sits on its own level above a flush cabin', () => {
  const model = buildAirframe(AIRCRAFT);
  model.update(stripState(AIRCRAFT), 0, STICK);

  it('carries the wing on the cabin roof, with no gap and no pedestal', () => {
    const wing = localBox(model.parts.wing);
    const cabinBox = localBox(model.parts.cabin);
    const fuselage = localBox(model.parts.fuselage);
    // The cabin is still a visible volume above the fuselage's top line…
    expect(cabinBox.max.y - fuselage.max.y).toBeGreaterThan(DIMENSIONS.fuselageHeight * 0.3);
    // …and the wing's top is the cabin's top, so the wing fairings out of the roof.
    expect(Math.abs(wing.max.y - cabinBox.max.y)).toBeLessThan(0.002);
    expect(wing.min.y).toBeGreaterThan(DIMENSIONS.cabin.deckY);
    expect(wing.min.y).toBeLessThan(DIMENSIONS.cabin.roofY);
  });

  it('follows the raised wing with its struts', () => {
    const struts = DIMENSIONS.struts;
    const wing = localBox(model.parts.wing);
    for (const strut of struts) {
      // A strut's tip is on the wing's underside, above the fuselage's top line.
      expect(strut.tip.y).toBeGreaterThan(DIMENSIONS.fuselageHeight / 2);
      expect(strut.tip.y).toBeLessThanOrEqual(wing.max.y);
    }
    const boxes = localBox(model.parts.wingStruts);
    expect(boxes.max.y).toBeGreaterThan(DIMENSIONS.fuselageHeight / 2);
  });
});

describe('the finished detail the photographs show', () => {
  const model = buildAirframe(AIRCRAFT);
  model.update(stripState(AIRCRAFT), 0, STICK);

  /** The colour attribute's distinct colours, as hex, for a tinted mesh. */
  function coloursOf(mesh: Mesh): string[] {
    const attribute = mesh.geometry.getAttribute('color');
    const seen = new Set<string>();
    for (let index = 0; index < attribute.count; index += 1) {
      seen.add(
        `${attribute.getX(index).toFixed(3)},${attribute.getY(index).toFixed(3)},${attribute.getZ(index).toFixed(3)}`,
      );
    }
    return [...seen];
  }

  it('draws the wingtip checkers as geometry, not as a texture', () => {
    const checkers = model.parts.wingTipCheckers;
    const colours = coloursOf(checkers);
    // Black and white squares: two colours, and neither is a pale tint of the other.
    expect(colours.length).toBeGreaterThanOrEqual(2);
    const lumas = colours.map((colour) => {
      const [r, g, b] = colour.split(',').map(Number) as [number, number, number];
      return 0.2 * r + 0.7 * g + 0.1 * b;
    });
    expect(Math.max(...lumas)).toBeGreaterThan(0.5);
    expect(Math.min(...lumas)).toBeLessThan(0.15);

    // On both tips, above and below each wing, inside the tip region.
    const box = localBox(checkers);
    const semi = DIMENSIONS.wing.span / 2;
    expect(box.min.z).toBeLessThan(-semi * 0.75);
    expect(box.max.z).toBeGreaterThan(semi * 0.75);
    // Both surfaces are painted, measured against the wing's *local* mid plane at the
    // checker block — the dihedral lifts it outboard.
    const blockInnerZ = semi - DIMENSIONS.wing.tipChord * CHECKER_SPAN_TO_TIP_CHORD;
    const localMid =
      DIMENSIONS.wing.midPlaneY + Math.tan(WING_DIHEDRAL_RAD) * blockInnerZ;
    expect(box.min.y).toBeLessThan(localMid);
    expect(box.max.y).toBeGreaterThan(localMid);

    // A grid, not two slabs: the checker block is cut into cells, so it has more
    // triangles than a pair of quads could.
    const triangles = checkers.geometry.getAttribute('position').count / 3;
    expect(triangles).toBeGreaterThanOrEqual(32);
  });

  it('frames the glazing with mullions and the roof band', () => {
    const frame = localBox(model.parts.canopyFrame);
    const canopy = localBox(model.parts.canopy);
    // The frame wraps the glass from its front edge to its rear one.
    expect(frame.min.x).toBeLessThanOrEqual(canopy.min.x + 1e-6);
    expect(frame.max.x).toBeGreaterThanOrEqual(canopy.max.x - 1e-6);
    // A member at the canopy's front and at its rear: the windshield header and the
    // rear post, each a narrow band across the glazing.
    const attribute = model.parts.canopyFrame.geometry.getAttribute('position');
    const nearX = (x: number): number => {
      let count = 0;
      for (let index = 0; index < attribute.count; index += 1) {
        if (Math.abs(attribute.getX(index) - x) < 0.006) {
          count += 1;
        }
      }
      return count;
    };
    expect(nearX(canopy.max.x)).toBeGreaterThan(3);
    expect(nearX(canopy.min.x)).toBeGreaterThan(3);
    // The roof band runs across the top of the section, over the cabin's centreline.
    let onRoof = 0;
    for (let index = 0; index < attribute.count; index += 1) {
      if (
        Math.abs(attribute.getZ(index)) < DIMENSIONS.fuselageWidth * 0.4 &&
        attribute.getY(index) > frame.max.y - 0.002
      ) {
        onRoof += 1;
      }
    }
    expect(onRoof).toBeGreaterThan(0);
  });

  it('marks the joints and panel lines the photographs show', () => {
    const lines = model.parts.panelLines;
    const attribute = lines.geometry.getAttribute('position');
    const xs = Array.from({ length: attribute.count }, (_u, index) => attribute.getX(index));

    // The two-section fuselage's seam, and the cowl's panel line: each a band that
    // goes all the way round the fuselage.
    for (const stationFraction of [0.62, 0.2]) {
      const x = DIMENSIONS.noseX - stationFraction * DIMENSIONS.length;
      const near = xs.filter((value) => Math.abs(value - x) < 0.01).length;
      expect(near, `panel line at t=${stationFraction}`).toBeGreaterThan(8);
    }
    // Proud of the fuselage, and thin: a line, not a slab.
    const box = localBox(lines);
    expect(box.max.z).toBeGreaterThan(DIMENSIONS.fuselageWidth / 2);
    expect(box.max.x - box.min.x).toBeLessThan(DIMENSIONS.length * 0.95);

    // The struts carry fittings at both ends, and the gear carries its collars, all
    // merged into the meshes that already existed.
    expect(model.parts.wingStruts.geometry.getAttribute('position').count).toBeGreaterThan(
      DIMENSIONS.struts.length * 36,
    );
  });

  it('fits the powerplant and the small external hardware', () => {
    const hardware = model.parts.externalHardware;
    const colours = coloursOf(hardware);
    expect(colours.length).toBeGreaterThanOrEqual(2);

    const box = localBox(hardware);
    // The spinner backplate and the cowl's intake are at the nose; the pitot hangs
    // under the wing; the antenna is on the fuselage's top, aft of the cabin.
    expect(box.max.x).toBeGreaterThan(DIMENSIONS.propeller.stationX);
    expect(box.max.y).toBeGreaterThan(DIMENSIONS.cabin.roofY - 0.01);
    // It spans the airframe from the tail lens's fairing to the spinner's plate.
    expect(box.min.x).toBeLessThan(DIMENSIONS.tailX + 0.02);
    // The tail lens's fairing sits on the fin's trailing edge, inside the published length.
    expect(box.min.x).toBeGreaterThanOrEqual(DIMENSIONS.tailX);

    const attribute = hardware.geometry.getAttribute('position');
    // The pitot hangs outboard, under the wing's own skin at its station: the wing's
    // geometry is in the airframe's axes, so its lowest vertex there is the answer.
    const pitotStation = DIMENSIONS.wing.span * 0.2;
    const wingSkin = model.parts.wing.geometry.getAttribute('position');
    let underside = Number.POSITIVE_INFINITY;
    for (let index = 0; index < wingSkin.count; index += 1) {
      if (Math.abs(Math.abs(wingSkin.getZ(index)) - pitotStation) < 0.02) {
        underside = Math.min(underside, wingSkin.getY(index));
      }
    }
    expect(Number.isFinite(underside)).toBe(true);

    let pitot = 0;
    let antenna = 0;
    for (let index = 0; index < attribute.count; index += 1) {
      const x = attribute.getX(index);
      const y = attribute.getY(index);
      const z = attribute.getZ(index);
      // The pitot hangs outboard under the wing, ahead of its leading edge.
      if (
        Math.abs(Math.abs(z) - pitotStation) < 0.02 &&
        x > DIMENSIONS.wing.leadingEdgeX - 0.01 &&
        y <= underside + 0.001
      ) {
        pitot += 1;
      }
      // The antenna stands on the cabin roof, on the centreline, aft of the glazing.
      if (
        Math.abs(z) < 0.01 &&
        x < DIMENSIONS.canopy.stationX &&
        y > DIMENSIONS.cabin.deckY - 0.004
      ) {
        antenna += 1;
      }
    }
    expect(pitot).toBeGreaterThan(0);
    expect(antenna).toBeGreaterThan(0);
  });

  it('keeps the detail pass inside the declared triangle ceiling', () => {
    /** Triangles of the assembled model, counting an indexed geometry's index and not its vertices. */
    const trianglesOf = (assembled: ReturnType<typeof buildAirframe>): number => {
      let total = 0;
      assembled.group.traverse((object) => {
        const mesh = object as Mesh;
        if (mesh.geometry === undefined) {
          return;
        }
        const index = mesh.geometry.getIndex();
        total += Math.floor(
          (index === null ? mesh.geometry.getAttribute('position').count : index.count) / 3,
        );
      });
      return total;
    };

    // S7 fixes a triangle budget per aircraft and T3 of `realism-pass.md` declares the ceiling the
    // finishing pass has to stay under: 1.8× the T1 baseline. The measured counts are pinned beside
    // them, so a later round sees how much of the headroom its geometry spent.
    for (const [label, assembled, baseline, ceiling, measured] of [
      ['Ranger', model, 7990, 14400, 8198],
      ['Cub', buildAirframe(PA18), 9318, 16800, 9594],
    ] as const) {
      const triangles = trianglesOf(assembled);
      expect(triangles, `${label} triangle count`).toBe(measured);
      expect(triangles, `${label} ceiling`).toBeLessThanOrEqual(ceiling);
      // And the finishing is not allowed to be a subdivision pass: it may not spend more than a
      // tenth of the baseline on chamfers and normals, which is what it spent here.
      expect(triangles / baseline, `${label} growth over the baseline`).toBeLessThan(1.1);
    }

    let meshes = 0;
    model.group.traverse((object) => {
      const mesh = object as Mesh;
      if (mesh.geometry === undefined) {
        return;
      }
      meshes += 1;
    });
    expect(meshes).toBeLessThanOrEqual(34);
  });
});

describe('the proportions, as measured against the photographs', () => {
  const dimensions = DIMENSIONS;

  it('states every ratio and where it comes from', () => {
    const ratios = {
      // The cabin's depth against the overall length: the builder's plan's 0.101 of the span, which
      // on the published length is 0.130 (it was 0.121 at the published mean chord x 0.55).
      cabinDepth: dimensions.fuselageHeight / dimensions.length,
      // The wing's one chord against the length: the plan's 0.153 of the span, and a rectangle.
      wingRootChord: dimensions.wing.rootChord / dimensions.length,
      // Where the wing's leading edge sits behind the spinner, as a fraction of the
      // length: published CG position and length.
      wingLeadingEdge: (dimensions.noseX - dimensions.wing.leadingEdgeX) / dimensions.length,
      // The tailplane's span against the wing's: both published.
      tailplaneSpan: dimensions.tailplane.span / dimensions.wing.span,
      // The fin's visible height against the cabin's depth: published tail area and
      // span, against the declared fuselage depth.
      finOverCabin:
        (dimensions.fin.height - (fuselageTopAt(dimensions, dimensions.tailX) - dimensions.fin.baseY)) /
        dimensions.fuselageHeight,
      // The nose leg's visible length against a main leg's: from the fuselage's own
      // surface at each station down to the axles.
      noseLegOverMainLeg:
        (dimensions.gear.axleY + fuselageTopAt(dimensions, dimensions.gear.thirdStationX)) /
        (dimensions.gear.axleY + fuselageTopAt(dimensions, dimensions.gear.mainStationX)),
      // The glazing's height against the cabin's depth: the waist to the roof.
      glazingOverCabin: (dimensions.fuselageHeight / 2 - 0.0155) / dimensions.fuselageHeight,
      // The cabin's crown against the wing's top: zero, because they are the same level.
      crownOverWing: 0,
    };

    expect(ratios.cabinDepth).toBeCloseTo(0.13, 2);
    // A rectangle: the one chord is the plan's 0.153 of the span = 0.187 m, i.e. 0.197 of the
    // length, where the published area and span would give 0.2082 m = 0.220 (L25).
    expect(ratios.wingRootChord).toBeCloseTo(0.197, 2);
    expect(dimensions.wing.rootChord).toBeCloseTo(
      AIRCRAFT.geometry.wingspan * WING_CHORD_TO_SPAN,
      9,
    );
    // The wing's leading edge is the selected table's station behind the spinner, and in both
    // tables that station is the front ramp's top: 0.3000 L under the reference layout, 0.2918
    // under the spoken one. The published CG-to-leading-edge 0.055 m is in both.
    expect(ratios.wingLeadingEdge).toBeCloseTo(LAYOUT.wingLeadingEdge, 6);
    expect(ratios.tailplaneSpan).toBeCloseTo(0.344, 3);
    expect(ratios.finOverCabin).toBeGreaterThan(1.4);
    expect(ratios.finOverCabin).toBeLessThan(1.9);
    // With the owner's placement the nose leg stands under the cabin, where the fuselage is
    // deep, so its visible length is now *shorter* than a main leg's (0.97) instead of the
    // photographs' 1.3-1.6 — recorded as a miss rather than tuned. The unit he measured is
    // 63.5 mm tall; the model shows 47.7 mm, because the axle is 105 mm below the CG and the
    // belly at that station is 57 mm below it.
    expect(ratios.noseLegOverMainLeg).toBeGreaterThan(0.9);
    expect(ratios.noseLegOverMainLeg).toBeLessThan(1.1);
    // The owner's measured unit lives in the data file as the nose gear's box; the validated
    // airframe does not carry it (no core type change this round), so the file is the record.
    const gearBox = (JSON.parse(RAW) as { gear: { noseGearBox: Record<string, number> } }).gear
      .noseGearBox;
    expect(gearBox.foreAft).toBeCloseTo(0.0508, 4);
    expect(gearBox.height).toBeCloseTo(0.0635, 4);
    expect(gearBox.across).toBeCloseTo(0.0508, 4);
    expect(ratios.glazingOverCabin).toBeGreaterThan(0.3);
    expect(ratios.glazingOverCabin).toBeLessThan(0.45);
    // The cabin's highest point *is* the wing's highest point: no step left at all. (The
    // geometry's own measurement is in "the wing is a rectangle and the cabin reaches its top".)
    expect(dimensions.cabin.roofY).toBeGreaterThan(dimensions.wing.midPlaneY);
    expect(ratios.crownOverWing).toBe(0);
  });
});

describe('the shapes the photographs settle', () => {
  const model = buildAirframe(AIRCRAFT);

  it('squares the wingtips instead of rounding them elliptically', () => {
    const wing = DIMENSIONS.wing;
    const semi = wing.span / 2;
    const tipChord = panelChordAt(wing, semi);
    // A squared tip keeps most of its chord to the very end; the ellipse this
    // replaced had 12 % of it there and 60 % at 98 % of the semi-span.
    expect(tipChord).toBeGreaterThan(wing.tipChord * 0.5);
    expect(panelChordAt(wing, semi * 0.98)).toBeGreaterThan(wing.tipChord * 0.85);
    // The corner is rounded by pulling the leading edge back over the last few
    // centimetres, not by cutting the chord away.
    const corner = semi * 0.995;
    expect(panelPlanformAt(wing, corner).leadingX).toBeGreaterThanOrEqual(
      panelPlanformAt(wing, semi).leadingX,
    );
    expect(panelPlanformAt(wing, semi).leadingX).toBeLessThan(wing.leadingEdgeX);
    // And the tailplane's tips are squared the same way.
    const tail = DIMENSIONS.tailplane;
    expect(panelChordAt(tail, tail.span / 2)).toBeGreaterThan(tail.tipChord * 0.5);
  });

  it('sweeps the fin leading edge back and leaves the trailing edge vertical', () => {
    const fin = DIMENSIONS.fin;
    // The taper comes from the sweep: the leading edge moves aft by exactly the
    // chord the tip loses, so the trailing edge — and the rudder's hinge — is a
    // straight vertical line, which is what the photographs show.
    expect(finLeadingEdgeAt(fin, 1)).toBeCloseTo(
      finLeadingEdgeAt(fin, 0) - (fin.rootChord - fin.tipChord),
      12,
    );
    expect(finLeadingEdgeAt(fin, 0)).toBeGreaterThan(finLeadingEdgeAt(fin, 1));
    expect(finTrailingEdgeAt(fin, 1)).toBeCloseTo(finTrailingEdgeAt(fin, 0), 12);
    expect(finTrailingEdgeAt(fin, 0)).toBeCloseTo(DIMENSIONS.tailX, 9);
    // The dorsal fillet is small, as in `Tres cuartos lateral.jpg`.
    const finBox = localBox(model.parts.fin);
    expect(finBox.max.x - fin.leadingEdgeX).toBeLessThan(fin.rootChord * 0.6);
    // Squared top: the plate's top edge carries nearly the whole tip chord.
    expect(finBox.max.y - finBox.min.y).toBeCloseTo(fin.height, 5);
  });

  it('carries a pair of struts per side that meet the wing as a V', () => {
    // `Tres cuartos lateral.jpg` and the underside view show two slim braces a
    // side, near-vertical, meeting the wing at about mid-span.
    expect(DIMENSIONS.struts.length).toBe(4);
    for (const side of [-1, 1]) {
      const pair = DIMENSIONS.struts.filter((strut) =>
        side < 0 ? strut.root.z < 0 : strut.root.z > 0,
      );
      expect(pair.length).toBe(2);
      const [first, second] = pair as [(typeof pair)[number], (typeof pair)[number]];
      // A V: one point on the wing, two roots fore and aft of each other.
      expect(first.tip.x).toBeCloseTo(second.tip.x, 12);
      expect(first.tip.y).toBeCloseTo(second.tip.y, 12);
      expect(first.tip.z).toBeCloseTo(second.tip.z, 12);
      expect(Math.abs(first.root.x - second.root.x)).toBeGreaterThan(0.03);
      // About mid-span, from the lower fuselage.
      expect(Math.abs(first.tip.z)).toBeGreaterThan(DIMENSIONS.wing.span * 0.2);
      expect(Math.abs(first.tip.z)).toBeLessThan(DIMENSIONS.wing.span * 0.35);
      // "Near-vertical" is what the side view shows: the brace runs a long way up
      // and only a little fore-and-aft. From the front it is a shallow diagonal,
      // because mid-span is 0.30 m out from a 0.04 m-wide fuselage.
      expect(Math.abs(first.tip.x - first.root.x)).toBeLessThan(0.1);
      expect(Math.abs(first.tip.x - first.root.x)).toBeLessThan(Math.abs(first.tip.y - first.root.y));
    }
  });

  it('builds the tyre and hub out of the published wheel radius', () => {
    // `Tren de aterrizaje-Vista inferior.jpg`: a plain black tyre on a light hub.
    const radius = AIRCRAFT.gear.wheelRadius;
    const tyre = localBox(model.thirdWheel);
    const hub = localBox(model.thirdWheelHub);
    const tyreDiameter = tyre.max.y - tyre.min.y;
    const hubDiameter = hub.max.y - hub.min.y;
    expect(hubDiameter / tyreDiameter).toBeCloseTo(WHEEL_HUB_RADIUS_TO_RADIUS, 3);
    expect(tyreDiameter).toBeGreaterThan(2 * radius - 1e-6);
    expect(tyreDiameter).toBeLessThan(2 * radius + 1e-6);
  });

  it('rakes the gear forward, so each leg attaches aft of its axle', () => {
    // Both the side view and the underside show the legs sloping forward and
    // outward down to the axles; the axle stations are the core's and do not move.
    const gear = model.parts.mainGear.geometry.getAttribute('position');
    let topX = 0;
    let tops = 0;
    const axleY = DIMENSIONS.gear.axleY;
    for (let index = 0; index < gear.count; index += 1) {
      if (gear.getY(index) > axleY + 0.02) {
        topX += gear.getX(index);
        tops += 1;
      }
    }
    expect(tops).toBeGreaterThan(0);
    expect(topX / tops).toBeLessThan(DIMENSIONS.gear.mainStationX);
    // The nose leg does the same, with its axle on the core's contact point.
    const nose = model.parts.mainGear.parent === null ? model.steer : model.steer;
    const leg = nose.children[0] as Mesh;
    const noseLeg = leg.geometry.getAttribute('position');
    let noseTopX = 0;
    let noseTops = 0;
    for (let index = 0; index < noseLeg.count; index += 1) {
      if (noseLeg.getY(index) > axleY + 0.03) {
        noseTopX += noseLeg.getX(index);
        noseTops += 1;
      }
    }
    expect(noseTops).toBeGreaterThan(0);
    expect(noseTopX / noseTops).toBeLessThan(0);
  });

  it('paints the red original from the photographs', () => {
    const colourOf = (part: keyof typeof model.parts): number =>
      ((model.parts[part].material as MeshStandardMaterial).color as Color).getHex();

    // Red fin, white wing and tailplane, black propeller with white tips.
    const fin = new Color(colourOf('fin'));
    expect(fin.r).toBeGreaterThan(fin.g * 3);
    expect(fin.r).toBeGreaterThan(fin.b * 3);
    for (const part of ['wing', 'tailplane'] as const) {
      const colour = new Color(colourOf(part));
      expect(colour.r, part).toBeGreaterThan(0.7);
      expect(colour.g, part).toBeGreaterThan(0.7);
      expect(colour.b, part).toBeGreaterThan(0.7);
    }
    const blades = model.propeller.children.find(
      (child) => child.name === 'propellerBlades',
    ) as Mesh;
    const bladeColour = new Color((blades.material as MeshStandardMaterial).color.getHex());
    expect(bladeColour.r).toBeLessThan(0.2);
    // Black blades with white tips, and the tips turn with them.
    const tip = new Color(colourOf('propellerTips'));
    expect(Math.min(tip.r, tip.g, tip.b)).toBeGreaterThan(0.7);
    expect(model.propeller.getObjectByName('propellerTips')).toBe(model.parts.propellerTips);

    // The blue accent stripe along the fuselage side.
    const stripe = new Color(colourOf('fuselageStripe'));
    expect(stripe.b).toBeGreaterThan(stripe.r);
    expect(stripe.b).toBeGreaterThan(stripe.g);

    // The fuselage's own two-tone: red above the belt line, white below, a light
    // spinner ahead of the propeller disc.
    const fuselage = model.parts.fuselage.geometry;
    const positions = fuselage.getAttribute('position');
    const colours = fuselage.getAttribute('color');
    expect(colours).toBeDefined();
    const beltTolerance = 1e-9;
    for (let index = 0; index < positions.count; index += 1) {
      const x = positions.getX(index);
      const y = positions.getY(index);
      const r = colours.getX(index);
      const g = colours.getY(index);
      const b = colours.getZ(index);
      if (x > DIMENSIONS.propeller.stationX) {
        // The spinner is light, not red: `Morro.jpg`.
        expect(Math.min(r, g, b), 'spinner').toBeGreaterThan(0.5);
      } else if (y > beltTolerance) {
        // Red above the belt: a red channel well ahead of the other two, and never
        // so dark that it would read as brown.
        expect(r, `red above the belt at y=${y}`).toBeGreaterThan(g * 2);
        expect(r).toBeGreaterThan(0.3);
      } else {
        expect(Math.min(r, g, b), `white below the belt at y=${y}`).toBeGreaterThan(0.5);
      }
    }

    // The stripe is a band per side, not a web across the fuselage: nothing that paints
    // two sides of the hull may have a triangle joining them. (`canopyFrame` is not in
    // this list on purpose: its drip rail runs across the cabin's roof as one member.)
    for (const part of ['fuselageStripe'] as const) {
      const geometry = model.parts[part].geometry;
      const attribute = geometry.getAttribute('position');
      const zs = Array.from({ length: attribute.count }, (_unused, index) =>
        attribute.getZ(index),
      );
      expect(Math.min(...zs), part).toBeLessThan(-0.02);
      expect(Math.max(...zs), part).toBeGreaterThan(0.02);
      let crossing = 0;
      for (let index = 0; index + 2 < attribute.count; index += 3) {
        const triangle = [zs[index], zs[index + 1], zs[index + 2]] as number[];
        if (Math.max(...triangle) > 0.02 && Math.min(...triangle) < -0.02) {
          crossing += 1;
        }
      }
      expect(crossing, `${part} bridges the fuselage's centreline`).toBe(0);
    }

    // The canopy is dark glazing with a dark frame, as in every photograph.
    const canopy = new Color(colourOf('canopy'));
    expect(Math.max(canopy.r, canopy.g, canopy.b)).toBeLessThan(0.35);
    // The frame carries the body colour — the dark belongs to the panes (his point 6).
    const frame = new Color(colourOf('canopyFrame'));
    expect(frame.r).toBeGreaterThan(frame.g * 3);
    expect(frame.r).toBeGreaterThan(frame.b * 3);
  });
});

describe('the compromise the published length forces', () => {
  it('keeps the visible airframe on the published length and the physics on its own tail arm', () => {
    // The data file's stations and its published length cannot both be true
    // (slice 1's finding). The visible model obeys the published length; the
    // physics keeps `horizontalTailMomentArm`. This pins that the renderer did not
    // quietly lengthen the airframe to match the tail arm.
    const model = buildAirframe(AIRCRAFT);
    expect(model.dimensions.length).toBe(AIRCRAFT.geometry.overallLength);
    expect(AIRCRAFT.tailGeometry.horizontalTailMomentArm).toBeGreaterThan(0.5);
    const box = verticesBox(model.parts.fuselage);
    expect(box.max.x).toBeCloseTo(DIMENSIONS.noseX, 4);
    const tail = modelBox(model.parts.tailplane);
    // The visual tail arm, CG to the tailplane's quarter chord, is the airframe's own, and it is
    // *derived* here rather than compared against the physics' arm: the panel's trailing edge is
    // one tip chord behind its leading edge, so that station plus a quarter of the panel's box is
    // the quarter chord the mesh carries. The band this replaces was the spoken anchor's
    // coincidence (0.9–1.15 × the 0.55 m moment arm; the spoken layout landed at 0.557 m, 1.01 ×).
    // Under the reference anchor, with the wing's leading edge on the roof's front station, the
    // same arithmetic gives 0.5490 m = 1.00 × the moment arm, and the remaining gap is L2's
    // compromise, printed rather than clamped by stretching the airframe.
    const quarterChord = tail.min.x + (tail.max.x - tail.min.x) * 0.25;
    expect(Math.abs(quarterChord)).toBeCloseTo(
      -(DIMENSIONS.tailplane.leadingEdgeX - DIMENSIONS.tailplane.tipChord * 0.75),
      3,
    );
    // The tail tip is where the published length and the layout's anchor put it…
    expect(Math.abs(DIMENSIONS.tailX)).toBeCloseTo(
      DIMENSIONS.length -
        AIRCRAFT.mass.cgFromLeadingEdge.nominal -
        LAYOUT.wingLeadingEdge * DIMENSIONS.length,
      9,
    );
    // …and the compromise is an inequality, true of both tables: the moment arm plus the
    // tailplane's own root chord is more fuselage than the published length has behind the wing's
    // leading edge, so no visible airframe of this length can have the physics' arm.
    expect(AIRCRAFT.tailGeometry.horizontalTailMomentArm).toBeGreaterThan(0.5);
    expect(
      AIRCRAFT.tailGeometry.horizontalTailMomentArm + DIMENSIONS.tailplane.rootChord,
    ).toBeGreaterThan(Math.abs(DIMENSIONS.tailX));
    expect(Math.abs(quarterChord)).toBeLessThan(Math.abs(DIMENSIONS.tailX));
  });
});

/**
 * The second aircraft is built from its own shapes, and both models are finite.
 *
 * T4's seam is a shape profile per airframe (`src/render/geometry.ts`), and the check that
 * matters on the assembled model is that the Cub is not a Cub-proportioned Ranger: its
 * parts come out of its own profile — a boxy cabin, a wing on the roof, a round cowl, a
 * single-colour livery and no checker block — while the Ranger keeps every shape it had.
 * The finite check is the one the gear's `NaN` round taught: a mesh with a non-finite
 * vertex is a console warning and a hole in the model, never an error, so it is asserted
 * over every part of both aircraft here.
 */
describe('both airframes are assembled from their own shapes', () => {
  const ranger = buildAirframe(AIRCRAFT);
  const cub = buildAirframe(PA18);

  /** Every mesh of a model, as the model's own parts plus the groups it mounts them on. */
  function meshesOf(model: ReturnType<typeof buildAirframe>): Mesh[] {
    const meshes: Mesh[] = [];
    model.group.traverse((object) => {
      if ((object as Mesh).isMesh === true) {
        meshes.push(object as Mesh);
      }
    });
    return meshes;
  }

  it('emits no non-finite vertex anywhere on either aircraft', () => {
    for (const model of [ranger, cub]) {
      const meshes = meshesOf(model);
      expect(meshes.length).toBeGreaterThan(20);
      for (const part of meshes) {
        const attribute = part.geometry.getAttribute('position');
        expect(attribute, part.name).toBeDefined();
        for (let index = 0; index < attribute.count; index += 1) {
          expect(Number.isFinite(attribute.getX(index)), part.name).toBe(true);
          expect(Number.isFinite(attribute.getY(index)), part.name).toBe(true);
          expect(Number.isFinite(attribute.getZ(index)), part.name).toBe(true);
        }
      }
    }
  });

  it('draws every part of both models, except the Cub\'s checker block', () => {
    const count = (model: ReturnType<typeof buildAirframe>, part: AirframePartName): number =>
      model.parts[part].geometry.getAttribute('position').count;
    for (const part of Object.keys(ranger.parts) as AirframePartName[]) {
      expect(count(ranger, part), part).toBeGreaterThan(0);
    }
    for (const part of Object.keys(cub.parts) as AirframePartName[]) {
      if (part === 'wingTipCheckers') {
        continue;
      }
      expect(count(cub, part), part).toBeGreaterThan(0);
    }
    // The Cub is single-colour: its checker part exists (every model has the same named
    // parts, so a reader can look one up) and holds no geometry at all.
    expect(count(cub, 'wingTipCheckers')).toBe(0);
    expect(count(ranger, 'wingTipCheckers')).toBeGreaterThan(0);
  });

  it('carries each model the profile its airframe declares', () => {
    expect(ranger.dimensions.profile.label).toBe('Ranger V2 1220');
    expect(cub.dimensions.profile.label).toBe('PA-18 Super Cub 1700');
    // Not one set of shapes at two scales: the hulls are different sections, the cabins are
    // different volumes, and the tail is the drawing's.
    expect(cub.dimensions.fuselageWidth).not.toBeCloseTo(
      (ranger.dimensions.fuselageWidth / AIRCRAFT.geometry.wingspan) * PA18.geometry.wingspan,
      3,
    );
    // 0.343: the greenhouse's rise over the hull, lower than the 0.469 the taller crown had, because
    // `L13` set the crown by the wing's top line (the drawing's own 0.1416 m).
    expect(cub.dimensions.cabin.height / cub.dimensions.fuselageHeight).toBeCloseTo(0.343, 4);
    expect(ranger.dimensions.cabin.height / ranger.dimensions.fuselageHeight).toBeCloseTo(0.42, 9);
    expect(cub.dimensions.wing.midPlaneY).toBeGreaterThan(cub.dimensions.cabin.roofY);
    expect(ranger.dimensions.wing.midPlaneY).toBeLessThan(ranger.dimensions.cabin.roofY);
  });

  it('fits the Cub inside the span and the length its own data publishes', () => {
    // The assembled model, not the wing alone: FMS's 1.700 m span and 1.136 m length are what
    // the whole airframe has to sit inside, and its lights have to be scaled so they do not
    // push past them — the taildragger's balloon tyres are twice the Ranger's, so a lamp sized
    // as a share of *them* would widen the model past its own published span.
    const cubBox = verticesBox(cub.group);
    expect(cubBox.max.z - cubBox.min.z).toBeCloseTo(PA18.geometry.wingspan, 5);
    expect(cubBox.max.x - cubBox.min.x).toBeCloseTo(PA18.geometry.overallLength, 5);
    const rangerBox = verticesBox(ranger.group);
    expect(rangerBox.max.z - rangerBox.min.z).toBeCloseTo(AIRCRAFT.geometry.wingspan, 5);
  });

  it('paints the Cub its own single colour, with its own trim', () => {
    const colourOf = (part: AirframePartName): number =>
      ((cub.parts[part].material as MeshStandardMaterial).color as Color).getHex();
    // The fin, the cabin frame and the accent band are the Cub's palette, not the Ranger's.
    expect(colourOf('fin')).toBe(cub.dimensions.profile.livery.body);
    expect(colourOf('canopyFrame')).toBe(cub.dimensions.profile.livery.body);
    expect(colourOf('fuselageStripe')).toBe(cub.dimensions.profile.livery.accent);
    expect(colourOf('fin')).not.toBe(
      ((ranger.parts.fin.material as MeshStandardMaterial).color as Color).getHex(),
    );
  });
});

/**
 * F6 on the assembled model: the greenhouse's floor meets the hull's crown at every station.
 *
 * `L16` measured the slit and left it open, and the owner read it in the browser as "Tiene como un
 * hoyo en medio de la cabina". The greenhouse's base was a straight line between the cabin's two
 * ends, so it floated up to 16.79 mm over a hull whose crown dips through the cabin's middle. This
 * block measures the **assembled parts**, not the dimensions: the cabin's own lowest vertex at each
 * of its five rings, the glazing's and the frame's lowest vertex at each of theirs, against the
 * hull's top line at the same station.
 */
describe('the Cub\'s greenhouse is seated on the hull its own crown draws (F6)', () => {
  const cub = buildAirframe(PA18);
  cub.update(stripState(PA18), 0, STICK);
  const dimensions = cub.dimensions;
  const { cabin } = dimensions;

  /** The lowest vertex of a part at each of its own stations, in the airframe's own axes. */
  function lowestByStation(part: Mesh): Map<number, number> {
    const attribute = part.geometry.getAttribute('position');
    const lowest = new Map<number, number>();
    for (let index = 0; index < attribute.count; index += 1) {
      const x = attribute.getX(index);
      const y = attribute.getY(index);
      lowest.set(x, Math.min(lowest.get(x) ?? Number.POSITIVE_INFINITY, y));
    }
    return lowest;
  }

  it('puts the greenhouse floor on the crown at every one of its rings', () => {
    const floor = lowestByStation(cub.parts.cabin);
    // Five rings: the windshield's base, the roof's front and rear, and the rear ramp's two.
    expect(floor.size).toBe(5);
    const stations = [...floor.keys()];
    expect(Math.max(...stations)).toBeCloseTo(cabin.frontX, 6);
    expect(Math.min(...stations)).toBeCloseTo(cabin.rearX, 6);
    for (const [x, y] of floor) {
      // On the crown: not above it (the slit the owner saw) and not under it (a body sunk into the
      // hull). The same surface, so there is no step anywhere along the cabin. Six decimals, because
      // the mesh's attribute is float32: 1.5e-9 is its own rounding, not a gap.
      expect(y).toBeCloseTo(fuselageTopAt(dimensions, x), 6);
    }
    // The crown over it is still the wing's seat: one 0.0148 m section under the drawing's peak.
    expect(localBox(cub.parts.cabin).max.y).toBeCloseTo(cabin.roofY, 4);
    expect(cabin.roofY).toBeCloseTo(0.12779, 5);
  });

  it('seats the glazing and its frame above the crown, never in it', () => {
    for (const part of [cub.parts.canopy, cub.parts.canopyFrame] as Mesh[]) {
      let least = Number.POSITIVE_INFINITY;
      for (const [x, y] of lowestByStation(part)) {
        least = Math.min(least, y - fuselageTopAt(dimensions, x));
      }
      // The panes and their trim stand outside the hull's surface at every station: a band on the
      // greenhouse, not a face coplanar with the crown it sits on (which would z-fight).
      expect(least, part.name).toBeGreaterThan(0);
    }
  });

  it('leaves the Ranger\'s greenhouse on the one deck it has always stood on', () => {
    const ranger = buildAirframe(AIRCRAFT);
    ranger.update(stripState(AIRCRAFT), 0, STICK);
    const floors = [...lowestByStation(ranger.parts.cabin).values()];
    // One deck height at every ring, the mesh the Ranger has always drawn (the differential pins it
    // vertex for vertex; here the deck's own number, at the attribute's float32 precision).
    for (const y of floors) {
      expect(y).toBeCloseTo(ranger.dimensions.cabin.deckY, 6);
    }
  });
});

/**
 * The flaps move on the model that has them.
 *
 * The core has flown the flaps since F2 was closed and the HUD has named the setting since then,
 * but the mesh had no flap surface at all: the owner read `landing` on an airframe whose wing was
 * drawn clean, and visual feedback is the point of the model. The surface is built the way the
 * ailerons are (an aft slice of the wing on its own hinge) and driven the way they are — from the
 * stick the core was handed, as a pure function of the lever, with no animation state of its own.
 *
 * The Ranger keeps none of it: an airframe that declares no `control.flaps` gets no flap part, no
 * hinge, and its assembled mesh is the one it had.
 */
describe('the flaps move on the model that declares them', () => {
  const cub = buildAirframe(PA18);

  /** The flap's vertices in the airframe's own axes, at whatever the model is deflected to. */
  function flapPoints(model: ReturnType<typeof buildAirframe>, side: 'left' | 'right'): Vector3[] {
    const flaps = model.flaps;
    if (flaps === undefined) {
      throw new Error('this model has no flaps');
    }
    const part = flaps[side];
    model.group.updateMatrixWorld(true);
    const attribute = part.geometry.getAttribute('position');
    const points: Vector3[] = [];
    for (let index = 0; index < attribute.count; index += 1) {
      points.push(
        new Vector3(attribute.getX(index), attribute.getY(index), attribute.getZ(index)).applyMatrix4(
          part.matrixWorld,
        ),
      );
    }
    return points;
  }

  it('mounts a flap on each of the Cub\'s wings, and no flap part at all on the Ranger', () => {
    expect(cub.flaps).toBeDefined();
    expect(cub.group.getObjectByName('flapLeft')).toBe(cub.flaps?.left);
    expect(cub.group.getObjectByName('flapRight')).toBe(cub.flaps?.right);
    // Each swings on its own hinge, the way the ailerons do.
    expect(cub.flaps?.left.parent?.name).toBe('hinge-flapLeft');
    expect(cub.flaps?.right.parent?.name).toBe('hinge-flapRight');

    const ranger = buildAirframe(AIRCRAFT);
    expect(ranger.flaps).toBeUndefined();
    expect(ranger.dimensions.flaps).toBeUndefined();
    for (const name of ['flapLeft', 'flapRight', 'hinge-flapLeft', 'hinge-flapRight']) {
      expect(ranger.group.getObjectByName(name), name).toBeUndefined();
    }
  });

  it('follows the pilot\'s lever through the stick the viewer is handed, at every declared setting', () => {
    const state = initialState();
    const pilot = new Pilot(PA18);
    const deflections: number[] = [];
    for (const setting of FLAP_SETTINGS) {
      const stop = flapSettingPosition(PA18, setting);
      pilot.flap = stop;
      const lever = pilot.controls();
      // The stick the browser hands `Viewer.render` is the one that carries the lever.
      expect(lever.flap).toBe(stop);
      cub.update(state, 0, lever);
      const deflection = flapDeflectionRad(PA18, stop);
      expect(deflection, setting).toBeGreaterThan(0);
      expect(cub.flaps?.left.rotation.z).toBeCloseTo(deflection, 12);
      expect(cub.flaps?.right.rotation.z).toBeCloseTo(deflection, 12);
      deflections.push(deflection);
    }
    // Takeoff and landing are two different deflections, not one drawn twice.
    expect(deflections).toHaveLength(2);
    expect(deflections[1] as number).toBeGreaterThan(deflections[0] as number);

    // A lever between the stops is that position, and a closed lever is exactly closed: the
    // surface is a function of the input, with no easing or spring of its own.
    cub.update(state, 0, { ...pilot.controls(), flap: 0.75 });
    expect(cub.flaps?.right.rotation.z).toBeCloseTo(flapDeflectionRad(PA18, 0.75), 12);
    cub.update(state, 0, { ...STICK, flap: 0 });
    expect(cub.flaps?.left.rotation.z).toBe(0);
    expect(cub.flaps?.right.rotation.z).toBe(0);
  });

  it('has moved at the full setting, by the throw the airframe declares', () => {
    const state = initialState();
    cub.update(state, 0, { ...STICK, flap: 0 });
    const clean = { left: flapPoints(cub, 'left'), right: flapPoints(cub, 'right') };
    cub.update(state, 0, { ...STICK, flap: 1 });
    const deflected = { left: flapPoints(cub, 'left'), right: flapPoints(cub, 'right') };

    const flaps = cub.dimensions.flaps;
    if (flaps === undefined) {
      throw new Error('the Cub declares flaps');
    }
    const hinge = cub.flaps?.right.parent;
    if (hinge === undefined || hinge === null) {
      throw new Error('the Cub has a flap hinge');
    }
    expect(hinge.position.x).toBeCloseTo(flaps.hingeX, 12);
    const axis = new Vector3(0, 0, 1).applyQuaternion(hinge.quaternion);
    const delta = flapDeflectionRad(PA18, 1);

    for (const side of ['left', 'right'] as const) {
      const before = clean[side];
      const after = deflected[side];
      expect(after).toHaveLength(before.length);
      let lowest = 0;
      for (let index = 0; index < before.length; index += 1) {
        const a = before[index] as Vector3;
        const b = after[index] as Vector3;
        // Nothing left the hinge: a deflection is a rigid rotation about that line.
        expect(b.distanceTo(hinge.position)).toBeCloseTo(a.distanceTo(hinge.position), 9);
        const offset = a.clone().sub(hinge.position);
        const along = axis.clone().multiplyScalar(offset.dot(axis));
        const distance = offset.sub(along).length();
        expect(b.distanceTo(a)).toBeCloseTo(2 * distance * Math.sin(delta / 2), 9);
        lowest = Math.min(lowest, b.y - a.y);
      }
      // The landing stop is 40 mm of throw, and the trailing edge on both wings moves that far.
      expect(-lowest).toBeGreaterThan(0.039);
      expect(-lowest).toBeLessThan(0.041);
    }
  });
});
