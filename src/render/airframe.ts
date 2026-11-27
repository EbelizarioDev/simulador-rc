/**
 * The aircraft as a scene object: named parts, materials, and the state → mesh
 * transform.
 *
 * Slice 1 established the honesty rule this file still keeps: the airframe's
 * attitude and position are copied from `FlightState` and from nothing else, which
 * is S2's requirement made structural — if the model rotates late and flat on
 * takeoff (the known MISS of `docs/calibration/ranger-v2-1220.md` §7.8), the mesh
 * shows it rotating late and flat, and there is no place here to add a nose-up
 * flourish that would hide it. The owner then rejected the *shape* (S1 of
 * `odd/tasks/airframe-fidelity.md`), and this slice answers that with geometry, not
 * with animation: `geometry.ts` builds each airframe from its own shape profile, and
 * this file mounts it.
 *
 * **There are exactly three moving paths**, and all of them are the pilot's:
 *
 * 1. the attitude and position, from `FlightState`;
 * 2. the hinged surfaces — ailerons, elevator and rudder at the throws the core
 *    derives from the published millimetre throws and the estimated chords
 *    (`flownDeflectionRad`), the flaps at `flapDeflectionRad` of the lever the core
 *    was handed, and the third wheel at the core's own `steerAngle`;
 * 3. the propeller at the airframe's design rpm times the throttle and the wheels
 *    at the ground speed over the tyre radius.
 *
 * The flaps are the one moving surface an airframe may not have: the group is optional in the data
 * (`S8`), so the model carries no flap part on an airframe that declares none, and drives the two
 * it built from the stick's own `flap` lever on one that does.
 *
 * **The third wheel is the layout's, and so is its name.** A tricycle's third wheel is the nose
 * wheel ahead of the CG; a taildragger's is the tail wheel behind it, with its own smaller tyre. The
 * model asks the airframe dimensions which one it has (`thirdWheelId`), mounts the matching leg in
 * the assembly the pedal steers and spins the tyre at its own radius, so a PA-18 is not drawn with a
 * nose wheel it does not have.
 *
 * **The per-frame path allocates nothing.** The frame turn is taken once from the
 * canonical helper at module load, so `update` copies into preallocated scratch
 * objects and assigns plain numbers; `tests/render/airframe.test.ts` guards the
 * block between the `per-frame` markers against a `new`, and the repository's own
 * clock guard (`tests/unit/simulation.test.ts`) covers the wall clock.
 *
 * Materials are plain, untextured colours: the shapes carry the model, and a
 * texture would be a binary asset in a repository that stays text-only. The
 * palette is the airframe's own, from its shape profile — the Ranger's red
 * original (red over the belt line, white beneath it, a navy stripe, a black
 * propeller with white tips) or the Cub's single colour with its own trim — and
 * the markings that are images (the "RANGER" lettering, the fin's flag) are absent
 * by the repository's own rule.
 */

import {
  DoubleSide,
  Group,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  type BufferGeometry,
  type Material,
} from 'three';

import { flapDeflectionRad, flownDeflectionRad, type Aircraft } from '../core/aircraft';
import { steerAngle } from '../core/ground';
import { vec3 } from '../core/frames';
import type { ControlInputs } from '../core/forces';
import type { FlightState } from '../core/simulation';
import {
  aileronGeometry,
  airframeDimensions,
  cabinGeometry,
  canopyFrameGeometry,
  canopyGeometry,
  elevatorGeometry,
  externalHardwareGeometry,
  finGeometry,
  flapGeometry,
  fuselageGeometry,
  fuselageStripeGeometry,
  mainGearGeometry,
  navLightGeometry,
  panelLinesGeometry,
  propellerDiscGeometry,
  propellerGeometry,
  propellerTipsGeometry,
  rudderGeometry,
  tailplaneGeometry,
  thirdLegGeometry,
  thirdWheelGeometry,
  thirdWheelHubGeometry,
  wheelGeometry,
  wheelHubGeometry,
  wingGeometry,
  wingStrutGeometry,
  wingTipCheckersGeometry,
  type AirframeDimensions,
  type HingedGeometry,
  type NavLightDimensions,
  type ShapeProfile,
  type ThirdStationId,
} from './geometry';
import { nedToThree } from './frame';

/** The named parts a test — and a reader — can look up by name. */
export type AirframePartName =
  | 'fuselage'
  | 'wing'
  | 'canopy'
  | 'aileronLeft'
  | 'aileronRight'
  | 'wingStruts'
  | 'tailplane'
  | 'elevator'
  | 'fin'
  | 'rudder'
  | 'mainGear'
  | 'fuselageStripe'
  | 'canopyFrame'
  | 'propellerTips'
  | 'cabin'
  | 'wingTipCheckers'
  | 'panelLines'
  | 'externalHardware'
  | 'navLightLeft'
  | 'navLightRight'
  | 'navLightTail'
  | 'propellerDisc';

/** The two main wheels, named the way the ground model names them. */
export type MainWheelName = 'mainLeft' | 'mainRight';

/** The hinged surfaces: their own rotation *is* the deflection. */
export type SurfaceName = 'aileronLeft' | 'aileronRight' | 'elevator' | 'rudder';

/**
 * The flaps, when the airframe declares them: one surface per wing, each on its own hinge.
 *
 * Beside `parts` rather than inside it, for the reason `control.flaps` is optional in the data:
 * an airframe without flaps has **no** flap part, and every name in `parts` is a part every model
 * builds. The Ranger's model therefore has no flap, no hinge, and nothing extra in its scene
 * graph — the same rule the HUD's flap row and the `F` key follow.
 */
export interface FlapAssembly {
  readonly left: Mesh;
  readonly right: Mesh;
}

/** The assembled model and the controls it has over itself. */
export interface AirframeModel {
  readonly group: Group;
  readonly dimensions: AirframeDimensions;
  readonly parts: Readonly<Record<AirframePartName, Mesh>>;
  /** The two main tyres. Each hub is a child of its tyre, so it turns with it. */
  readonly wheels: Readonly<Record<MainWheelName, Mesh>>;
  readonly wheelHubs: Readonly<Record<MainWheelName, Mesh>>;
  /** The wheel the layout puts at the third station: `nose` on a tricycle, `tail` on a taildragger. */
  readonly thirdWheelId: ThirdStationId;
  /** The third tyre and its hub, at that wheel's own radius and its own axle drop. */
  readonly thirdWheel: Mesh;
  readonly thirdWheelHub: Mesh;
  readonly surfaces: Readonly<Record<SurfaceName, Mesh>>;
  /** The flaps, on an airframe that declares them; absent on one that does not. */
  readonly flaps?: FlapAssembly;
  /** The third leg and its wheel: the assembly the rudder steers. */
  readonly steer: Group;
  /** The rotating assembly: hub and blades, at the propeller's station. */
  readonly propeller: Group;
  /**
   * Place the model from the core's state, deflect the surfaces and spin what
   * spins. `dt` is the real time since the last call and `controls` is the stick
   * the core was handed — the same object, not a copy of its intent.
   */
  update(state: FlightState, dt: number, controls: ControlInputs): void;
}

/**
 * An airframe's materials, built from the palette its shape profile declares.
 *
 * The Ranger's is the **red original** from the owner's photographs:
 * `Reference/Lateral.jpg` and `Reference/Morro.jpg` settle it — a red upper cowl,
 * upper fuselage and fin; white beneath the belt line and under the wings; a dark
 * blue accent stripe along the fuselage side; a dark canopy frame with a roof band;
 * a black propeller with white tips; a light spinner and light hubs. A Super Cub's is
 * one colour over the whole airframe, so the same table gives one tone. The
 * two-tone surfaces carry their boundary as *vertex colours* (`geometry.ts` tints
 * them), so those materials are white with `vertexColors`, because three multiplies
 * the two. The "RANGER" lettering, the checkered markings and the fin's flag are
 * images, so they are absent by the repository's own rule.
 */
interface Livery {
  /** Two-tone by vertex colour: white here, red-over-white in the geometry. */
  readonly fuselage: Material;
  readonly wing: Material;
  readonly tailplane: Material;
  readonly fin: Material;
  /** The ailerons and the elevator: two-tone like the surfaces they belong to. */
  readonly trim: Material;
  readonly canopy: Material;
  readonly canopyFrame: Material;
  readonly stripe: Material;
  readonly propeller: Material;
  readonly propellerTip: Material;
  readonly disc: Material;
  readonly tyre: Material;
  readonly hub: Material;
  readonly leg: Material;
  /** The struts of the real model are black plastic. */
  readonly strut: Material;
  /** The painted markings: checkers, in flat black and white per vertex. */
  readonly detail: Material;
  /** Panel lines, seams and hinge fairings: a dark line on the skin. */
  readonly panelLine: Material;
  /** Pitot, antenna, exhaust, backplate: per-vertex dark and light metal. */
  readonly hardware: Material;
  readonly navLightLeft: Material;
  readonly navLightRight: Material;
  readonly navLightTail: Material;
}

function livery(profile: ShapeProfile): Livery {
  const palette = profile.livery;
  const matte = (color: number, roughness: number, metalness = 0): Material =>
    new MeshStandardMaterial({ color, roughness, metalness });
  /** A surface whose colours come from its own vertices: white, so they show as tinted. */
  const tinted = (roughness: number): Material =>
    new MeshStandardMaterial({ color: 0xffffff, roughness, metalness: 0, vertexColors: true });
  const light = (color: number): Material =>
    new MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.9,
      roughness: 0.3,
      metalness: 0,
    });
  return {
    fuselage: tinted(0.55),
    wing: tinted(0.5),
    tailplane: tinted(0.5),
    fin: matte(palette.body, 0.5),
    trim: tinted(0.5),
    // The glazing is the black of the real model's windshield: dark, and nearly opaque, so no
    // body colour shows through it. `opacity` stays below 1 only so the tinted material is drawn
    // in the transparent pass, where its double side sorts against the cabin's roof.
    canopy: new MeshStandardMaterial({
      color: palette.glass,
      roughness: 0.12,
      metalness: 0.1,
      transparent: true,
      opacity: 0.97,
      side: DoubleSide,
    }),
    // The cabin's pillars, sill and roof rail carry the body colour: the dark belongs to
    // the panes and to the canopy's own frame edge, not to the greenhouse's volume.
    canopyFrame: matte(palette.body, 0.5),
    stripe: matte(palette.accent, 0.5),
    propeller: matte(palette.propeller, 0.6),
    propellerTip: matte(palette.propellerTip, 0.55),
    disc: new MeshStandardMaterial({
      color: 0xdfe6ea,
      roughness: 1,
      transparent: true,
      opacity: 0.12,
      depthWrite: false,
      side: DoubleSide,
    }),
    tyre: matte(0x191919, 0.95),
    hub: matte(palette.hub, 0.45, 0.05),
    leg: matte(0xb8bec4, 0.35, 0.65),
    strut: matte(0x23252a, 0.6),
    detail: new MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.55,
      metalness: 0,
      vertexColors: true,
    }),
    panelLine: matte(0x2b2e33, 0.6),
    hardware: new MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.45,
      metalness: 0.5,
      vertexColors: true,
    }),
    navLightLeft: light(0xd0342c),
    navLightRight: light(0x2fbf4a),
    navLightTail: light(0xf4f4f0),
  };
}

function mesh(geometry: BufferGeometry, material: Material): Mesh {
  const part = new Mesh(geometry, material);
  part.castShadow = true;
  part.receiveShadow = true;
  return part;
}

/** Mount a hinged surface on its own hinge, so its rotation is the deflection. */
function hinge(part: HingedGeometry, surface: Mesh, name: string): Group {
  const pivot = new Group();
  pivot.name = `hinge-${name}`;
  pivot.position.copy(part.origin);
  pivot.quaternion.copy(part.orientation);
  surface.name = name;
  pivot.add(surface);
  return pivot;
}

/**
 * The frame turn — the NED-into-Y-up rotation of `frame.ts` — taken from that
 * module's own position mapping instead of being written a second time.
 *
 * `attitudeToThree` *conjugates* by this rotation, so the rotation itself is not
 * observable through it (`attitudeToThree(identity)` is the identity). It is
 * observable through `nedToThree`, which applies it to a vector: the images of the
 * three axes are its columns. Everything per-frame then conjugates in place, with
 * no allocation; `tests/render/airframe.test.ts` pins the result against
 * `attitudeToThree` on a set of attitudes so the two cannot drift.
 */
const FRAME_TURN = new Quaternion().setFromRotationMatrix(
  new Matrix4().makeBasis(nedToThree(vec3(1, 0, 0)), nedToThree(vec3(0, 1, 0)), nedToThree(vec3(0, 0, 1))),
);
const FRAME_TURN_INVERSE = FRAME_TURN.clone().invert();

/** Scratch objects for the per-frame path; the allocation happens here, once. */
const SCRATCH_ATTITUDE = new Quaternion();

/** The two wheels the per-frame loop turns, in one place so it allocates nothing. */
const MAIN_WHEEL_NAMES: readonly MainWheelName[] = ['mainLeft', 'mainRight'];

function clampStick(value: number): number {
  return Math.max(-1, Math.min(1, value));
}

/**
 * A deflection angle, with `-0` normalised to `+0`.
 *
 * A negated zero is numerically neutral but not *the same value* as zero, and a
 * part that reports `-0` at centre is a part a reader cannot tell from a part that
 * is off by a rounding error. The two additions cost nothing and are not there to
 * please a test: they say what neutral means.
 */
function angle(value: number): number {
  return value + 0;
}

/** Build the whole airframe from its own data file and its own shape profile. */
export function buildAirframe(aircraft: Aircraft): AirframeModel {
  const dimensions = airframeDimensions(aircraft);
  const materials = livery(dimensions.profile);
  const group = new Group();
  group.name = 'airframe';

  const fuselage = mesh(fuselageGeometry(dimensions), materials.fuselage);
  fuselage.name = 'fuselage';
  const wing = mesh(wingGeometry(dimensions), materials.wing);
  wing.name = 'wing';
  const tailplane = mesh(tailplaneGeometry(dimensions), materials.tailplane);
  tailplane.name = 'tailplane';
  const fin = mesh(finGeometry(dimensions), materials.fin);
  fin.name = 'fin';
  const canopy = mesh(canopyGeometry(dimensions), materials.canopy);
  canopy.name = 'canopy';
  canopy.castShadow = false;
  const canopyFrame = mesh(canopyFrameGeometry(dimensions), materials.canopyFrame);
  canopyFrame.name = 'canopyFrame';
  // The greenhouse: the cabin's volume, tinted red with the roof band dark, so the
  // stack reads deck -> raised cabin -> saddle -> wing.
  const cabin = mesh(cabinGeometry(dimensions), materials.fuselage);
  cabin.name = 'cabin';
  // The dark blue accent stripe along the belt line (`Lateral.jpg`).
  const fuselageStripe = mesh(fuselageStripeGeometry(dimensions), materials.stripe);
  fuselageStripe.name = 'fuselageStripe';
  fuselageStripe.castShadow = false;

  const wingStruts = mesh(wingStrutGeometry(dimensions), materials.strut);
  wingStruts.name = 'wingStruts';
  // The wingtip checker block, and the painted lines on the skin.
  const wingTipCheckers = mesh(wingTipCheckersGeometry(dimensions), materials.detail);
  wingTipCheckers.name = 'wingTipCheckers';
  wingTipCheckers.castShadow = false;
  const panelLines = mesh(panelLinesGeometry(dimensions), materials.panelLine);
  panelLines.name = 'panelLines';
  panelLines.castShadow = false;
  const externalHardware = mesh(externalHardwareGeometry(dimensions), materials.hardware);
  externalHardware.name = 'externalHardware';
  const mainGear = mesh(mainGearGeometry(dimensions), materials.leg);
  mainGear.name = 'mainGear';

  // The hinged surfaces. Each is a child of its own pivot, so the deflection is
  // the mesh's own rotation about the hinge and nothing else moves.
  const aileronLeftPart = aileronGeometry(dimensions, -1);
  const aileronRightPart = aileronGeometry(dimensions, 1);
  const elevatorPart = elevatorGeometry(dimensions);
  const rudderPart = rudderGeometry(dimensions);
  const aileronLeftMesh = mesh(aileronLeftPart.geometry, materials.trim);
  const aileronRightMesh = mesh(aileronRightPart.geometry, materials.trim);
  const elevatorMesh = mesh(elevatorPart.geometry, materials.trim);
  const rudderMesh = mesh(rudderPart.geometry, materials.trim);
  const aileronLeft = hinge(aileronLeftPart, aileronLeftMesh, 'aileronLeft');
  const aileronRight = hinge(aileronRightPart, aileronRightMesh, 'aileronRight');
  const elevator = hinge(elevatorPart, elevatorMesh, 'elevator');
  const rudder = hinge(rudderPart, rudderMesh, 'rudder');

  // The flaps, on the airframe that declares them: the same aft slice of the wing, inboard, on its
  // own hinge. An airframe with no `control.flaps` gets no pivot, no mesh and no group here, so its
  // assembled model is exactly the one it had — the Ranger flies clean and is drawn clean.
  let flaps: FlapAssembly | undefined;
  if (dimensions.flaps !== undefined) {
    const flapLeftPart = flapGeometry(dimensions, -1);
    const flapRightPart = flapGeometry(dimensions, 1);
    const flapLeftMesh = mesh(flapLeftPart.geometry, materials.trim);
    const flapRightMesh = mesh(flapRightPart.geometry, materials.trim);
    group.add(
      hinge(flapLeftPart, flapLeftMesh, 'flapLeft'),
      hinge(flapRightPart, flapRightMesh, 'flapRight'),
    );
    flaps = { left: flapLeftMesh, right: flapRightMesh };
  }

  group.add(
    fuselage,
    fuselageStripe,
    wing,
    tailplane,
    fin,
    canopy,
    canopyFrame,
    cabin,
    wingStruts,
    wingTipCheckers,
    panelLines,
    externalHardware,
    mainGear,
    aileronLeft,
    aileronRight,
    elevator,
    rudder,
  );

  // The navigation lights: red left, green right, white on the tail. One geometry
  // for all three, and the lens sits inboard by its own radius so a wingtip light
  // cannot push the model past the published wingspan.
  const lightGeometry = navLightGeometry(
    (dimensions.navLights[0] as NavLightDimensions).radius,
  );
  const lightMeshes: Record<string, Mesh> = {};
  for (const light of dimensions.navLights) {
    const lens = navLight(light, lightGeometry, materials);
    lightMeshes[light.name] = lens;
    group.add(lens);
  }

  // The gear: the two main legs are one merged mesh; the third leg steers, so it lives inside the
  // assembly that turns with the rudder. Which leg that is — the nose leg or the tail leg — is the
  // layout's, and the dimensions name it, so this file does not re-derive a layout rule.
  const thirdId = dimensions.gear.thirdStationId;
  const steer = new Group();
  steer.name = `${thirdId}Steer`;
  steer.position.set(dimensions.gear.thirdStationX, 0, 0);
  const thirdLeg = mesh(thirdLegGeometry(dimensions), materials.leg);
  thirdLeg.name = `${thirdId}Leg`;
  steer.add(thirdLeg);

  // The wheels. One tyre geometry and one hub geometry for the mains; the third wheel has its own
  // when it is a different size — the taildragger's small tail wheel — and shares the mains'
  // otherwise. Each hub is a child of its tyre so a rolling tyre cannot leave its hub behind.
  const tyreGeometry = wheelGeometry(dimensions.gear);
  const hubGeometry = wheelHubGeometry(dimensions.gear);
  const tyres = {} as Record<MainWheelName, Mesh>;
  const hubs = {} as Record<MainWheelName, Mesh>;
  for (const name of MAIN_WHEEL_NAMES) {
    const tyre = mesh(tyreGeometry, materials.tyre);
    tyre.name = `wheel-${name}`;
    const hub = mesh(hubGeometry, materials.hub);
    hub.name = `hub-${name}`;
    tyre.add(hub);
    tyres[name] = tyre;
    hubs[name] = hub;
  }
  tyres.mainLeft.position.set(
    dimensions.gear.mainStationX,
    dimensions.gear.axleY,
    -dimensions.gear.halfTrack,
  );
  tyres.mainRight.position.set(
    dimensions.gear.mainStationX,
    dimensions.gear.axleY,
    dimensions.gear.halfTrack,
  );
  // The third wheel, built and named for the role the layout gives it. Its geometry is the mains'
  // only when the data declares the same radius; a tail wheel is its own smaller tyre.
  const thirdSharesMainTyre =
    dimensions.gear.thirdWheelRadius === dimensions.gear.wheelRadius &&
    dimensions.gear.thirdWheelWidth === dimensions.gear.wheelWidth;
  const thirdTyre = mesh(
    thirdSharesMainTyre ? tyreGeometry : thirdWheelGeometry(dimensions.gear),
    materials.tyre,
  );
  thirdTyre.name = `wheel-${thirdId}`;
  const thirdHub = mesh(
    thirdSharesMainTyre ? hubGeometry : thirdWheelHubGeometry(dimensions.gear),
    materials.hub,
  );
  thirdHub.name = `hub-${thirdId}`;
  thirdTyre.add(thirdHub);
  // Inside the steering assembly, whose origin is the steering axis.
  thirdTyre.position.set(0, dimensions.gear.thirdAxleY, 0);
  steer.add(thirdTyre);
  group.add(tyres.mainLeft, tyres.mainRight, steer);

  const propellerDisc = mesh(propellerDiscGeometry(dimensions.propeller), materials.disc);
  propellerDisc.name = 'propellerDisc';
  propellerDisc.position.set(dimensions.propeller.stationX, 0, 0);
  propellerDisc.castShadow = false;

  const propeller = new Group();
  propeller.name = 'propeller';
  propeller.position.set(dimensions.propeller.stationX, 0, 0);
  const blades = mesh(propellerGeometry(dimensions.propeller), materials.propeller);
  blades.name = 'propellerBlades';
  const propellerTips = mesh(propellerTipsGeometry(dimensions.propeller), materials.propellerTip);
  propellerTips.name = 'propellerTips';
  propellerTips.castShadow = false;
  propeller.add(blades, propellerTips);
  group.add(propellerDisc, propeller);

  const parts: Record<AirframePartName, Mesh> = {
    fuselage,
    fuselageStripe,
    canopyFrame,
    cabin,
    propellerTips,
    wing,
    canopy,
    aileronLeft: aileronLeftMesh,
    aileronRight: aileronRightMesh,
    wingStruts,
    wingTipCheckers,
    panelLines,
    externalHardware,
    tailplane,
    elevator: elevatorMesh,
    fin,
    rudder: rudderMesh,
    mainGear,
    navLightLeft: lightMeshes.left as Mesh,
    navLightRight: lightMeshes.right as Mesh,
    navLightTail: lightMeshes.tail as Mesh,
    propellerDisc,
  };

  const surfaces: Record<SurfaceName, Mesh> = {
    aileronLeft: parts.aileronLeft,
    aileronRight: parts.aileronRight,
    elevator: parts.elevator,
    rudder: parts.rudder,
  };

  // The throws are the core's own derivation from the published millimetre
  // throws: this file does not own a second set of angles.
  const aileronThrow = flownDeflectionRad(aircraft, 'aileron');
  const elevatorThrow = flownDeflectionRad(aircraft, 'elevator');
  const rudderThrow = flownDeflectionRad(aircraft, 'rudder');

  let wheelAngle = 0;
  let thirdWheelAngle = 0;
  let propellerAngle = 0;

  return {
    group,
    dimensions,
    parts,
    wheels: tyres,
    wheelHubs: hubs,
    thirdWheelId: thirdId,
    thirdWheel: thirdTyre,
    thirdWheelHub: thirdHub,
    surfaces,
    ...(flaps === undefined ? {} : { flaps }),
    steer,
    propeller,
    update(state: FlightState, dt: number, controls: ControlInputs): void {
      // per-frame start
      group.position.set(state.position.x, -state.position.z, state.position.y);
      SCRATCH_ATTITUDE.set(
        state.attitude.x,
        state.attitude.y,
        state.attitude.z,
        state.attitude.w,
      );
      SCRATCH_ATTITUDE.premultiply(FRAME_TURN).multiply(FRAME_TURN_INVERSE).normalize();
      group.quaternion.copy(SCRATCH_ATTITUDE);

      // The stick, clamped the way the core clamps it at use, so a caller cannot
      // ask the model for more than the airframe's own throws.
      const aileron = clampStick(controls.aileron);
      const elevator = clampStick(controls.elevator);
      const rudder = clampStick(controls.rudder);
      // Stick right raises the right aileron and lowers the left: a positive
      // rotation about +z drops a trailing edge behind the hinge.
      surfaces.aileronRight.rotation.z = angle(-aileron * aileronThrow);
      surfaces.aileronLeft.rotation.z = angle(aileron * aileronThrow);
      // Pull raises the elevator's trailing edge; a right pedal swings the
      // rudder's trailing edge right.
      surfaces.elevator.rotation.z = angle(-elevator * elevatorThrow);
      surfaces.rudder.rotation.y = angle(rudder * rudderThrow);
      // The flaps, at the lever the core is flying: the airframe's own deflection angle, so the
      // model shows the throw the physics integrates and the HUD prints. A pure function of the
      // input — no easing and no animation state, so a lever closed on one frame is shut on it.
      if (flaps !== undefined) {
        const flap = flapDeflectionRad(aircraft, controls.flap ?? 0);
        flaps.left.rotation.z = angle(flap);
        flaps.right.rotation.z = angle(flap);
      }
      // The nose wheel steers with the pedal, at the linkage's own stop; the
      // assembly's +y rotation turns a forward-pointing wheel to the left, so the
      // core's positive-to-the-right angle is negated.
      steer.rotation.y = angle(-steerAngle(aircraft, rudder));

      if (!(dt > 0)) {
        return;
      }
      // The propeller turns at the airframe's own design rpm, so a throttle
      // change is the only thing that changes it — no invented idle, no blur.
      const revolutionsPerSecond = (aircraft.thrust.designRpm / 60) * controls.throttle;
      propellerAngle -= 2 * Math.PI * revolutionsPerSecond * dt;
      propeller.rotation.x = propellerAngle;

      // A tyre on the ground turns at the ground speed over its own radius: the tail wheel is
      // smaller than the mains, so it turns faster for the same roll.
      const groundSpeed = Math.hypot(state.velocity.x, state.velocity.y);
      wheelAngle -= (groundSpeed / dimensions.gear.wheelRadius) * dt;
      for (const name of MAIN_WHEEL_NAMES) {
        tyres[name].rotation.z = wheelAngle;
      }
      thirdWheelAngle -= (groundSpeed / dimensions.gear.thirdWheelRadius) * dt;
      thirdTyre.rotation.z = thirdWheelAngle;
      // per-frame end
    },
  };
}

/** A navigation light: a glowing lens, in one colour each. */
function navLight(
  light: NavLightDimensions,
  geometry: BufferGeometry,
  materials: Livery,
): Mesh {
  const material =
    light.name === 'left'
      ? materials.navLightLeft
      : light.name === 'right'
        ? materials.navLightRight
        : materials.navLightTail;
  const lens = mesh(geometry, material);
  lens.name =
    light.name === 'left'
      ? 'navLightLeft'
      : light.name === 'right'
        ? 'navLightRight'
        : 'navLightTail';
  lens.position.set(light.x, light.y, light.z);
  lens.castShadow = false;
  return lens;
}

/**
 * Unmount a model and release everything it owns.
 *
 * The viewer draws one airframe at a time and the owner can switch between them, so
 * the model being replaced has to be given back rather than left in the scene: its
 * `BufferGeometry` and its materials are GPU allocations in the browser, and one of
 * each per keypress is a leak the owner's machine pays for.
 *
 * The release is **deduplicated**, because the model shares: one tyre geometry is
 * drawn under all three wheels, and the livery materials are shared by whole
 * families of parts. Disposing them once per object they appear on would ask three
 * to tear the same buffer down three times; the sets below are what makes it once.
 */
export function disposeAirframe(model: AirframeModel): void {
  model.group.removeFromParent();

  const geometries = new Set<BufferGeometry>();
  const materials = new Set<Material>();
  model.group.traverse((object) => {
    if (!(object instanceof Mesh)) {
      return;
    }
    geometries.add(object.geometry);
    const material = object.material;
    for (const one of Array.isArray(material) ? material : [material]) {
      materials.add(one);
    }
  });

  for (const geometry of geometries) {
    geometry.dispose();
  }
  for (const material of materials) {
    material.dispose();
  }
}
