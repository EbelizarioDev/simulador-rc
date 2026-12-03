/**
 * The airframe as geometry, from the data file and from nothing else.
 *
 * S2 is the rule this file exists to keep: every *published* dimension of the
 * aircraft is a number in `src/data/aircraft/ranger-v2-1220.json`, and the mesh is
 * a function of it. Nothing here reads the DOM, opens a WebGL context or draws:
 * these are pure functions returning `BufferGeometry`, so
 * `tests/render/geometry.test.ts` can measure the span, the tail area, the wheel
 * radius, the track and the overall length in Node and fail when the data and the
 * mesh disagree.
 *
 * **Local frame.** Every geometry is built in the airframe's own three axes:
 * `+x` forward (the nose points at +x), `+y` up, `+z` to the right wing. That is
 * the core's body frame (X forward, Y right, Z down) turned Y-up by
 * `src/render/frame.ts`, so the model's attitude is one quaternion and its parts
 * never think about world axes.
 *
 * **What is a data dimension and what is a shape ratio.** The spans, areas, the
 * overall length, the gear's three stations and each wheel's own radius, and the
 * propeller's diameter and pitch are read from the aircraft. The data file does not
 * carry a taper ratio, a thickness-to-chord ratio, a dihedral angle, a tip rounding, a
 * fuselage section or a tyre's proportions; those are declared below as named
 * ratios *of* a published dimension, so they can be argued with and so that
 * changing a published dimension still changes the mesh.
 *
 * **Why the shapes are what they are.** The owner rejected slice 1's model as
 * "something that resembles an aeroplane" rather than his Ranger (S1 of
 * `odd/tasks/airframe-fidelity.md`), and the aircraft is an EPO high-wing trainer
 * that copies a Cessna 150/172: a rounded, tapering fuselage with a cabin under a
 * wraparound glazing, a cowl and spinner ahead of it, a wing on struts with
 * dihedral, rounded tips and ailerons, a tailplane with an elevator, a rounded fin
 * with a dorsal fillet and a rudder, and the sprung steerable leg the layout puts at
 * the third station — a sprung nose leg on a tricycle, a short tail leg on a
 * taildragger. Shape and proportion carry that reading. Since `T4` the airframe also carries
 * generated image assets — a livery, a roughness map and a bump map per aircraft, produced by
 * `tools/art/generate.ts` and versioned under `src/assets/airframe/` — while the airfield stays
 * code-generated; `docs/adr/0005-model-fidelity-and-appearance.md` is the narrowing, and
 * `tests/render/architecture.test.ts` is its guard. The two-tone paint is still per-vertex colour,
 * because a wing's two skins share one planar `uv` and a texture cannot tell them apart.
 *
 * **Two airframes, one set of builders, and one seam between them.** The registry
 * flies two models (S6 of `odd/tasks/pa18-super-cub.md`), and the second one is not
 * a Ranger: a Super Cub is a tube-and-fabric taildragger with a rounded cabin under a
 * 35.7° windshield, a round cowling, a high wing seated on the cabin's roof, its
 * own drawn tail and a single-colour livery. So the shapes the data file cannot
 * carry — the fuselage's station table, the cabin's layout and section radii, the
 * planform's tip rounding, the nose treatment, the palette and the marking set —
 * are declared per airframe as a `ShapeProfile`, and every builder reads the
 * profile of the aircraft whose dimensions it was handed. The Ranger's profile is
 * its previous values, constant for constant, so its mesh did not move a vertex;
 * the Cub's profile is the owner's drawings — the three-view
 * `Reference/piper_pa_18_super_cub.jpg` for its tail and the DWG `Reference/Super_Cub.dwg`
 * (`L7`) for the rest — carried onto FMS's published figures, with the silhouette measured
 * against the three-view (`L12`–`L14`). A third airframe is a third
 * profile, not a second copy of this file and not an `if` in a builder.
 *
 * **The profile is selected by the airframe's own name, and an unknown name is an
 * error.** The schema has no field for shapes — `validateAircraft` refuses an
 * unknown top-level key (S7) — so the lookup is by the `name` the data file
 * already carries, and an airframe nobody registered throws with the profiles it
 * does know instead of quietly being drawn as a Ranger. That gap (F4) is recorded
 * in the task document rather than smuggled in as an extra key nobody reads.
 *
 * **The visible wing is smaller than the wing that flies — on purpose, for now.** The
 * builder's plan (`Reference/Hostettler_Cessna_150_merged.pdf`) reads the chord as 0.153 of the
 * span, so the drawn panel carries 0.187 m and 0.228 m². That is the **Ranger's** profile: the
 * (0.254 m²) and the lift model, the stall speed and every measured band read it, so the two are
 * 10.3 % apart: the mesh is the smaller wing. (The Cub's profile draws its published mean chord,
 * so its panel's area is the published 0.420 m²: the divergence below is the Ranger's, stated and
 * not repeated.) That divergence is the owner's ruling for visual
 * fidelity ("lo que yo quiero es que se parezca lo más posible") and his open decision to close or
 * not — `WING_CHORD_TO_SPAN` carries the flag, the tests assert it, and L25 of
 * `odd/tasks/airframe-fidelity.md` states it beside the alternative.
 *
 * **The one inconsistency the data file has, measured here.** The published
 * overall length is 0.947 m and the published wing chord is 0.208 m, so the wing's
 * leading edge sits 0.055 m ahead of the CG, and the tail group puts the tailplane's
 * moment arm 0.55 m behind it: that arm plus the tailplane's own root chord is more
 * fuselage than the 0.947 m holds once the spinner, the cowl and the nose are in
 * front of the wing. They cannot all be true at once. This file obeys the
 * **published** length — the extents are a fact and the moment arm is an estimate —
 * and places the tail surfaces as far aft as the fuselage allows. With the wing's
 * leading edge on the roof's front station (0.3000 L, his latest correction) the
 * visible tail arm is 0.549 m, which is the estimated 0.55 m to within half a per
 * cent: the compromise is old but no longer large. What remains of it is the
 * tailplane's own chord — the moment arm plus that chord is 0.657 m against the
 * 0.608 m left behind the wing — and it is written down in `odd/tasks/render-3d.md`
 * and `odd/tasks/airframe-fidelity.md` (L2), not fudged. The physics still uses
 * 0.55 m from the data file.
 */

import {
  BufferGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  ExtrudeGeometry,
  Float32BufferAttribute,
  LatheGeometry,
  Quaternion,
  Shape,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  Vector3,
} from 'three';

import { gearStations, meanChord, type Aircraft } from '../core/aircraft';
import { restHeight } from '../core/ground';

/* -------------------------------------------------------------------------- */
/* Shape ratios the data file does not carry                                   */
/* -------------------------------------------------------------------------- */

/**
 * Wing tip chord over root chord: **1** — the wing is a rectangle in plan.
 *
 * The owner: "El ala ya no es un rectángulo, lo cual debe de ser". The published area and span
 * then give one chord for the whole span, `area / span`, and the squared tips keep only their
 * small corner radius. The ailerons and the hinge ribbons follow the constant chord because
 * they are built from the planform.
 */
export const WING_TAPER_RATIO = 1;

/** Tailplane tip over root chord. */
export const TAILPLANE_TAPER_RATIO = 0.6;

/** Fin tip over root chord. */
export const FIN_TAPER_RATIO = 0.5;

/**
 * Dihedral of the wing, radians.
 *
 * A declared shape angle, not a published one: the data file carries no dihedral, and
 * `clBetaPerRad = -0.09` is a *coefficient*, not a measurement of the V.
 *
 * It is **zero**: the owner's requirement that the wing's highest point and the cabin's highest
 * point are one level — "no debe de quedar por abajo de la cabina ni por arriba" — reaches the
 * root as well as the tip, and a 2 deg V put the root 21 mm below the crown while the tip rose
 * 21 mm above it, which is exactly what he saw. The shear machinery stays for a future angle.
 */
export const WING_DIHEDRAL_RAD = 0;

/**
 * The tip corner radius of a horizontal panel, over its tip chord.
 *
 * The owner's photographs corrected this: the Ranger's wingtips are **squared** —
 * a straight leading edge, a mild taper, and gently rounded corners — and the
 * ellipse slice 2 drew from the marketing text was the largest silhouette error in
 * the model (`odd/tasks/airframe-fidelity.md`, L6). A corner of a fifth of the tip
 * chord reads as "softly rounded" at this size and keeps 56 % of the chord at the
 * very tip, where the ellipse kept 12 %.
 */
export const TIP_CORNER_TO_TIP_CHORD = 0.09;

/**
 * Wing section thickness over the mean chord: an EPO trainer is about a tenth.
 *
 * The mean chord it reads is the **published** `area / span` (0.2082 m), not the visible panel's
 * 0.1867 m, so the drawn section is 11 % of its own chord rather than 10 %. Kept on the published
 * chord deliberately: the area and the span are the facts, and re-basing the thickness is a visual
 * knob nobody asked to turn. The chord itself is the plan's — see `WING_CHORD_TO_SPAN`.
 */
export const WING_THICKNESS_TO_CHORD = 0.1;

/** Tailplane section thickness over its mean chord. */
export const TAILPLANE_THICKNESS_TO_CHORD = 0.08;

/** Fin thickness over its mean chord. */
export const FIN_THICKNESS_TO_CHORD = 0.06;

/**
 * Fuselage width as a fraction of the **published wingspan**, measured off the builder's plan.
 *
 * This is the first of the three proportions the owner ruled on: "A ver aplica las tres entonces,
 * lo que yo quiero es que se parezca lo más posible". `Reference/Hostettler_Cessna_150_merged.pdf`
 * draws its plan view at width/length = 0.154 against its own title block's span/length of
 * 120"/86.7" = 1.384, so the hull is **0.111 of the span** — 0.135 m on the published 1.22 m span.
 * The ratio it replaces (0.42 of the published propeller diameter) gave 0.107 m, so the hull is
 * 26.9 % wider, not the 17 % his message estimated: the metres he quoted win over the percentage.
 *
 * Still a declared ratio *of* a published dimension and never a typed metre: move the wingspan in
 * the data file and the hull follows.
 */
export const FUSELAGE_WIDTH_TO_WINGSPAN = 0.111;

/**
 * Fuselage (cabin) depth as a fraction of the **published wingspan**: the plan's second proportion.
 *
 * The plan's side view reads depth/length = 0.140, i.e. **0.101 of the span** → 0.123 m on the
 * Ranger against the 0.1145 m the published mean chord × 0.55 gave (7.6 % deeper). The cabin's
 * section and the greenhouse above it both read this depth, so both grew with it.
 */
export const FUSELAGE_HEIGHT_TO_WINGSPAN = 0.101;

/**
 * The visible wing's chord as a fraction of the **published wingspan**: the plan's third proportion.
 *
 * The plan's title block gives 2208 sq.in. over 120", i.e. chord/span = **0.153** → **0.187 m** on
 * the Ranger, against the 0.2082 m the published area and span give. The owner ruled for the plan:
 * "lo que yo quiero es que se parezca lo más posible". The whole panel takes this one chord, because
 * his rectangle is not the plan's outboard taper.
 *
 * ⚠ **THE VISIBLE WING IS NOW SMALLER THAN THE WING THAT FLIES.** `geometry.wingArea` (0.254 m²)
 * stays as published — the lift model, `clMax`, the stall speed and every measured band read it —
 * while the drawn panel carries 1.22 × 0.1867 = **0.228 m²**, 10.3 % less. That divergence is
 * accepted *for now*, for visual fidelity, and it is written down here, in `airframeDimensions`,
 * in the tests that assert it and in `odd/tasks/airframe-fidelity.md` (L25). The alternative —
 * re-deriving `wingArea` from the visible chord — moves the lift model, the stall speed and the
 * measured bands, and is the owner's separate decision, not a rendering one.
 */
export const WING_CHORD_TO_SPAN = 0.153;

/**
 * Fin height as a fraction of the tailplane span.
 *
 * With the published fin *area* (0.022 m²) this sets its silhouette: 0.56 of the
 * tailplane's span gives a visible height of 1.6 cabin depths, which is what
 * `Tres cuartos lateral.jpg` reads, and a narrower chord — the tall, slim fin of the
 * real model, not the short broad one a tenth-of-a-span taller tail would give.
 */
export const FIN_HEIGHT_TO_TAILPLANE_SPAN = 0.56;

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

/** Blade chord at the root, as a fraction of the propeller radius. */
export const PROP_BLADE_CHORD_TO_RADIUS = 0.18;

/** Blade chord at the tip, over the root chord: the blades taper. */
export const PROP_BLADE_TIP_CHORD_RATIO = 0.55;

/** Blade thickness as a fraction of the propeller radius. */
export const PROP_BLADE_THICKNESS_TO_RADIUS = 0.03;

/** The blade element whose incidence the pitch sets: three quarters out. */
export const PROP_BLADE_INCIDENCE_RADIUS_FRACTION = 0.75;

/** Wheel width (the tyre's axial thickness) as a fraction of its radius. */
export const WHEEL_WIDTH_TO_RADIUS = 0.9;

/** Hub radius of a wheel, over the tyre radius. Big: these are pneumatic tyres. */
export const WHEEL_HUB_RADIUS_TO_RADIUS = 0.55;

/**
 * How many sides the tyre is drawn with. It matters to a test, not to the eye: a
 * polygon's bounding box is a shade smaller than the circle it stands in for, so
 * `tests/render/geometry.test.ts` compares the measured span against the inscribed
 * circle this number defines instead of pretending the tyre is perfectly round.
 */
export const WHEEL_SEGMENTS = 48;

/**
 * The cabin's front ramp begins this far behind the spinner, in fractions of the visible
 * length: "donde comienza la rampa de la cabina, está como a 1/4 de la longitud".
 */
export const CANOPY_FRONT_TO_LENGTH = 0.25;

/**
 * The cabin ends here, and the wing's leading edge begins here: "acaba casi a la mitad del
 * largo del avión … el frente del ala comienza justo donde acaba la rampa de la cabina".
 *
 * Superseded by the owner's airborne correction below: the wing now begins on the roof's front
 * station, and this fraction is the reference *rear ramp's* end, not the leading edge's.
 */
export const CANOPY_REAR_TO_LENGTH = 0.48;

/**
 * Which cabin/wing layout the model builds.
 *
 * **Two station tables, one switch.** `'spoken'` is what the owner described in words over several
 * rounds — the front ramp from 0.25 L, the flat roof exactly one wing chord from 0.2918 L to 0.4889 L,
 * the rear ramp ending at 0.6040 L, and the wing's leading edge on the front ramp's top. `'reference'`
 * is what the factory lateral reference measures (`/tmp/avifconvert/ranger-lateral-2.png`, 800×800,
 * spinner at x≈15 px and tail tip at x≈770 px: the front ramp 0.25, its top 0.30, the roof 0.30–0.41,
 * the rear ramp 0.41–0.50). Both tables put the wing's leading edge on the **roof's front** station,
 * where the windshield ends — his correction from the air, "forzosamente el ala tiene que comenzar
 * donde termina el windshield" — so the tables differ in the cabin, never in the wing's starting line.
 *
 * Flip it to `'spoken'` to see his spoken layout again; both tables stay below, each with its
 * provenance.
 */
export type CabinLayout = 'reference' | 'spoken';

/** The layout the model builds. `'reference'` until he says otherwise. */
export const CABIN_LAYOUT: CabinLayout = 'reference';

/**
 * The two tables, in fractions of the visible length behind the spinner.
 *
 * `roofIsChord` is the coupling the owner asked for in the spoken layout — "la cabina … tiene como
 * largo el tamaño del ala … el ancho de las mismas" — and it holds only there. It is also why the
 * installed wing overhangs the cabin's rear under `'reference'` and cannot under `'spoken'`: a roof
 * that is exactly one chord long has its rear edge on the wing's trailing edge, so the spoken table's
 * rear ramp necessarily descends *aft* of the wing. The reference roof is 0.11 L (0.104 m) against the
 * plan's 0.187 m chord and its rear ramp is the gentler of the two runs. With the published 0.2082 m
 * chord the wing's trailing edge landed 0.019 m — 9 % of the chord — aft of the cabin's rear ("tiene
 * que quedar un poco 'volada' de la rampa trasera … una pequeña parte del ala quede volando sobre la
 * rampa trasera"); the narrower chord brought the trailing edge forward, so the 0.50 L ramp now
 * overshoots it by 0.0027 m and that sliver is gone — reported, not tuned, because the stations are
 * the owner's and the chord is his later ruling (L25). The cabin is still the smaller of the two, and
 * its roof still the longest of its three parts.
 */
/**
 * One cabin layout, in fractions of the visible length behind the spinner.
 *
 * A layout is a shape, not a dimension: it says where the windshield's base, the
 * roof's two ends, the rear ramp's foot and the wing's leading edge sit, and nothing
 * about how long the aircraft is. Both aircraft declare one — the Ranger's two tables
 * are below, the Cub's is its own, measured off the owner's drawing.
 */
export interface CabinLayoutStations {
  readonly frontRamp: number;
  readonly roofFront: number;
  /** Unused when `roofRearIsWingTrailingEdge` is set: the wing's own trailing edge is the roof's rear. */
  readonly roofRear?: number;
  readonly rearRamp: number;
  readonly wingLeadingEdge: number;
  readonly roofIsChord: boolean;
  /**
   * When true, the roof's rear is resolved to the **wing's trailing edge** instead of
   * `roofRear` — the cabin's flat crown is the wing's seat and ends with it (the Super Cub).
   */
  readonly roofRearIsWingTrailingEdge?: boolean;
}

export const CABIN_LAYOUTS: Record<CabinLayout, CabinLayoutStations> = {
  // The factory lateral reference, measured off the PNG, with the wing's leading edge moved onto the
  // roof's front station as the owner asked: the roof 0.30–0.41 (0.104 m, still the longest part),
  // the gentler rear ramp 0.41–0.50 ending level with the wing's trailing edge to within 3 mm.
  reference: {
    frontRamp: 0.25,
    roofFront: 0.3,
    roofRear: 0.41,
    rearRamp: 0.5,
    wingLeadingEdge: 0.3,
    roofIsChord: false,
  },
  // The owner's spoken instructions, unchanged but for the one station the shorter chord moves: the
  // roof is one chord *by rule*, so its rear is 0.2918 + 0.1867/0.947 = 0.4889 L where it recorded
  // 0.5116 L against the published 0.2082 m chord. The rule is what the table records, and the chord
  // is now the plan's (L25).
  spoken: {
    frontRamp: 0.25,
    roofFront: 0.2918,
    roofRear: 0.4889,
    rearRamp: 0.604,
    wingLeadingEdge: 0.2918,
    roofIsChord: true,
  },
};

/** Canopy length as a fraction of the mean wing chord. */
export const CANOPY_LENGTH_TO_WING_CHORD = 0.6;

/**
 * The canopy's centre, ahead of the wing's leading edge, in mean chords.
 *
 * The owner: "tiene que juntarse con las alas" — the cabin has to meet the wings. So
 * the greenhouse's rear window now sits about where the wing's leading edge is
 * (0.32 chords ahead of it puts the rear edge 4 mm ahead of the leading edge, which
 * the uneditable geometry test requires and the photographs show). It is also the
 * pilot's station, and the cockpit camera reads it from here.
 */
export const CANOPY_STATION_TO_WING_CHORD = 0.32;

/**
 * How far the greenhouse's roof rises above the fuselage's deck, over the published
 * cabin depth.
 *
 * The owner rejected "flush": "La cabina no tiene nada de profundidad, está pegada
 * directamente al fuselaje. Tiene que estar más alta que el fuselaje". 0.42 of the
 * cabin's depth is a step of 48 mm that reads at a glance in the side and front views.
 */
export const CABIN_RISE_TO_FUSELAGE_DEPTH = 0.42;

/** The greenhouse's corner radius, over its half width: the same foamy family. */
export const CABIN_CORNER_TO_HALF_WIDTH = 0.35;

/** The glazing's lower edge above the deck, as a fraction of the greenhouse's height. */
export const CABIN_SILL_TO_HEIGHT = 0.06;

/** The fuselage's deck at the cabin, over its full half height. */
export const CABIN_DECK_TO_FUSELAGE_TOP = 0.9;

/**
 * The cabin's front edge, ahead of the wing's leading edge.
 *
 * The owner: "el ala no debe de ir montada tan atrás … el ala debe de juntarse con la
 * cabina hasta arriba". The wing keeps its published station (the CG-to-leading-edge
 * relationship is published data), so the **cabin moves aft** — its station is the
 * estimated one — until the wing's leading edge falls inside the cabin's roof span. The
 * front edge lands 65 mm ahead of the leading edge, which puts the leading edge 19 % of
 * the roof's length from the roof's rear.
 */
export const CABIN_FRONT_TO_WING_LEADING_EDGE = 0.065;

/** The cabin's width, over the fuselage's width: its sides continue the hull's. */
export const CABIN_WIDTH_TO_FUSELAGE_WIDTH = 0.98;

/**
 * The windshield's run, as a fraction of the **wing's chord**: the steep front ramp.
 *
 * Both runs are ratios of the chord rather than of the cabin's length, because the cabin's length
 * is now *derived*: its flat roof is one chord, so a share of the length would be circular.
 */
export const CABIN_FRONT_SLOPE_TO_CHORD = 0.19;

/** The rear transition's run, as a fraction of the wing's chord: the gentler curve. */
export const CABIN_REAR_SLOPE_TO_CHORD = 0.42;

/** Canopy width as a fraction of the fuselage width. */
export const CANOPY_WIDTH_TO_FUSELAGE_WIDTH = 0.8;

/** Canopy height as a fraction of the fuselage height. */
export const CANOPY_HEIGHT_TO_FUSELAGE_HEIGHT = 0.5;

/**
 * Where the glazing's lower edge sits on the slab side, as a fraction of the slab's
 * height above the belt line.
 *
 * `Morro.jpg` and `Tres cuartos lateral.jpg` show the windows occupying the upper
 * part of a *flat* cabin side: the sill is above the belt, the pane is vertical, and
 * the roof band caps it at the top of the section.
 */
export const CANOPY_SILL_FRACTION = 0.62;

/** How far the windshield's top edge rakes aft, as a fraction of the canopy length. */
export const WINDSCREEN_RAKE = 0.45;

/**
 * Half the width of a dark member of the greenhouse's frame, metres.
 *
 * One number for two jobs, so they cannot drift apart: a frame member is eight millimetres
 * wide, and the glazing stops this far short of the ramp's base and of the roof's front, so
 * the header and the front pillar cap the pane's edges instead of the glass ending in the air.
 */
export const CANOPY_MEMBER_HALF_WIDTH_M = 0.004;

/**
 * How many bands the windshield is lofted in, between the hood's edge and the roof's front.
 *
 * The ramp is one ruled surface, so a single band would already be exact. It is cut into a
 * few stations anyway, the way the hull is: a reader can follow the ramp station by station,
 * and any wobble in the section it is lofted over shows up as one band instead of the pane.
 */
export const WINDSHIELD_BANDS = 3;

/**
 * How proud of the fuselage the glazing stands.
 *
 * The owner: "la cabina queda al mismo nivel del fuselaje" — the canopy is flush in
 * the roof, not raised on a hump, so the cabin's roof and the wing's top are one level (S13).
 * profile. A fifth of a millimetre of skin is all the glazing gets: enough that the
 * two surfaces cannot z-fight, and less than 1 % of the cabin's depth to the eye.
 */
export const CANOPY_PROUD_FACTOR = 1.005;

/**
 * There is no saddle any more.
 *
 * The owner: "el ala está sobre un pequeño cuadrado o rectángulo, la altura máxima de la
 * cabina debe de ser la altura máxima del ala también". The cabin's roof now *is* the wing's top
 * surface, so the wing fairings out of the cabin's roof instead of sitting on a pedestal: no
 * separate part, no step between them, and the wing's root is inside the cabin's volume.
 */

/**
 * The wingtip checker block, which is this aircraft's most identifiable marking.
 * Geometry, never a texture: `Tres cuartos - superior.jpg` and the underside shot
 * both show it on the upper and the lower surface of both tips.
 *
 * Its chordwise extent is not a ratio any more. The owner's reading of the stickers is
 * "run to the front of the wing … and not over the ailerons", so the block runs from the
 * leading edge aft to the aileron's hinge line — which the data file already places, as
 * `controlSurfaceChordM.aileron` over the local chord. `wingTipCheckerGrid` derives it.
 */
export const CHECKER_SPAN_TO_TIP_CHORD = 0.55;

/**
 * The checker block's spanwise cells: four, which is the count the photographs show, and
 * the unit the chordwise rows are derived from.
 */
export const CHECKER_COLUMNS = 4;

/**
 * How many chordwise strips each checker cell is cut into, in the cell's own colour.
 *
 * The wing's skin is a loft through the `CHORDWISE` samples, so it is faceted, and the
 * cell that reaches the leading edge would otherwise be one flat quad chording across the
 * nose's bend — floating a couple of millimetres off the foam at its aft edge. Two strips
 * put the paint back on the facets without changing a single cell's outline or colour.
 */
export const CHECKER_CELL_STRIPS = 2;

/** How far a painted band stands off the surface it is painted on, metres. */
export const PAINT_PROUD_M = 0.0004;

/**
 * How much of the local panel chord a hinged surface may take.
 *
 * The data file's `controlSurfaceChordM` is an *estimate* used by the core to turn
 * a published millimetre throw into a deflection angle. Used directly as a
 * geometric chord it would make the Ranger's elevator 70 % of the stabiliser and
 * its rudder 67 % of the fin — a different aircraft. So the hinge is placed where
 * the data says, and clamped here at a share a general-aviation surface actually
 * has: the surface geometry then follows the panel's own taper.
 */
export const CONTROL_SURFACE_CHORD_MAX_FRACTION = 0.45;

/** Dorsal fillet run ahead of the fin's leading edge, in fin root chords. */
export const DORSAL_FILLET_RUN_TO_FIN_CHORD = 0.45;

/** How far the dorsal fillet rises above the fuselage at the fin's leading edge. */
export const DORSAL_FILLET_RISE_TO_FIN_HEIGHT = 0.05;

/**
 * The two struts of a side's V meet one point on the wing; their roots sit this far
 * fore and aft of it, in root chords.
 *
 * `Reference/Tres cuartos lateral.jpg` and `...-Vista inferior.jpg` show a pair a
 * side, converging on the wing at about mid-span. The pair is near-vertical *in the
 * side view* (a slim V); from the front each brace is a shallow diagonal, because
 * mid-span is 0.30 m out from a 0.04 m-wide fuselage — geometry, not choice.
 */
export const WING_STRUT_ROOT_SEPARATION_TO_ROOT_CHORD = 0.18;

/** How far the main leg's attachment sits aft of its axle: the legs rake forward. */
export const MAIN_LEG_RAKE_TO_ROOT_CHORD = 0.22;

/** How far the nose leg's attachment sits aft of its axle. */
export const NOSE_LEG_RAKE_TO_ROOT_CHORD = 0.17;

/**
 * How far the tail leg's attachment sits **ahead** of its axle, in root chords.
 *
 * The mirror of the nose leg's rake: a tail wheel hangs from a short fork whose trunnion is ahead of
 * the wheel, so the strut runs down and back to the axle. A declared shape ratio, not a published
 * dimension — FMS publishes the tyre and the layout, not the fork's length, and the PA-18's
 * three-view (S5, not yet received) is what would replace it.
 */
export const TAIL_LEG_RAKE_TO_ROOT_CHORD = 0.09;

/** Wing strut radius, metres: the real model's plastic struts are flat, not rods. */
export const WING_STRUT_HALF_WIDTH_M = 0.009;

/** Wing strut thickness, metres (half of it). */
export const WING_STRUT_HALF_THICKNESS_M = 0.0025;

/** Where a wing strut meets the wing, as a fraction of the semi-span. */
export const WING_STRUT_STATION_TO_HALF_SPAN = 0.55;

/** Main gear leg half width, metres: CNC metal, flat and thin. */
export const GEAR_LEG_HALF_WIDTH_M = 0.007;

/** Main gear leg half thickness, metres. */
export const GEAR_LEG_HALF_THICKNESS_M = 0.002;

/** Gear leg (strut) radius, metres: the axles, and the nose leg's shaft. */
export const GEAR_LEG_RADIUS_M = 0.004;

/** Nose leg coil spring: rings, coil radius and wire radius, in wheel radii. */
export const NOSE_SPRING_RINGS = 5;

/** Coil radius of the nose spring, over the wheel radius. */
export const NOSE_SPRING_RADIUS_TO_WHEEL_RADIUS = 0.3;

/** Wire radius of the nose spring, over the wheel radius. */
export const NOSE_SPRING_WIRE_TO_WHEEL_RADIUS = 0.06;

/** Fork plate thickness, over the wheel radius. */
export const NOSE_FORK_THICKNESS_TO_WHEEL_RADIUS = 0.12;

/** How far the axle stub reaches past the wheel, over the tyre width. */
export const AXLE_STUB_OVERSHOOT_TO_WHEEL_WIDTH = 0.15;

/** Navigation light radius, over the wheel radius: the model's preinstalled LEDs. */
export const NAV_LIGHT_RADIUS_TO_WHEEL_RADIUS = 0.12;

/**
 * An airframe's paint, in hexes three can read.
 *
 * The palette lives here rather than in `airframe.ts` because the fuselage and the lifting
 * surfaces are tinted *per vertex* in this file while `airframe.ts` builds its materials
 * from the same table, so there is one colour per part and not two that can drift. Which
 * palette an airframe gets is its shape profile's: the Ranger's is the red original of the
 * owner's photographs, the Cub's is the single colour the second requirement of T4 asks for.
 */
export interface LiveryPalette {
  /** The airframe's own colour: upper fuselage, wing and tailplane above the mid-plane, the fin, the cabin frame. */
  readonly body: number;
  /** Beneath the belt line and under the wings. Equal to `body` on a single-colour airframe. */
  readonly underside: number;
  /** The accent band along the fuselage side. */
  readonly accent: number;
  /** The glazing: dark and nearly opaque. */
  readonly glass: number;
  readonly spinner: number;
  readonly hub: number;
  readonly propeller: number;
  readonly propellerTip: number;
  readonly checkerDark: number;
  readonly checkerLight: number;
  readonly hardwareDark: number;
  readonly hardwareMetal: number;
  readonly hardwareLight: number;
}

/**
 * The Ranger's palette: the red original, as the owner's photographs show it.
 *
 * `Lateral.jpg` and `Morro.jpg`: a red upper cowl, upper fuselage and fin; white
 * beneath the belt line and under the wings; a dark blue accent stripe along the
 * fuselage side; a dark canopy frame with a roof band; a black propeller with white
 * tips; a light spinner and light wheel hubs. `Tres cuartos - superior.jpg` shows
 * the wing's *upper* surface red and the underside white, which is what the vertex
 * tints carry. The checkered markings stay geometry (their squares must not depend on the
 * atlas' resolution); the registration is painted into the generated livery atlas
 * (`AIRFRAME_LIVERY_SCHEMES`), which is the one image `T4` lets the airframe carry.
 */
export const LIVERY: LiveryPalette = {
  body: 0xb3261c,
  underside: 0xf7f6f0,
  accent: 0x1c3f7a,
  glass: 0x0b0f13,
  spinner: 0xdcdcd8,
  hub: 0xe8e8e4,
  propeller: 0x141416,
  propellerTip: 0xf4f4f0,
  checkerDark: 0x17171a,
  checkerLight: 0xf2f1ea,
  hardwareDark: 0x2a2c30,
  hardwareMetal: 0x8c9298,
  hardwareLight: 0xdcdcd8,
};

/**
 * The Super Cub's palette: a single-colour airframe with its own trim.
 *
 * The owner's second model is painted one colour — the classic Cub yellow over the
 * whole airframe, fuselage, wings, tailplane and fin — with a near-black band along
 * the fuselage side. So `body` and `underside` are **the same colour**: the
 * two-tone rule the builders apply then paints one colour, instead of the Ranger's
 * red-over-white, and no separate code path has to exist for a single-colour
 * airframe. The checkers live in the palette because they are the Ranger's paint,
 * not because the Cub has any: `markings.wingTipCheckers` is what decides that.
 */
export const CUB_LIVERY: LiveryPalette = {
  body: 0xe8b21a,
  underside: 0xe8b21a,
  // The Cub's accent band is the scheme's blue, not the near-black it was before `T4`: the owner's
  // second airframe is yellow with a blue cheat line, and the accent is the only field that carries it.
  accent: 0x1d4f9c,
  glass: 0x0b0f13,
  spinner: 0xdcdcd8,
  hub: 0xe8e8e4,
  propeller: 0x141416,
  propellerTip: 0xf4f4f0,
  checkerDark: 0x17171a,
  checkerLight: 0xf2f1ea,
  hardwareDark: 0x2a2c30,
  hardwareMetal: 0x8c9298,
  hardwareLight: 0xdcdcd8,
};

/* -------------------------------------------------------------------------- */
/* The generated livery atlas, its UV regions and the schemes painted into it   */
/* -------------------------------------------------------------------------- */

/** Which generated image set an airframe uses: the stem of its files under `src/assets/airframe/`. */
export type AirframeTextureStem = 'ranger' | 'cub';

/**
 * The livery atlas: one square texture per airframe, packed into three UV regions.
 *
 * `T4` replaces the repository's "flat colours only" rule for the airframe with three generated
 * images per aircraft — the colour livery, a roughness map and a bump map — and this is the single
 * layout all three share, so a feature painted dark in the livery sits in the same texels as the
 * groove it bumps and the satin it polishes.
 *
 * The regions are deliberately **not** equal thirds, because their surfaces are not: the hull is the
 * largest skin and carries the only lettering, the wing/tailplane family is the next, and the fin and
 * rudder are small. What each region buys is stated beside the projection below, in texels per
 * metre, and the aggregate is what `uvStats` reports.
 *
 * The vertical axis is a full 0..1 in every region: the hull wraps its circumference around it
 * (so a seam triangle can be unwrapped to `v > 1` and read through the texture's repeat), and the
 * planar families spend it on their long dimension. The horizontal axis splits into the regions.
 */
export const HULL_UV_REGION = { u0: 0, u1: 0.66, v0: 0, v1: 1 } as const;
export const PANEL_UV_REGION = { u0: 0.66, u1: 0.86, v0: 0, v1: 1 } as const;
export const PLATE_UV_REGION = { u0: 0.86, u1: 1, v0: 0, v1: 1 } as const;

/**
 * The livery atlas' resolution, texels a side.
 *
 * The number is the instrument's as much as the texture's: `uvStats` divides by it to report a texel
 * density, and the livery assertion in `tests/presentation.test.ts` samples a marking at the density
 * this size gives. `L9` left T4 the rule "below ~1 texel/mm the 2 mm chamfers read as one texel", so
 * the size is chosen against the surface, not picked round: see the projection table below.
 */
export const LIVERY_TEXTURE_SIZE_PX = 2048;

/** The roughness map's size: the material's response is low-frequency next to the paint. */
export const ROUGHNESS_TEXTURE_SIZE_PX = 1024;

/** The bump map's size: grain and groove are read at the same scale as the roughness. */
export const BUMP_TEXTURE_SIZE_PX = 1024;

/**
 * The livery scheme: what is painted on one airframe, in the atlas' own coordinates.
 *
 * The owner delegated the liveries ("lo que te parezca mejor, solo dame modelos decentes"), so the
 * schemes are declared here rather than inferred from a photograph: the Ranger keeps the red and
 * white of his own airframe and gains a registration, the Cub is yellow with a blue cheat line and
 * its own registration. The registration is fictional-looking on purpose — it is this simulator's
 * own paint, not a reproduction of a real aircraft's paperwork — and the sidecar next to every PNG
 * says so.
 */
export interface LiveryScheme {
  readonly textureStem: AirframeTextureStem;
  /** The registration painted on the starboard side, e.g. `N1220R`. */
  readonly registration: string;
  /** Axial fraction where the registration starts, nose 0 to tail 1. */
  readonly registrationAxialFrom: number;
  /** Circumferential fraction of the starboard side: 0 crown, 0.25 mid-side, 0.5 belly. */
  readonly registrationCircumferential: number;
  /** A glyph column's width in atlas texels, and its height in atlas texels. */
  readonly letterWidthPx: number;
  readonly letterHeightPx: number;
  /**
   * Axial fraction (nose 0, tail 1) of the accent band's *assertion station*: a place on the hull
   * where the cheat line is a clean, unobstructed band and the paint above it is the body colour. The
   * livery test samples the rendered side view there; it is declared beside the scheme so the station
   * is part of the paint, not a number a test happened to like.
   */
  readonly accentBandAxial: number;
  /** Whether the wings carry the geometry checker block (the Ranger's paint, not the Cub's). */
  readonly checkers: boolean;
}

/**
 * The two schemes, chosen and declared here so the painter and the assertion read one source.
 *
 * The sizes are set by the atlas' own density. The hull's axial axis is 0.66 of 2048 texels over
 * 0.947 m on the Ranger: 1 427 texels/m, so a glyph column of 4 texels is 2.8 mm and the registration
 * is 0.10 m long; its circumferential axis is 2 048 texels over the 0.44 m perimeter, so a 7-row
 * glyph at 20 texels a row is 140 texels, 30 mm tall. A tall, narrow registration is what a 5x7
 * font at 4x20 gives, and it is legible in the 1000 px/m side view at 30 mm by 2.8 mm strokes. The
 * Cub's hull is longer and slightly slimmer, so the same 4x20 is 27 mm tall and 0.11 m long: both
 * clear the 1 texel/mm bar, and neither is stretched into mush.
 */
export const AIRFRAME_LIVERY_SCHEMES: Readonly<Record<AirframeTextureStem, LiveryScheme>> = {
  ranger: {
    textureStem: 'ranger',
    registration: 'N1220R',
    registrationAxialFrom: 0.63,
    registrationCircumferential: 0.32,
    letterWidthPx: 4,
    letterHeightPx: 20,
    // 0.84 L is the tail cone, aft of the cabin and clear of the registration.
    accentBandAxial: 0.84,
    checkers: true,
  },
  cub: {
    textureStem: 'cub',
    registration: 'N5188C',
    registrationAxialFrom: 0.64,
    registrationCircumferential: 0.32,
    letterWidthPx: 4,
    letterHeightPx: 20,
    // 0.68 L is just aft of the Cub's cabin, where its 13 mm cheat line is full height.
    accentBandAxial: 0.68,
    checkers: false,
  },
};

/**
 * The contrast a livery marking has to show against the paint beside it, as a luminance ratio.
 *
 * Two is a *stated* threshold rather than a measured one: it is the smallest ratio at which a mark
 * reads as a mark in the software rasteriser's linear light (a 50 % darker patch), and both schemes
 * clear it by a wide margin — the registration is near-black navy on white, and the dark checker on
 * the light one. The assertion in `tests/presentation.test.ts` fails if a marking is smeared into the
 * paint below this number, which is what "do not ship mush" means as a test.
 */
export const LIVERY_CONTRAST_RATIO = 2;

/**
 * The registration's rectangle in the livery atlas, texels and fractions.
 *
 * Exported so the painter (`airframe.ts`), the generator (`tools/art/generate.ts`) and the assertion
 * in `tests/presentation.test.ts` cannot disagree about where the paint is: all three call this.
 * `u` runs nose to tail across the hull region; `v` runs the circumference, so the text's top edge is
 * half a glyph above the declared circumferential station and its bottom edge half below.
 */
export function registrationUvRect(scheme: LiveryScheme): {
  readonly u0: number;
  readonly u1: number;
  readonly v0: number;
  readonly v1: number;
} {
  const u0 =
    HULL_UV_REGION.u0 +
    (HULL_UV_REGION.u1 - HULL_UV_REGION.u0) * scheme.registrationAxialFrom;
  const u1 = u0 + (scheme.registration.length * 6 * scheme.letterWidthPx) / LIVERY_TEXTURE_SIZE_PX;
  const half = (7 * scheme.letterHeightPx) / (2 * LIVERY_TEXTURE_SIZE_PX);
  return {
    u0,
    u1,
    v0: scheme.registrationCircumferential - half,
    v1: scheme.registrationCircumferential + half,
  };
}

/**
 * Points a fuselage section's ring is sampled with: twenty-three, three on each flat run
 * and two on each arc. The three on the slab side are what makes it *flat* — they lie on a
 * straight line, so no amount of sampling can round it off.
 */
export const FUSELAGE_SECTION_SAMPLES = 23;

/** The right slab's top, middle and bottom in `fuselageRingPoints`'s order. */
export const SECTION_RIGHT_SLAB_TOP = 5;
export const SECTION_RIGHT_SLAB_MIDDLE = 6;
export const SECTION_RIGHT_SLAB_BOTTOM = 7;

/** The crown's apex and its right-hand end. */
export const SECTION_ROOF_CENTRE = 0;
export const SECTION_ROOF_RIGHT = 2;

/** The belly's keel. */
export const SECTION_BELLY_CENTRE = 11;

/** The factor a painted band stands off the skin by, so it cannot z-fight. */
export const SECTION_PROUD_FACTOR = 1.012;

/**
 * How much prouder than the glazing the frame's members stand, as a factor of the section.
 *
 * The glazing stands `SECTION_PROUD_FACTOR` off the skin, and half a millimetre beyond that
 * is a member laid on the glass — enough to be seen, little enough not to float: on the
 * flanks half a millimetre, at the crown a fifth of one.
 */
const CANOPY_FRAME_PROUD_FACTOR = SECTION_PROUD_FACTOR + 0.008;

/* -------------------------------------------------------------------------- */
/* Dimensions                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * A lifting surface laid out flat (wing or tailplane), in local three axes.
 *
 * `cornerToTipChord` is the planform's own tip rounding: the Ranger's wing and tailplane
 * are squared with a small corner, a Super Cub's wing is rounded over 13 % of its half
 * span. It lives on the panel because it is what `panelPlanformAt` draws, and it is a
 * profile value because the two aircraft round their tips differently.
 */
export interface PanelDimensions {
  readonly span: number;
  readonly rootChord: number;
  readonly tipChord: number;
  /** The tip corner's radius over the tip chord. The cornered family's only shaping number; **0**
   * on a sampled planform, which has no corner and never reads it. */
  readonly cornerToTipChord: number;
  /**
   * The sampled planform, when the airframe's profile declares one.
   *
   * Absent — the Ranger's planform, unchanged — the chord tapers linearly to `tipChord` and the
   * last stretch is the corner of `cornerToTipChord`. A table here replaces both: the panel's chord
   * **and** the station of its leading edge are read station by station off the table, so the
   * planform is the outline that was measured rather than a curve fitted to it. The declared
   * `area` is then the area that outline encloses, and the root chord is solved from it
   * (`planformMeanChordRatio`), so a data file whose area moved would move the panel with it.
   *
   * That is the Super Cub's stabiliser: the owner's three-view traced in
   * `tools/fit/pa18-reference.json`, whose planform is full-chord inboard and closes on an
   * elliptical tip — not the triangle a linear taper draws, and not the fitted
   * `rootChord * (1 - u) ** 0.5` curve the first version of it used either
   * (`L14` of `odd/tasks/pa18-super-cub.md`).
   */
  readonly planform?: readonly PanelPlanformPoint[];
  /** Planform area of the panel, `span * (root + tip) / 2`. */
  readonly area: number;
  readonly thickness: number;
  /** Local x of the leading edge at the root; + is forward. */
  readonly leadingEdgeX: number;
  /** Local y (up) of the panel's mid-plane. */
  readonly midPlaneY: number;
}

/**
 * One station of a sampled planform, in the panel's own proportions.
 *
 * Every number is a share of the panel's own root chord, so the same table describes the shape at
 * any size: the data file's area and span set the root chord and the table places both edges.
 */
export interface PanelPlanformPoint {
  /** Spanwise station over the panel's semi-span: 0 at the root, 1 at the tip. */
  readonly u: number;
  /** This station's chord, over the panel's root chord. */
  readonly chordToRootChord: number;
  /** How far **aft** of the root's leading edge this station's leading edge sits, over the root chord. */
  readonly leadingShiftToRootChord: number;
}

/** The vertical fin: a panel standing on the fuselage. */
export interface FinDimensions {
  readonly height: number;
  readonly rootChord: number;
  readonly tipChord: number;
  readonly area: number;
  readonly thickness: number;
  readonly leadingEdgeX: number;
  /**
   * Local y of the fin's base **at its own leading-edge station**.
   *
   * On the tail-cone base that is the straight line the plate's bottom edge is drawn on (and the
   * plate is buried below it). On a traced outline it is the skin at the fin's forward-most base
   * point: the base edge follows `fuselageTopAt` aft from there to the hinge, so the plate's lowest
   * point is on the skin rather than buried under it.
   */
  readonly baseY: number;
  /**
   * The traced outline, when the airframe's profile declares one — or absent, the trapezium.
   *
   * Absent (the Ranger) the plate starts on the tail cone's bottom line and its leading edge is a
   * straight sweep, its trailing edge vertical. Declared, the plate is the drawing's own silhouette
   * and therefore **stands on the skin**: its leading and trailing edges are sampled from the
   * profile, `height` is the depth above that skin, and `rootChord` is the chord at the base —
   * solved from the declared area, so the plate drawn and the area the physics flies are one shape
   * (`L14` of `odd/tasks/pa18-super-cub.md`).
   */
  readonly outline?: FinOutline;
}

/**
 * A traced fin outline: its leading and trailing edges, sampled at heights.
 *
 * The Super Cub's fin is one curved silhouette — a leading edge that springs out of the fuselage, a
 * rounded top and a trailing edge that curves forward again to the tailpost — and no two-parameter
 * law draws it: a sweep exponent plus a rake leaves the drawn outline 11 % short of the area the
 * drawing encloses, and the first versions had the fin standing nearly a fifth of a metre too tall
 * (`L13`). The owner's three-view gives the outline itself, so the profile carries it station by
 * station, exactly as the fuselage's aft body is carried (`cubAftStations`).
 *
 * Both edges are **shares of the fin's own root chord** and are measured **forward of the
 * tailpost**, which is the one station the published length fixes: the trailing edge is 0 at the
 * base by definition and sweeps forward with height, and the leading edge starts at the fin's
 * forward-most point on the skin (`L14`).
 */
export interface FinOutline {
  /** The leading edge at each height fraction `v` of the fin's height. */
  readonly leadingEdge: readonly FinEdgePoint[];
  /** The rudder's trailing edge at each height fraction: 0 at the base, the tailpost itself. */
  readonly trailingEdge: readonly FinEdgePoint[];
}

/** One sample of a traced fin edge: a height fraction and how far forward of the tailpost it sits. */
export interface FinEdgePoint {
  /** Height above the skin, over the fin's height: 0 on the skin, 1 at the top. */
  readonly v: number;
  /** How far forward of the tailpost this edge sits at that height, over the root chord. */
  readonly forwardToRootChord: number;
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

/** The wheel the layout puts at the third station: a tricycle's nose wheel, or a taildragger's tail wheel. */
export type ThirdStationId = 'nose' | 'tail';

/**
 * The gear as three stations, a track and the two tyre sizes the layout declares.
 *
 * **The third station is named by its role, not by the Ranger's layout.** It is a
 * *nose* leg ahead of the CG on a tricycle and a *tail* leg behind it on a taildragger,
 * and the data file gives each layout its own names for the signed arm that places it
 * (`GearParams` in `src/core/aircraft.ts`). This interface therefore states what a
 * layout can satisfy honestly on both aircraft: `thirdStationX` and `thirdStationId`
 * for the wheel at the back or the front, and the third tyre's own radius and width
 * beside the main wheel's, because the PA-18's 0.020 m tail wheel is not its 0.0794 m
 * balloon tyre. A tricycle's third wheel happens to be the same size as its mains;
 * that is a fact of its data, not an assumption this file is allowed to make.
 *
 * **Why it is built from `gearStations`, and why a NaN cannot escape.** The arms in
 * the data file are positive magnitudes whose *names* state a direction, so a
 * renderer that read `mainWheelArmBehindCg` or `noseWheelArmAheadOfCg` would re-derive
 * a layout rule of its own and get `NaN` from a taildragger, whose arms are the other
 * pair (`validateAircraft` writes the arm a layout does not have as `NaN`, never as a
 * plausible lie). `gearStations(aircraft)` is the one place both layouts become signed
 * body-axis offsets, so the dimensions are read from it and from nothing else. The
 * builder then refuses a station it cannot place, naming the field and the aircraft:
 * a gear dimension that is not a number is a build failure, never a mesh with `NaN`
 * vertices that three.js can only warn about.
 */
export interface GearDimensions {
  /** Local x of the main axle line: signed, positive ahead of the CG. */
  readonly mainStationX: number;
  /** Local x of the third axle: the nose wheel ahead on a tricycle, the tail wheel behind. */
  readonly thirdStationX: number;
  /** Whether the third station is the tricycle's `nose` wheel or the taildragger's `tail` wheel. */
  readonly thirdStationId: ThirdStationId;
  readonly halfTrack: number;
  readonly track: number;
  /** Main tyre radius and width: the balloon tyre the mains stand on. */
  readonly wheelRadius: number;
  readonly wheelWidth: number;
  /** The third tyre's own radius and width: the tail wheel is smaller than the mains. */
  readonly thirdWheelRadius: number;
  readonly thirdWheelWidth: number;
  /** Local y of the main axle line, negative because it is below the CG. */
  readonly axleY: number;
  /** Local y of the third axle, from the third station's own drop below the CG. */
  readonly thirdAxleY: number;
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

/**
 * A movable surface: where its hinge is and how much of the panel it takes.
 *
 * `chord` is the data file's own estimate, kept so a reader can see what the
 * hinge was placed from; the surface's *geometry* follows the panel's taper.
 */
export interface SurfaceDimensions {
  /** The data file's chord for this surface, metres. */
  readonly chord: number;
  /** Local x of the hinge line at the root of the surface. */
  readonly hingeX: number;
  /** Local x of the panel's chord forward of the hinge, metres. */
  readonly fixedChord: number;
  /** The surface's chord at its innermost station, over the local panel chord. */
  readonly chordFraction: number;
}

/** The ailerons: one per wing, outboard, in metres from the centreline. */
export interface AileronDimensions extends SurfaceDimensions {
  readonly innerZ: number;
  readonly outerZ: number;
}

/**
 * The flaps: one per wing, inboard, on the same kind of hinge as the ailerons.
 *
 * A flap is an **optional** surface, the way `control.flaps` is an optional group in the airframe
 * (`S8` of `odd/tasks/pa18-super-cub.md`): an airframe that declares none has no flap dimensions at
 * all, and the model therefore carries no flap part. `spanwiseFraction` is the group's own declared
 * share of each semi-span, kept here so a test can read what the surface was sized from.
 */
export interface FlapDimensions extends SurfaceDimensions {
  /** The inboard edge, in metres from the centreline: the centreline itself, because the file
   * measures its share from there and declares no inboard margin. */
  readonly innerZ: number;
  /** The outboard edge: `spanwiseFraction` of the semi-span. */
  readonly outerZ: number;
  /** The share of each semi-span the surface covers: the data file's `spanwiseFraction`. */
  readonly spanwiseFraction: number;
}

/** A point in the airframe's local axes. */
export interface Point3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** One wing strut: its root on the lower fuselage and its tip under the wing. */
export interface StrutDimensions {
  readonly root: Point3;
  readonly tip: Point3;
}

/**
 * The cabin greenhouse: a distinct volume on the fuselage's deck.
 *
 * `deckY` is the fuselage's own top line under the cabin and `roofY` the greenhouse's
 * roof; `height` is the step between them (0.42 of the published cabin depth). The
 * greenhouse is narrower than the hull — it stands on the deck's flat run — so its
 * sides are inboard of the hull's shoulders and the step reads from the front too.
 */
export interface CabinDimensions {
  readonly stationX: number;
  readonly length: number;
  /**
   * The greenhouse's base line: the fuselage's own top at the cabin's **middle** station.
   *
   * `deckFrontY`/`deckRearY` are the same line at the cabin's front and rear, so a hull whose top
   * rises aft carries the greenhouse's base with it (the Super Cub). On the Ranger all three are the
   * same number and `cabinDeckAt` is its constant.
   */
  readonly deckY: number;
  readonly deckFrontY: number;
  readonly deckRearY: number;
  readonly roofY: number;
  readonly height: number;
  /**
   * The greenhouse's base line, sampled across the cabin, when it follows the hull's own skin.
   *
   * Present when the profile declares `cabin.deckFrom: 'skin'` (the Super Cub, `F6`): the floor is
   * `fuselageTopAt` station by station, and these are the samples `cabinDeckAt` interpolates between.
   * **Absent** on a deck that is a line (`'line'`, the Ranger), where `deckFrontY`/`deckRearY` are the
   * whole rule and `cabinDeckAt` is the straight interpolation that mesh has always used.
   */
  readonly deckSamples?: readonly DeckSample[];
  /** The greenhouse's half width at its base, at the cabin's **middle** station. */
  readonly halfWidth: number;
  /** The same at the cabin's front station (`frontX`) and at its rear (`rearX`). */
  readonly halfWidthFront: number;
  readonly halfWidthRear: number;
  /** The greenhouse's roof, flat between its shoulder radii. */
  readonly roofHalfWidth: number;
  readonly corner: number;
  /** The glazing's lower edge, at the cabin's middle station (`cabinSillAt` per station). */
  readonly sillY: number;
  /** The glazing's lower edge above its own station's deck, over that station's rise. */
  readonly sillToHeight: number;
  /**
   * How far up the windshield's rise the greenhouse's **front ring** sits, over that rise.
   *
   * The front ring cannot be degenerate, so it starts a little above the deck: the Ranger's 0.16 is
   * the mesh it has always drawn, and the Super Cub's 0.02 keeps its windshield's base on the hood
   * line the three-view draws — a 0.16 share lifted its front edge 9 mm off that line and put the
   * step in the cowl's top line that `L14` removes.
   */
  readonly frontEdgeShare: number;
  /** The cabin's front and rear edges. */
  readonly frontX: number;
  readonly rearX: number;
  /** The flat roof's span, between the two slopes. */
  readonly roofRearX: number;
  readonly roofFrontX: number;
  readonly roofLength: number;
  /** The windshield's run and the rear transition's: the front is the steeper. */
  readonly frontRun: number;
  readonly rearRun: number;
}

/** One point of the greenhouse's base line on the skin: a local x and the height there. */
export interface DeckSample {
  readonly x: number;
  readonly y: number;
}

/** A navigation light: a lens at the wingtip or on the tail. */
export interface NavLightDimensions {
  readonly name: 'left' | 'right' | 'tail';
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius: number;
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
  readonly aileron: AileronDimensions;
  /**
   * The flaps, when the airframe declares them; **absent** on an airframe with none.
   *
   * Absent rather than empty on purpose: a FlapDimensions of zero chord would still be a flap the
   * builders could draw, and the Ranger has no such surface. `undefined` is what makes the model
   * carry no flap part at all and its mesh stay the one it had before this surface existed.
   */
  readonly flaps?: FlapDimensions;
  readonly elevator: SurfaceDimensions;
  readonly rudder: SurfaceDimensions;
  readonly navLights: readonly NavLightDimensions[];
  /** The wing struts: two per side, meeting the wing at one point. */
  readonly struts: readonly StrutDimensions[];
  /** The cabin greenhouse: the volume the wing fairings out of. */
  readonly cabin: CabinDimensions;
  /** The airframe's shape profile: the stations, sections, palette and markings it was built from. */
  readonly profile: ShapeProfile;
  /** The profile's fuselage station table, which every section is read from. */
  readonly stations: readonly FuselageStation[];
  /** CG height above the strip with all three wheels on it, metres. */
  readonly restHeight: number;
}

/**
 * One station of the fuselage's section family, in fractions.
 *
 * This is the correction the owner's last message demands: "El fuselaje no es la
 * forma de un misil, el fuselaje debe de ser acorde al real". A foam trainer's hull
 * is not a tube of circles shrinking to a point — it is a box with **slab sides**, a
 * flat belly under the cabin, a blunt cowl face and a tail cone that steps down in
 * section while keeping its flat sides.
 *
 * The four corners are **not one radius**, and that is the correction the builder's
 * plan (`Reference/Hostettler_Cessna_150_merged.pdf`, the Cessna 150/152 "AeroBrat",
 * formers F1–F10) settles. Measured off the plan's own half-sections, about the
 * centreline the sheet draws at the right of each former, every section is:
 *
 * - a **rounded crown**: a shoulder radius of **0.69–0.94 of the half width** (mean
 *   0.80), leaving a flat run at the top of only 0.06–0.31 of the half width;
 * - a **near-vertical slab side** over 20–35 % of the depth, which is where the navy
 *   stripe and the door posts are painted;
 * - a **wide belly radius** of 0.69–0.94 of the half width, so the belly's flat run is
 *   short and the section turns under instead of being a box with clipped corners;
 * - a depth of **1.68–2.03 half widths** (the cabin formers F2/F2A: 1.82 and 1.80).
 *
 * The silhouette before this table was one `corner` of 0.35 of the half width on all
 * four corners, a flat crown run of 0.65 and a flat side of 66 % of the depth — the
 * "rounded rectangle of constant corner radius" the plan contradicts. `shoulder` is
 * the crown's radius and `corner` the belly's, both measured *against the section's own
 * half width* the way the plan measures them, so a section that narrows toward the tail
 * keeps the family's shape and the family still scales with the data file.
 */
export interface FractionalFuselageStation {
  /** Fraction of the published length from the spinner tip. */
  readonly t: number;
  /** Half width, over the fuselage's half width. */
  readonly halfWidth: number;
  /** Top line, over the fuselage's half height: positive is up. */
  readonly top: number;
  /** Bottom line, over the fuselage's half height: negative is down. */
  readonly bottom: number;
  /** The crown's (shoulder) radius, over the section's own half width. */
  readonly shoulder: number;
  /** The belly's radius, over the section's own half width. */
  readonly corner: number;
}

/**
 * One station of a fuselage whose box was **measured off a drawing**, not scaled from one width.
 *
 * The fractional family above is one width and one height for the whole hull, with the section's
 * proportions carried station by station — which is right for an airframe whose sections nobody
 * has drawn (the Ranger, measured off photographs and the Cessna 150 plan's formers). It cannot
 * express a fuselage whose **breadth** was traced: a Super Cub's cowl is 0.132 m wide, its
 * windshield's shoulder 0.118 m, its cabin 0.139 m and its tailpost under 0.02 m, and no single
 * scalar times a Cessna-derived table gives those numbers (`L16` of `odd/tasks/pa18-super-cub.md`).
 *
 * So a measured station carries the box itself: half width, top line and bottom line, each a share
 * of the **published length** the drawing was carried onto. One dimension scales all three axes, so
 * a published length edited in a data file still moves the whole measured hull with it, and the two
 * corner radii stay what they are on the fractional family — *shares of the section's own half
 * width*, which is the section's character and not a measurement of it.
 */
export interface MeasuredFuselageStation {
  /** Fraction of the published length from the spinner tip. */
  readonly t: number;
  /** Half width, over the published length. */
  readonly halfWidthToLength: number;
  /** Top line above the thrust line, over the published length: positive is up. */
  readonly topToLength: number;
  /** Bottom line below the thrust line, over the published length: negative is down. */
  readonly bottomToLength: number;
  /** The crown's (shoulder) radius, over the section's own half width. */
  readonly shoulder: number;
  /** The belly's radius, over the section's own half width. */
  readonly corner: number;
}

/**
 * One station of the section family: the fractional family, or a measured one.
 *
 * A profile declares one kind throughout, except for the parts of the hull its drawing does not
 * give — the Super Cub's three spinner rings are the fractional family's, because the spinner is a
 * declared shape and not a measurement of the hull.
 */
export type FuselageStation = FractionalFuselageStation | MeasuredFuselageStation;

/**
 * The station table: the proportions off the photographs, the section family off the plan.
 *
 * The shapes it encodes, station by station: a small ring at the spinner's base
 * (0.067), the **cowl's blunt forward face** one step out (0.072 — the face the
 * spinner sits in the middle of, `Morro.jpg`), a cowl that is nearly full width by
 * 0.12, the cabin at its full section from 0.36 to 0.62 with the **belly flat**, then
 * a tail cone that rises off the belly while the top line gives up much less (0.72 to
 * 1.0), ending as a small rounded section at the fin instead of a point.
 *
 * The `shoulder` and `corner` columns are the plan's measurements, station by station:
 * the cabin is F2A/F2 (0.69–0.80 / 0.82–0.94), the shoulder *grows* toward the tail as the
 * aft formers do (D: 0.88/0.69, E: 0.94/0.88, F: 0.94/0.94) — a tail cone that is almost
 * round in section while the cabin keeps the widest slab — and the cowl's face (0.62/0.80)
 * is the plan's F1 (0.75/0.93) drawn a little tighter, because it is the face the spinner
 * sits in and the blunt step has to stay a step.
 */
const FUSELAGE_STATIONS: readonly FractionalFuselageStation[] = [
  { t: 0.0, halfWidth: 0.02, top: 0.02, bottom: -0.02, shoulder: 0.35, corner: 0.35 },
  { t: 0.02, halfWidth: 0.2, top: 0.16, bottom: -0.16, shoulder: 0.45, corner: 0.45 },
  { t: 0.067, halfWidth: 0.3, top: 0.26, bottom: -0.26, shoulder: 0.5, corner: 0.5 },
  // The cowl's forward face: one step out from the spinner's base, and blunt. The plan's F1.
  { t: 0.072, halfWidth: 0.88, top: 0.76, bottom: -0.76, shoulder: 0.62, corner: 0.8 },
  { t: 0.12, halfWidth: 0.95, top: 0.86, bottom: -0.86, shoulder: 0.68, corner: 0.82 },
  { t: 0.18, halfWidth: 0.99, top: 0.92, bottom: -0.92, shoulder: 0.71, corner: 0.84 },
  { t: 0.26, halfWidth: 1.0, top: 0.94, bottom: -0.96, shoulder: 0.73, corner: 0.86 },
  // The deck: the fuselage's top line under the cabin, where the greenhouse sits. F2/F2A.
  { t: 0.36, halfWidth: 1.0, top: 0.9, bottom: -1.0, shoulder: 0.75, corner: 0.84 },
  { t: 0.5, halfWidth: 1.0, top: 0.9, bottom: -1.0, shoulder: 0.75, corner: 0.8 },
  { t: 0.62, halfWidth: 1.0, top: 0.9, bottom: -0.99, shoulder: 0.76, corner: 0.78 },
  { t: 0.72, halfWidth: 0.97, top: 0.93, bottom: -0.9, shoulder: 0.8, corner: 0.74 },
  { t: 0.8, halfWidth: 0.88, top: 0.95, bottom: -0.76, shoulder: 0.84, corner: 0.71 },
  { t: 0.88, halfWidth: 0.7, top: 0.88, bottom: -0.56, shoulder: 0.88, corner: 0.7 },
  { t: 0.95, halfWidth: 0.44, top: 0.76, bottom: -0.36, shoulder: 0.92, corner: 0.76 },
  { t: 1.0, halfWidth: 0.26, top: 0.66, bottom: -0.24, shoulder: 0.94, corner: 0.84 },
];

/**
 * The Super Cub's hull, **measured**: three curves off the owner's three-view, and the station table
 * built from them.
 *
 * `L13` and `L14` fitted this hull's *length* and *height* to `Reference/piper_pa_18_super_cub.jpg`
 * — the cowl's blunt face, the low hood, the deck through the cabin, the spine to the fin — and left
 * its **breadth** as one number: 118 plan-view units, 0.1339 m, times a table of section shares
 * inherited from the Cessna 150 the Ranger is drawn from (`FUSELAGE_STATIONS`). That is why every
 * refit still left the aircraft reading wrong beside the drawing: a side silhouette cannot see
 * width, and the cowl's widening, the cabin's breadth and the tail's taper were the trainer's.
 * `L16` traces the top view's own outline (`pa18-reference.json`'s `fuselagePlanWidth`) and this
 * table is the drawing's box at every station it uses — cowl, cabin, aft body, tailpost — in metres
 * on the published 1.136 m, instead of a scalar width times another aircraft's proportions.
 *
 * **What is measured, and what is not.**
 *
 * - the **half width** is the traced plan outline: 0.0660 m through the cowl, 0.0571–0.0598 m at the
 *   windshield's shoulder, 0.0696 m at the cabin (its widest, 0.139 m across) and then the drawing's
 *   own taper — 0.0419 m at the cabin's rear, 0.0238 m at 0.8 L, and the 0.0071 m the read stops on
 *   where the hull closes behind the fin's leading edge;
 * - the **top line** is the traced side view's top wherever the hull *is* that view's top line: from
 *   the cowl to the windshield's base, and from the cabin's rear ramp aft. Under the cabin the wing
 *   is the top line — the trace there is its upper surface, 0.128–0.142 m — so the hull's own top
 *   through the greenhouse is the deck `L13`/`L14` fitted, which `CUB_CABIN_TOP` carries; that is a
 *   declared shape and is labelled as one;
 * - the **bottom line** is the traced belly the whole length, clamped at the thrust line where the
 *   drawing's belly reaches it;
 * - the two **radii** are the section's *character*, not a measurement: a round cowl (0.98–1.0 of the
 *   half width, so the engine sits inside it), slab sides under the cabin (0.34/0.46) and a cone
 *   that gets rounder toward the tail (0.34+0.56 s^1.1 over 0.48+0.44 s^1.1) — the two section
 *   judgements `L7`/`L10` read off the drawings, kept exactly.
 *
 * The three spinner rings (0, 0.015, 0.0443) stay the **fractional** family: the drawing draws the
 * spinner as a solid block, so its cone is a declared shape scaled by the profile's
 * `widthToWingspan` and not a measurement of the hull.
 *
 * Every column of the three tables below is the trace divided by the published 1.136 m it was
 * carried onto (`pa18-reference.json`'s `carriedOnto.length`), so a published length edited in a
 * data file scales the whole measured hull with it; `tests/fit.test.ts` compares the tables with
 * the JSON.
 */
export type HullCurvePoint = readonly [
  /** Fraction of the published length aft of the nose. */
  x: number,
  /** The curve's own value at that station, over the published length. */
  value: number,
];

/**
 * The hull's traced **plan half width**, sampled off `fuselagePlanWidth` at a 10 mm pitch and
 * **carried onto the published length**: the top view is calibrated by the span and draws the
 * aircraft 1.0988 m long, so a station read off it is 3.3 % short and is multiplied by that carry
 * (`carriedOnto.length / calibration.topViewLength.metres`) — the same correction the stabiliser's
 * trailing edge takes (`L14`). Its *values* are spanwise and carry nothing.
 *
 * Both steps the drawing draws are in it, from both sides: the cabin's box widens 0.0107 m where it
 * begins at the wing's trailing edge (0.0589 → 0.0696 m a side across the read's 10 mm gap there) and
 * the cowl's rear narrows 0.0054 m at 0.145 m. Nothing is smoothed by hand: the table is the read, at
 * a pitch fine enough that the panel between two of its stations is within 1.5 mm of the trace
 * everywhere.
 */
export const CUB_PLAN_HALF_WIDTH: readonly HullCurvePoint[] = [
  [0.032762, 0.051366], [0.039587, 0.057255], [0.041862, 0.057989], [0.046412, 0.0581],
  [0.053238, 0.0581], [0.060063, 0.0581], [0.066888, 0.0581], [0.073714, 0.0581],
  [0.080539, 0.0581], [0.087364, 0.0581], [0.09419, 0.0581], [0.101015, 0.0581],
  [0.10784, 0.058475], [0.114666, 0.058886], [0.121491, 0.058886], [0.124676, 0.058886],
  [0.128316, 0.057282], [0.134687, 0.054201], [0.135142, 0.054175], [0.141967, 0.054175],
  [0.148792, 0.05348], [0.155618, 0.05339], [0.162443, 0.05339], [0.169269, 0.053319],
  [0.176094, 0.052604], [0.182919, 0.052604], [0.189745, 0.051819], [0.19657, 0.051819],
  [0.203395, 0.051667], [0.20749, 0.050346], [0.210221, 0.051032], [0.212951, 0.052098],
  [0.217046, 0.05606], [0.222051, 0.060901], [0.223871, 0.061241], [0.230697, 0.061241],
  [0.237522, 0.061241], [0.244347, 0.061241], [0.251173, 0.061241], [0.257998, 0.061241],
  [0.264823, 0.061241], [0.271649, 0.061241], [0.278474, 0.061241], [0.285299, 0.061241],
  [0.292125, 0.061241], [0.29895, 0.061241], [0.305775, 0.061241], [0.312601, 0.061241],
  [0.319426, 0.061241], [0.326251, 0.061241], [0.333077, 0.061241], [0.339902, 0.061241],
  [0.346727, 0.061241], [0.353553, 0.061241], [0.360378, 0.061241], [0.367203, 0.061241],
  [0.374029, 0.061241], [0.380854, 0.061241], [0.38768, 0.061241], [0.394505, 0.061241],
  [0.40133, 0.061241], [0.408156, 0.061241], [0.414981, 0.061241], [0.421806, 0.061241],
  [0.428632, 0.061241], [0.435457, 0.061241], [0.442282, 0.061241], [0.446833, 0.060655],
  [0.449108, 0.057354], [0.455933, 0.047451], [0.462758, 0.047108], [0.469584, 0.047108],
  [0.476409, 0.047108], [0.483234, 0.047108], [0.49006, 0.046356], [0.496885, 0.046323],
  [0.50371, 0.046323], [0.510536, 0.045538], [0.517361, 0.045538], [0.524186, 0.045538],
  [0.531012, 0.044753], [0.537837, 0.044149], [0.544662, 0.043834], [0.551488, 0.043183],
  [0.558313, 0.042418], [0.565138, 0.042103], [0.571964, 0.041612], [0.578789, 0.040688],
  [0.585614, 0.040042], [0.59244, 0.039272], [0.599265, 0.039257], [0.606091, 0.038642],
  [0.612916, 0.038326], [0.619741, 0.037226], [0.626567, 0.036902], [0.633392, 0.036116],
  [0.640217, 0.035495], [0.647043, 0.03518], [0.653868, 0.034546], [0.660693, 0.033764],
  [0.667519, 0.033449], [0.674344, 0.032976], [0.681169, 0.032034], [0.687995, 0.031406],
  [0.69482, 0.030621], [0.701645, 0.030303], [0.708471, 0.029835], [0.715296, 0.028887],
  [0.722121, 0.028265], [0.728947, 0.02748], [0.735772, 0.027157], [0.742597, 0.026056],
  [0.749423, 0.026078], [0.756248, 0.028146], [0.763073, 0.02905], [0.769899, 0.02905],
  [0.776724, 0.025828], [0.783549, 0.022595], [0.790375, 0.021494], [0.7972, 0.021179],
  [0.804025, 0.020414], [0.810851, 0.020414], [0.817676, 0.018843], [0.824502, 0.018348],
  [0.831327, 0.017273], [0.838152, 0.016932], [0.844978, 0.015832], [0.851803, 0.015517],
  [0.858628, 0.014416], [0.865454, 0.013316], [0.872279, 0.012562], [0.879104, 0.011901],
  [0.88593, 0.010992], [0.892755, 0.009978], [0.89958, 0.009348], [0.906406, 0.007851],
  [0.910046, 0.007544],
];

/**
 * The hull's traced **top line** off `sideTopLine`: the cowl, the hood and the spine to the fin's
 * leading edge. Over the cabin it is the *wing's* upper surface and is not used (`cubHullTopAt`
 * switches to `CUB_CABIN_TOP` there).
 */
export const CUB_SIDE_TOP: readonly HullCurvePoint[] = [
  [0.036972, 0.022894], [0.043574, 0.024336], [0.050176, 0.024346], [0.056778, 0.025811],
  [0.06338, 0.027272], [0.069982, 0.027286], [0.076585, 0.028724], [0.083187, 0.02945],
  [0.089789, 0.030236], [0.096391, 0.030901], [0.102993, 0.031711], [0.109595, 0.033186],
  [0.116197, 0.033186], [0.122799, 0.034661], [0.129401, 0.036005], [0.136004, 0.038206],
  [0.142606, 0.041727], [0.143486, 0.042314], [0.149208, 0.0467], [0.15581, 0.052005],
  [0.162412, 0.056955], [0.169014, 0.062283], [0.169542, 0.062635], [0.175616, 0.068159],
  [0.182218, 0.07256], [0.18882, 0.078437], [0.195423, 0.084066], [0.202025, 0.088715],
  [0.208627, 0.09432], [0.215229, 0.101832], [0.221831, 0.111655], [0.228433, 0.116645],
  [0.235035, 0.119889], [0.241637, 0.12209], [0.248239, 0.123156], [0.254842, 0.124631],
  [0.261444, 0.124631], [0.268046, 0.124631], [0.274648, 0.124631], [0.28125, 0.124631],
  [0.287852, 0.124631], [0.294454, 0.123156], [0.301056, 0.123156], [0.307658, 0.122865],
  [0.314261, 0.121681], [0.320863, 0.120206], [0.327465, 0.120206], [0.334067, 0.118732],
  [0.340669, 0.117761], [0.347271, 0.117035], [0.353873, 0.115782], [0.360475, 0.114307],
  [0.367077, 0.113383], [0.37368, 0.112657], [0.380282, 0.111357], [0.386884, 0.109882],
  [0.393486, 0.109005], [0.400088, 0.108279], [0.40669, 0.106932], [0.413292, 0.105353],
  [0.419894, 0.103152], [0.426496, 0.102426], [0.433099, 0.101032], [0.439701, 0.0995],
  [0.446303, 0.097299], [0.452905, 0.095099], [0.459507, 0.093658], [0.466109, 0.09214],
  [0.472711, 0.088493], [0.479313, 0.090708], [0.485915, 0.086948], [0.492518, 0.083477],
  [0.49912, 0.087758], [0.505722, 0.087758], [0.512324, 0.086283], [0.518926, 0.086283],
  [0.525528, 0.084808], [0.53213, 0.084808], [0.538732, 0.083333], [0.545335, 0.083333],
  [0.551937, 0.081858], [0.558539, 0.081858], [0.565141, 0.080383], [0.571743, 0.080383],
  [0.578345, 0.080383], [0.584947, 0.080383], [0.591549, 0.080383], [0.598151, 0.080383],
  [0.604754, 0.080383], [0.611356, 0.079155], [0.617958, 0.078909], [0.62456, 0.078909],
  [0.631162, 0.078909], [0.637764, 0.078909], [0.644366, 0.078909], [0.650968, 0.078909],
  [0.65757, 0.078909], [0.664173, 0.077773], [0.670775, 0.078523], [0.677377, 0.077434],
  [0.683979, 0.077434], [0.690581, 0.077434], [0.697183, 0.077434], [0.703785, 0.077434],
  [0.710387, 0.077434], [0.716989, 0.077434], [0.723592, 0.077434], [0.730194, 0.077434],
  [0.736796, 0.075959], [0.743398, 0.075959], [0.75, 0.075959], [0.756602, 0.075959],
  [0.763204, 0.075959], [0.769806, 0.075959], [0.776408, 0.075959], [0.783011, 0.075959],
  [0.788732, 0.074601],
];

/** The hull's traced **belly line** off `sideBellyLine`, the whole length. */
export const CUB_SIDE_BELLY: readonly HullCurvePoint[] = [
  [0.056338, -0.066818], [0.06294, -0.062684], [0.069542, -0.062611], [0.076144, -0.061209],
  [0.082746, -0.059785], [0.089349, -0.061985], [0.095951, -0.062711], [0.102553, -0.064912],
  [0.109155, -0.068577], [0.115757, -0.064905], [0.122359, -0.064159], [0.128961, -0.064159],
  [0.135563, -0.065591], [0.142165, -0.067109], [0.148768, -0.068517], [0.15537, -0.070059],
  [0.161972, -0.071444], [0.168574, -0.073009], [0.175176, -0.07437], [0.181778, -0.075959],
  [0.18838, -0.077297], [0.194982, -0.078466], [0.201585, -0.078909], [0.202465, -0.079042],
  [0.208187, -0.080383], [0.214789, -0.080383], [0.221391, -0.084028], [0.227993, -0.085856],
  [0.234595, -0.083333], [0.241197, -0.083333], [0.247799, -0.083333], [0.254401, -0.083333],
  [0.259683, -0.083333], [0.261004, -0.083333], [0.267606, -0.083333], [0.274208, -0.082692],
  [0.28081, -0.081959], [0.287412, -0.081858], [0.294014, -0.081858], [0.300616, -0.079579],
  [0.307218, -0.077434], [0.31382, -0.077244], [0.320423, -0.076144], [0.327025, -0.075044],
  [0.333627, -0.074484], [0.340229, -0.074005], [0.346831, -0.073203], [0.353433, -0.075959],
  [0.360035, -0.074924], [0.366637, -0.074199], [0.373239, -0.073009], [0.379842, -0.072747],
  [0.386444, -0.071534], [0.393046, -0.070059], [0.399648, -0.069095], [0.40625, -0.068584],
  [0.412852, -0.067643], [0.419454, -0.066917], [0.426056, -0.065634], [0.432658, -0.064159],
  [0.439261, -0.064159], [0.445863, -0.062684], [0.452465, -0.061814], [0.459067, -0.061088],
  [0.465669, -0.059735], [0.472271, -0.05826], [0.478873, -0.05826], [0.485475, -0.056785],
  [0.492077, -0.055984], [0.49868, -0.055258], [0.505282, -0.053835], [0.511884, -0.05236],
  [0.518486, -0.05236], [0.525088, -0.050885], [0.53169, -0.050154], [0.538292, -0.04941],
  [0.544894, -0.047935], [0.551496, -0.047935], [0.558099, -0.04646], [0.564701, -0.045051],
  [0.571303, -0.04351], [0.577905, -0.042124], [0.584507, -0.042035], [0.591109, -0.042035],
  [0.597711, -0.04056], [0.604313, -0.039221], [0.610915, -0.038495], [0.617518, -0.037611],
  [0.62412, -0.036136], [0.630722, -0.036136], [0.637324, -0.034661], [0.643926, -0.033391],
  [0.650528, -0.032666], [0.65713, -0.031711], [0.663732, -0.030236], [0.670335, -0.030236],
  [0.676937, -0.028761], [0.683539, -0.027562], [0.690141, -0.026836], [0.696743, -0.025811],
  [0.703345, -0.025384], [0.709947, -0.024336], [0.716549, -0.022861], [0.723151, -0.021732],
  [0.729754, -0.021006], [0.736356, -0.019912], [0.742958, -0.019555], [0.74956, -0.018437],
  [0.756162, -0.016962], [0.762764, -0.015903], [0.769366, -0.015487], [0.775968, -0.014451],
  [0.78257, -0.012537], [0.789173, -0.012537], [0.795775, -0.011062], [0.802377, -0.010073],
  [0.808979, -0.009587], [0.815581, -0.008621], [0.822183, -0.007896], [0.828785, -0.006637],
  [0.835387, -0.005162], [0.841989, -0.004243], [0.848592, -0.003687], [0.855194, -0.002792],
  [0.861796, -0.002066], [0.868398, -0.000737], [0.875, 0.000737], [0.881602, 0.000737],
  [0.888204, 0.002212], [0.894806, 0.003038], [0.901408, -0.000737], [0.908011, 0.000064],
  [0.914613, 0.000711], [0.921215, -0.000389], [0.927817, -0.000361], [0.934419, 0.000189],
  [0.941021, 0.000737], [0.945423, 0.000737],
];

/**
 * The hull's top through the cabin: **the deck, which the side view cannot show.**
 *
 * The wing is drawn across the whole cabin, so the side view's top line there is the wing's upper
 * surface. These are the deck heights `L13` fitted — 0.0712 m at the windshield's base, dipping to
 * 0.0572 m at 0.24 L and rising to 0.0893 m at the cabin's rear — and the greenhouse's base
 * (`cabinDeckAt`) is **this curve itself**, station by station (`cabin.deckFrom: 'skin'`, `F6`): the
 * greenhouse is seated on the crown rather than on a line drawn over it. A declared shape, named as
 * one — the side view cannot show the deck, because the wing is drawn across it.
 */
export const CUB_CABIN_TOP: readonly HullCurvePoint[] = [
  [0.169548, 0.062639], [0.24, 0.05036], [0.28, 0.052969], [0.34, 0.056908],
  [0.4, 0.060843], [0.47, 0.065437], [0.54, 0.070034], [0.625, 0.078909],
];

/** A traced curve's value at a fraction of the length: linear between its own stations, clamped. */
function hullCurveAt(curve: readonly HullCurvePoint[], t: number): number {
  const first = curve[0] as HullCurvePoint;
  const last = curve[curve.length - 1] as HullCurvePoint;
  if (t <= first[0]) {
    return first[1];
  }
  if (t >= last[0]) {
    return last[1];
  }
  for (let index = 0; index < curve.length - 1; index += 1) {
    const a = curve[index] as HullCurvePoint;
    const b = curve[index + 1] as HullCurvePoint;
    if (t <= b[0]) {
      const run = b[0] - a[0];
      return run === 0 ? a[1] : a[1] + ((b[1] - a[1]) * (t - a[0])) / run;
    }
  }
  return last[1];
}

/** The windshield's base: forward of it the traced top line is the hull's own. */
const CUB_DECK_FRONT_T = 0.169542;
/** The cabin's rear ramp, from which the traced top line is the hull's spine again. */
const CUB_DECK_REAR_T = 0.625;
/** Where the traced top line ends and the fin's own outline begins (0.896 m aft of the nose). */
const CUB_SPINE_END_T = 0.788732;
/** The fin outline's aft base, on the skin at the tailpost: 0.078749 m above the thrust line. */
const CUB_TAIL_TOP_T = 0.069322;

/** The hull's measured plan half width at a fraction of the length, over that same length. */
function cubHullHalfWidthAt(t: number): number {
  return hullCurveAt(CUB_PLAN_HALF_WIDTH, t);
}

/** The station where the drawing's belly line first reaches the thrust line: 1.009 m aft of the nose. */
const CUB_BELLY_MEETS_AXIS_T = 0.8882;

/**
 * The hull's measured belly line: the drawing's, never above the thrust line.
 *
 * Aft of the station where the read first reaches the axis the hull's bottom **is** the thrust line —
 * the drawing's line sits on it from there to the tailpost, and its last readings wobble ±0.6 mm
 * around it (one pixel of a 1-3 px line). That is a rule about the hull, not a smoothing of the
 * curve: a fuselage's belly cannot rise above the datum its own side view is drawn on, and the
 * measured bump under the cabin (0.405 m, 1.7 mm) is carried exactly.
 */
function cubHullBottomAt(t: number): number {
  return t >= CUB_BELLY_MEETS_AXIS_T ? 0 : Math.min(0, hullCurveAt(CUB_SIDE_BELLY, t));
}

/**
 * The hull's top line at a fraction of the length: the drawing's where the hull is that view's own
 * top, the fitted deck under the greenhouse, and the fin outline's base line past the trace's end.
 */
function cubHullTopAt(t: number): number {
  if (t > CUB_DECK_FRONT_T && t < CUB_DECK_REAR_T) {
    return hullCurveAt(CUB_CABIN_TOP, t);
  }
  if (t <= CUB_SPINE_END_T) {
    return hullCurveAt(CUB_SIDE_TOP, t);
  }
  // Past the fin's leading edge the side view draws the fin, not the spine: the hull's top is the
  // line the traced fin outline's two base points give (0.0854 m where it springs from the spine,
  // 0.0787 m at the tailpost) — `L14`'s reading, and the same line to within 0.3 mm.
  const end = hullCurveAt(CUB_SIDE_TOP, CUB_SPINE_END_T);
  return end + ((CUB_TAIL_TOP_T - end) * (t - CUB_SPINE_END_T)) / (1 - CUB_SPINE_END_T);
}

/**
 * The aft body: **sampled from the measured curves**, which is geometry rather than smoothing.
 *
 * The owner's second look at the model (`L10`): "es muy cuadrado" — and the reason was a table with
 * five stations between the cabin's rear and the tailpost, so the silhouette from the roof to the fin
 * was four straight panels meeting at four kinks. A Super Cub's rear fuselage is a fabric-covered
 * frame rolled round longerons: its top line drops away from the cabin's roof in one continuous
 * curve and its belly rises to meet it at the tailpost, and its sections get rounder toward the tail
 * as the frame narrows. `L10` wrote that curve as an explicit formula; `L16` replaces the formula
 * with **the drawing's own two curves** — the plan's taper and the side view's belly — sampled at
 * twenty-four stations the loft is drawn through. No subdivision and no second pass over the
 * vertices: the **shape** is sampled, and the only smoothing in this file is the shading normal
 * (`creaseNormals`), which moves no point.
 */
function cubAftStations(): MeasuredFuselageStation[] {
  const from = 0.625;
  const to = 1;
  const samples = 24;
  const stations: MeasuredFuselageStation[] = [];
  for (let index = 1; index <= samples; index += 1) {
    const t = from + ((to - from) * index) / samples;
    const s = (t - from) / (to - from);
    stations.push({
      t,
      // The plan's own taper: 0.0369 of the length at the cabin's rear, 0.0210 at 0.8 L and the
      // 0.0063 the read stops on — there the drawing's hull closes on its own centreline, so the last
      // stations keep the narrowest width the drawing gives instead of inventing a taper.
      halfWidthToLength: cubHullHalfWidthAt(t),
      topToLength: cubHullTopAt(t),
      bottomToLength: cubHullBottomAt(t),
      // Rounder aft, as the frame narrows: the crown and the belly radii in half widths.
      shoulder: 0.34 + 0.56 * s ** 1.1,
      corner: 0.48 + 0.44 * s ** 1.1,
    });
  }
  return stations;
}

/**
 * The Super Cub's station table: **the drawing's box at every station** (`L16`).
 *
 * Three rings are the spinner's and stay the fractional family's; every other row is measured — half
 * width, top line and bottom line in metres on the published 1.136 m — and the two steps the drawing
 * draws are rows of their own, so the cabin's box (0.139 m across) and the cowl's (0.132 m) are steps
 * in the mesh instead of a transition a loft rounds off. The aft body is `cubAftStations`'
 * twenty-four samples of the same curves.
 */
const CUB_FUSELAGE_STATIONS: readonly FuselageStation[] = [
  { t: 0.0, halfWidth: 0.03, top: 0.03, bottom: -0.03, shoulder: 0.35, corner: 0.35 },
  { t: 0.015, halfWidth: 0.22, top: 0.22, bottom: -0.22, shoulder: 0.45, corner: 0.45 },
  // The spinner's base, where the propeller disc stands: the profile's spinner length behind the tip.
  { t: 0.0443, halfWidth: 0.32, top: 0.32, bottom: -0.32, shoulder: 0.6, corner: 0.6 },
  // From the cowl's face aft, the drawing's box. The face is one step out of the spinner's ring and
  // asymmetric about the thrust line exactly as the side view draws it (0.0276 m over the axis,
  // 0.0762 m under it, 0.0660 m a side): a round cowl, so its radii are the whole half width.
  { t: 0.04868, halfWidthToLength: 0.0581, topToLength: 0.024336, bottomToLength: -0.067109, shoulder: 0.98, corner: 0.98 },
  { t: 0.088028, halfWidthToLength: 0.0581, topToLength: 0.030236, bottomToLength: -0.061545, shoulder: 1, corner: 1 },
  { t: 0.132042, halfWidthToLength: 0.05548, topToLength: 0.036885, bottomToLength: -0.064417, shoulder: 1, corner: 1 },
  { t: 0.143486, halfWidthToLength: 0.054175, topToLength: 0.042314, bottomToLength: -0.067109, shoulder: 1, corner: 1 },
  { t: 0.15, halfWidthToLength: 0.05339, topToLength: 0.047493, bottomToLength: -0.068928, shoulder: 1, corner: 1 },
  { t: 0.169542, halfWidthToLength: 0.053275, topToLength: 0.062639, bottomToLength: -0.073009, shoulder: 0.34, corner: 0.46 },
  { t: 0.21294, halfWidthToLength: 0.052088, topToLength: 0.055076, bottomToLength: -0.080383, shoulder: 0.34, corner: 0.46 },
  { t: 0.222007, halfWidthToLength: 0.060858, topToLength: 0.053496, bottomToLength: -0.084849, shoulder: 0.34, corner: 0.46 },
  { t: 0.239965, halfWidthToLength: 0.061241, topToLength: 0.050366, bottomToLength: -0.083333, shoulder: 0.34, corner: 0.46 },
  { t: 0.280018, halfWidthToLength: 0.061241, topToLength: 0.05297, bottomToLength: -0.082047, shoulder: 0.34, corner: 0.46 },
  { t: 0.339965, halfWidthToLength: 0.061241, topToLength: 0.056905, bottomToLength: -0.073741, shoulder: 0.34, corner: 0.46 },
  { t: 0.4, halfWidthToLength: 0.061241, topToLength: 0.060843, bottomToLength: -0.068977, shoulder: 0.34, corner: 0.46 },
  { t: 0.446831, halfWidthToLength: 0.060657, topToLength: 0.063917, bottomToLength: -0.062684, shoulder: 0.34, corner: 0.46 },
  { t: 0.455898, halfWidthToLength: 0.047502, topToLength: 0.064512, bottomToLength: -0.061209, shoulder: 0.34, corner: 0.48 },
  { t: 0.469982, halfWidthToLength: 0.047108, topToLength: 0.065436, bottomToLength: -0.058924, shoulder: 0.34, corner: 0.48 },
  { t: 0.539965, halfWidthToLength: 0.043968, topToLength: 0.070032, bottomToLength: -0.048871, shoulder: 0.34, corner: 0.48 },
  { t: 0.625, halfWidthToLength: 0.036902, topToLength: 0.078909, bottomToLength: -0.036136, shoulder: 0.34, corner: 0.48 },
  ...cubAftStations(),
];








/**
 * One airframe's shapes: everything the data file cannot carry, declared once.
 *
 * This is the seam between the two aircraft. A builder reads a profile and nothing
 * else about *shape*; the data file keeps the dimensions (spans, areas, length, gear
 * stations, propeller) and the profile keeps the proportions, the stations, the nose
 * treatment, the palette and the marking set. Adding an airframe is adding a profile
 * here, which is what keeps `if (aircraft === …)` out of the builders.
 *
 * Every ratio below is a share of a published dimension of the airframe it belongs to,
 * never a typed metre the aircraft's own data could contradict, so moving a published
 * span or length still moves the mesh that is built from it.
 */
export interface ShapeProfile {
  /** The prefix of the data file's own `name` that selects this profile. */
  readonly aircraftNamePrefix: string;
  /** How the HUD names the model whose shapes are drawn. */
  readonly label: string;
  readonly fuselage: {
    /** Fuselage width as a share of the published wingspan. */
    readonly widthToWingspan: number;
    /** Fuselage (cabin) depth as a share of the published wingspan. */
    readonly heightToWingspan: number;
    /**
     * The section family, station by station, in fractions of the visible length.
     *
     * A profile declares one family throughout: this airframe's own width and height with the
     * sections' proportions (`FractionalFuselageStation`), or the box itself where a drawing gives it
     * (`MeasuredFuselageStation`). `airframeDimensions` reads both through one expression, so a
     * profile that mixes them — the Cub's three spinner rings are declared, its hull measured — is
     * a table, not a second code path.
     */
    readonly stations: readonly FuselageStation[];
  };
  readonly wing: {
    /** The visible panel's chord as a share of the published wingspan. */
    readonly chordToSpan: number;
    /**
     * Section thickness over the mean chord: the profile's own number.
     *
     * The Ranger keeps the EPO trainer's 0.1 (`WING_THICKNESS_TO_CHORD`). The Super Cub's root
     * section, measured on the owner's three-view, is about 15 mm of a 0.24 m chord — 6 % — which
     * is why its profile declares a thinner section rather than the trainer's.
     */
    readonly thicknessToChord: number;
    /** Tip chord over root chord. */
    readonly taperRatio: number;
    /** The tip corner's radius over the tip chord. */
    readonly tipCornerToTipChord: number;
    /**
     * How the wing is mounted on the cabin.
     *
     * `flushCrown` — the wing fairings out of the cabin's roof, so the roof and the
     * wing's top surface are one level (the Ranger: the owner's "la altura máxima de la
     * cabina debe de ser la altura máxima del ala también").
     *
     * `onRoof` — the wing stands **on** the roof, its underside level with the crown and
     * its whole section above it (a Super Cub: you sit under the wing, not in it).
     */
    readonly mount: 'flushCrown' | 'onRoof';
  };
  readonly tailplane: {
    /**
     * Tip chord over root chord, for the **nominal** taper the cornered family draws.
     *
     * Declared where the planform is a linear taper (the Ranger) or where the published area was
     * solved on one; absent where a traced `planform` table sets every station's chord, because
     * there a taper ratio would be a number no builder reads.
     */
    readonly taperRatio?: number;
    /**
     * The tailplane's trailing-edge station as a share of the published length, measured aft of the
     * nose. Absent is the tailpost (the panel's trailing edge is the fuselage's end, as the Ranger's
     * is): a drawing whose stabiliser stops short of the rudder's trailing edge declares it.
     */
    readonly trailingEdgeToLength?: number;
    /**
     * The corner radius over the tip chord, for the **cornered** family.
     *
     * Declared only where that family is drawn — the Ranger's squared tail. A profile that draws
     * a traced planform has no corner to round, so it declares no radius rather than a number
     * no builder reads (`S7`: a field nobody reads is deliberate and named, never dead).
     */
    readonly tipCornerToTipChord?: number;
    /**
     * The stabiliser's traced planform, when the drawing gives one — or absent, the cornered
     * taper above.
     *
     * A table of stations, chord and leading-edge shift over the root chord
     * (`PanelPlanformPoint`): the owner's three-view, read row by row. The planform's root chord is
     * solved from the declared area and this table's own mean chord, so the drawn panel and the
     * area the physics flies cannot drift apart.
     */
    readonly planform?: readonly PanelPlanformPoint[];
  };
  readonly fin: {
    /** Fin height as a share of the tailplane's span. */
    readonly heightToTailplaneSpan: number;
    /**
     * Tip chord over root chord, for the **trapezium** family only.
     *
     * Absent where a traced `outline` gives the edges, because there the tip chord is the outline's
     * own top chord and a taper ratio would be a second, contradicting answer.
     */
    readonly taperRatio?: number;
    /**
     * The fin's outline family: absent is the trapezium the Ranger draws on the tail cone — a
     * straight swept leading edge, a vertical trailing edge and a squared top. A profile that
     * declares one draws the traced silhouette instead, standing on the skin
     * (`FinDimensions.outline`).
     */
    readonly outline?: FinOutline;
  };
  readonly elevator: {
    /**
     * Where the elevator's hinge is: a straight line a fixed chord behind the leading
     * edge, or a constant share of each station's own chord (a swept hinge).
     *
     * The Ranger keeps the first, which is the mesh it has always drawn. `chordFraction` is a
     * constant share of each station's own chord, the swept hinge a squared tail can use. `midChord`
     * is for a planform whose chord shrinks **about its mid-chord**: there the one straight hinge
     * that stays behind its own leading edge at every station is that mid-chord line, so the surface
     * covers the aft half of every station's chord (the Cub's stabiliser, whose root chord puts that
     * at 0.0708 m — within a millimetre of the 0.070 m elevator chord the data file carries).
     */
    readonly hinge: 'constantChord' | 'chordFraction' | 'midChord';
    /** The largest share of the local panel chord the elevator may take. 1 is no clamp. */
    readonly chordToLocalChordMax: number;
  };
  readonly cabin: {
    readonly layout: CabinLayoutStations;
    /**
     * Where the greenhouse's base sits: on the fuselage's own top line (`skin`, the Super Cub) or on
     * the one deck height the cabin's middle station gives (`deck`, the Ranger's mesh, unchanged).
     */
    readonly base: 'deck' | 'skin';
    /**
     * What the base line **is**, between the cabin's two ends.
     *
     * `line` interpolates straight from the deck at the cabin's front to the deck at its rear — the
     * Ranger's mesh, unchanged to the last vertex. `skin` makes the floor the hull's own top line at
     * every station (`fuselageTopAt`, sampled at the stations where that line bends), so a hull whose
     * crown dips through the cabin carries the greenhouse down into it instead of leaving a slit of
     * air under the glazing — the Super Cub's `F6`, the owner's "hoyo en medio de la cabina".
     */
    readonly deckFrom: 'line' | 'skin';
    /** The greenhouse's rise above the deck, over the fuselage's depth. */
    readonly riseToFuselageDepth: number;
    /** The cabin's width over the fuselage's width. */
    readonly widthToFuselageWidth: number;
    /**
     * Which hull width the greenhouse is as wide as.
     *
     * `deck` — one width for the whole greenhouse: the hull's at the cabin's **middle** station, which
     * is the Ranger's mesh to the last vertex. `hull` — the hull's own half width at the greenhouse's
     * front and rear stations, interpolated between them (the Super Cub): its hull is 0.0598 m a side
     * where the glazing begins and 0.0696 m at the cabin's rear, and a single width taken at the middle
     * would make the windshield overhang the hull by 9 mm a side (`L16`).
     */
    readonly widthFrom: 'deck' | 'hull';
    /** The greenhouse's corner radius over its half width. */
    readonly cornerToHalfWidth: number;
    /** The glazing's lower edge above the deck, over the greenhouse's height. */
    readonly sillToHeight: number;
    /** How far up the windshield's rise the greenhouse's front ring sits (`CabinDimensions`). */
    readonly frontEdgeShare: number;
  };
  readonly nose: {
    /** How far the spinner's nose reaches ahead of the propeller disc, over its radius. */
    readonly spinnerLengthToPropRadius: number;
    /**
     * The cowling: `blunt` is a tapered nose with the spinner on its face (the Ranger);
     * `round` is a circular cowl with the engine inside it, its mouth behind the spinner
     * (the Super Cub).
     */
    readonly cowling: 'blunt' | 'round';
  };
  readonly livery: LiveryPalette;
  /**
   * The stem of this airframe's generated image assets: `ranger-livery.png` is
   * `src/assets/airframe/${textureStem}-livery.png`.
   *
   * The files are generated by `tools/art/generate.ts`, not authored by hand, so the name is a
   * declaration and not a path: one stem selects the livery scheme, the roughness map and the bump
   * map together, and a third airframe is a third row instead of a search through string literals.
   */
  readonly textureStem: AirframeTextureStem;
  /**
   * The navigation lights' lens radius, over the main wheel's radius.
   *
   * The Ranger's lamps are a share of its 0.028 m wheel. The Cub stands on 0.0794 m balloon
   * tyres, and that same share would give a 19 mm lens whose fairing pushes the assembled
   * model past FMS's published 1.700 m span — so its profile scales the lamp down to a lens
   * of a size the span carries. A declared shape ratio, not a measurement: FMS publishes
   * neither lamp.
   */
  readonly navLightRadiusToWheelRadius: number;
  readonly markings: {
    /** Whether the wings carry the checker block. The Cub is single-colour: it does not. */
    readonly wingTipCheckers: boolean;
  };
}

/**
 * The Ranger's profile: the values this file had before the second aircraft existed.
 *
 * Every field is the module constant it replaces — the same double, not a rounder one —
 * so the Ranger's mesh is the mesh it always was. The differential the task asks for
 * pins that vertex for vertex; the constants stay exported because they are the
 * profile's provenance and the tests that argue with them.
 */
export const RANGER_PROFILE: ShapeProfile = {
  aircraftNamePrefix: 'FMS Ranger V2 1220',
  label: 'Ranger V2 1220',
  fuselage: {
    widthToWingspan: FUSELAGE_WIDTH_TO_WINGSPAN,
    heightToWingspan: FUSELAGE_HEIGHT_TO_WINGSPAN,
    stations: FUSELAGE_STATIONS,
  },
  wing: {
    chordToSpan: WING_CHORD_TO_SPAN,
    thicknessToChord: WING_THICKNESS_TO_CHORD,
    taperRatio: WING_TAPER_RATIO,
    tipCornerToTipChord: TIP_CORNER_TO_TIP_CHORD,
    mount: 'flushCrown',
  },
  tailplane: {
    taperRatio: TAILPLANE_TAPER_RATIO,
    tipCornerToTipChord: TIP_CORNER_TO_TIP_CHORD,
  },
  fin: {
    heightToTailplaneSpan: FIN_HEIGHT_TO_TAILPLANE_SPAN,
    taperRatio: FIN_TAPER_RATIO,
    // No `outline`: the trapezium this airframe has always drawn, its plate starting on the tail
    // cone's bottom with the lower third of it buried inside the hull. Pinned vertex for vertex by
    // the differential.
  },
  elevator: { hinge: 'constantChord', chordToLocalChordMax: 1 },
  cabin: {
    layout: CABIN_LAYOUTS[CABIN_LAYOUT],
    // One deck height for the whole cabin: the Ranger's mesh, unchanged to the last vertex.
    base: 'deck',
    // ...and one line between its two ends, which on this airframe are both that same height.
    deckFrom: 'line',
    riseToFuselageDepth: CABIN_RISE_TO_FUSELAGE_DEPTH,
    widthToFuselageWidth: CABIN_WIDTH_TO_FUSELAGE_WIDTH,
    // One greenhouse width, taken at the cabin's middle: the Ranger's own mesh, unchanged.
    widthFrom: 'deck',
    cornerToHalfWidth: CABIN_CORNER_TO_HALF_WIDTH,
    sillToHeight: CABIN_SILL_TO_HEIGHT,
    // The Ranger's front ring, unchanged: a sixth of the rise above the deck.
    frontEdgeShare: 0.16,
  },
  nose: { spinnerLengthToPropRadius: SPINNER_LENGTH_TO_PROP_RADIUS, cowling: 'blunt' },
  livery: LIVERY,
  textureStem: 'ranger',
  navLightRadiusToWheelRadius: NAV_LIGHT_RADIUS_TO_WHEEL_RADIUS,
  markings: { wingTipCheckers: true },
};

/**
 * The Super Cub's profile: the owner's drawing, carried onto FMS's published figures.
 *
 * The stations in the layout are the DWG's, divided by its 1001.43-unit length:
 * windshield base 169.79 units behind the spinner (0.1926 m), the wing's leading edge on the
 * roof's front corner at 919.73 (232.97 units, 0.2643 m). The greenhouse that spans from the
 * windshield's base to its rear ramp is 455 units — **40.0 % of the length**, 0.4550 m — and
 * its flat crown runs from the roof's front at 0.2699 m to the **wing's trailing edge**
 * (0.5114 m): the roof is the wing's seat, so it ends with the wing, and the DWG's `4DB`
 * roof rear (0.6073 m) was where the refit could not hold both the drawn top line and a flat
 * crown (`L13`).
 *
 * The cabin's rise is the one number the drawing does not dimension (it draws no front
 * view and labels no floor line; the 184-unit depth it does show is only a bound), so the
 * rise ratio is derived rather than read. It is set by the **wing's top line**: `onRoof`
 * stands the section on the crown, so the crown is `2 x the section's half thickness` below
 * the drawing's 0.1416 m peak — 0.1278 m, a 0.0589 m greenhouse over the 0.1717 m hull. The
 * drawn 59.6-unit rise then gives a 36.2° deck-to-crown ramp on the 0.0773 m front run, and a
 * 35.7° drawn ramp because the greenhouse's front edge sits on the hood (`frontEdgeShare` 0.02):
 * the three-view's own silhouette climbs 40.2° from the hood to the wing's top, and the 4.5° it
 * keeps are the ramp the wing's own peak constrains. `L14` moved the hood onto the drawing's line
 * and took the step out of the cowl's top line; the rake followed.
 *
 * The tail is the **three-view's** outlines, not the DWG's and not its detached part `D8E`: `L14`
 * rules that the genuine three-view (`Reference/piper_pa_18_super_cub.jpg`) governs the tail because
 * the DWG carries no dimension at all, so the stabiliser's planform and the fin's silhouette are the
 * traced curves (`CUB_TAILPLANE_PLANFORM`, `CUB_FIN_LEADING_EDGE`, `CUB_FIN_TRAILING_EDGE`) and the
 * areas the data file carries are the areas those outlines enclose.
 *
 * The wing's section is 6 % of the mean chord, measured on the three-view's own root section * (about 15 mm over a 0.24 m chord): a fabric wing, not the EPO trainer's 10 %, and the number
 * that puts its top at the drawing's peak once the crown is at 0.1278 m.
 *
 * The wing is the drawing's rectangle over the published span, at the **published mean
 * chord**: the drawing's 223.96-unit rectangle is 0.2541 m, but its *mean* chord — the
 * rectangle plus the rounded tip, 217.61 units — is 0.2469 m, and FMS's 0.420 m² over the
 * published 1.700 m is 0.2471 m. Those two agree to 0.1 %, which is L7's own cross-check
 * that the drawing is this airframe's except in the span. So the panel is drawn at the
 * published chord and its tip rounded by the drawn 13.2 % of the half span: the wing that
 * flies and the wing that is drawn are one number here (the Ranger's documented 10 %
 * divergence is not repeated), and the planform's own corner is what rounds the tip. The
 * wing's leading edge sits at the drawing's station — 0.2643 m behind the spinner, which is
 * the roof's front corner, and 0.2643 m is 23.26 % of the length.
 */
/**
 * The stabiliser's planform, traced off the owner's three-view.
 *
 * `tools/fit/pa18-reference.json`'s `tailplanePlanform` — the top view's outermost ink per row, its
 * stations over the panel's own semi-span and its chord over the root chord. The inner 0.469 of the
 * semi-span is full chord, so only that one station is listed there; from there the tip closes on an
 * ellipse, and the leading edge moves aft as the chord shrinks (0.600 of the root chord at the tip),
 * which is why both edges of the planform are curves and neither is the straight taper that draws a
 * triangle. Every station is listed at the drawing's own resolution: `L12` extracted them and `L14`
 * carries them here unchanged.
 */
const CUB_TAILPLANE_PLANFORM: readonly PanelPlanformPoint[] = [
  { u: 0.0, chordToRootChord: 1.0, leadingShiftToRootChord: 0.0 },
  // 0.1070 m out: the last station with the full 0.16946 m chord.
  { u: 0.46875, chordToRootChord: 1.0, leadingShiftToRootChord: 0.0 },
  { u: 0.51563, chordToRootChord: 0.97895, leadingShiftToRootChord: 0.01053 },
  { u: 0.5625, chordToRootChord: 0.94737, leadingShiftToRootChord: 0.03158 },
  { u: 0.60938, chordToRootChord: 0.90526, leadingShiftToRootChord: 0.06316 },
  { u: 0.65625, chordToRootChord: 0.86316, leadingShiftToRootChord: 0.09474 },
  { u: 0.70313, chordToRootChord: 0.82105, leadingShiftToRootChord: 0.12632 },
  { u: 0.75, chordToRootChord: 0.75789, leadingShiftToRootChord: 0.16842 },
  { u: 0.79688, chordToRootChord: 0.69474, leadingShiftToRootChord: 0.21053 },
  { u: 0.84375, chordToRootChord: 0.62105, leadingShiftToRootChord: 0.26316 },
  { u: 0.89063, chordToRootChord: 0.52632, leadingShiftToRootChord: 0.32632 },
  { u: 0.9375, chordToRootChord: 0.38947, leadingShiftToRootChord: 0.4 },
  { u: 0.98438, chordToRootChord: 0.18947, leadingShiftToRootChord: 0.50526 },
  // The tip closes on its own leading edge: a chord of 0, 0.6 root chords aft of the root's.
  { u: 1.0, chordToRootChord: 0.0, leadingShiftToRootChord: 0.6 },
];

/**
 * The fin's leading edge, traced off the owner's three-view at seventeen heights.
 *
 * `pa18-reference.json`'s `finTopLine` — the side view's uppermost ink over the fin — read as the
 * height above the fin's own base line, over the fin's height (0.1534 m), and each station as the
 * distance forward of the tailpost over the fin's root chord (0.2367 m). The base line is the one
 * the drawing's own outline gives: the outline begins and ends on the fuselage, at 0.0854 m and
 * 0.0787 m above the thrust line, and `CUB_FUSELAGE_STATIONS` is fitted to that same line (`L14`).
 */
const CUB_FIN_LEADING_EDGE: readonly FinEdgePoint[] = [
  { v: 0, forwardToRootChord: 1.0 },
  { v: 0.02, forwardToRootChord: 0.9507 },
  { v: 0.05, forwardToRootChord: 0.92268 },
  { v: 0.1, forwardToRootChord: 0.88982 },
  { v: 0.15, forwardToRootChord: 0.86597 },
  { v: 0.2, forwardToRootChord: 0.84389 },
  { v: 0.3, forwardToRootChord: 0.79966 },
  { v: 0.4, forwardToRootChord: 0.75891 },
  { v: 0.5, forwardToRootChord: 0.71991 },
  { v: 0.6, forwardToRootChord: 0.67744 },
  { v: 0.7, forwardToRootChord: 0.63562 },
  { v: 0.8, forwardToRootChord: 0.59249 },
  { v: 0.85, forwardToRootChord: 0.56676 },
  { v: 0.9, forwardToRootChord: 0.53519 },
  { v: 0.94, forwardToRootChord: 0.49939 },
  { v: 0.97, forwardToRootChord: 0.46116 },
  { v: 1, forwardToRootChord: 0.3617 },
];

/**
 * The rudder's trailing edge, traced off the same curve from the other side.
 *
 * At 0 it is the tailpost — the aft-most point of the whole airframe, exactly where the published
 * 1.136 m puts it — and it sweeps forward with height to the fin's apex, which is where it meets the
 * leading edge above: the two share their last point, so the traced outline closes on itself and the
 * rudder's top chord is the drawing's own zero.
 */
const CUB_FIN_TRAILING_EDGE: readonly FinEdgePoint[] = [
  { v: 0, forwardToRootChord: 0.0 },
  { v: 0.02, forwardToRootChord: 0.00186 },
  { v: 0.05, forwardToRootChord: 0.00466 },
  { v: 0.1, forwardToRootChord: 0.00931 },
  { v: 0.15, forwardToRootChord: 0.01397 },
  { v: 0.2, forwardToRootChord: 0.01863 },
  { v: 0.3, forwardToRootChord: 0.03297 },
  { v: 0.4, forwardToRootChord: 0.05069 },
  { v: 0.5, forwardToRootChord: 0.07198 },
  { v: 0.6, forwardToRootChord: 0.09825 },
  { v: 0.7, forwardToRootChord: 0.13458 },
  { v: 0.8, forwardToRootChord: 0.17523 },
  { v: 0.85, forwardToRootChord: 0.20307 },
  { v: 0.9, forwardToRootChord: 0.23648 },
  { v: 0.94, forwardToRootChord: 0.26733 },
  { v: 0.97, forwardToRootChord: 0.29785 },
  { v: 1, forwardToRootChord: 0.3617 },
];

export const CUB_PROFILE: ShapeProfile = {
  aircraftNamePrefix: 'FMS PA-18 Super Cub 1700',
  label: 'PA-18 Super Cub 1700',
  fuselage: {
    // 118 units of plan-view width at the drawing's own scale: 0.1339 m, 7.87 % of the span.
    widthToWingspan: 0.07874,
    // NOT DRAWN: the existing estimate (a tenth of the span), and the drawing's 184-unit
    // cabin depth (0.209 m) is the bound it respects. Settled by the FMS three-view.
    heightToWingspan: 0.101,
    stations: CUB_FUSELAGE_STATIONS,
  },
  wing: {
    // The published mean chord over the published span, which the drawing's own mean agrees
    // with to 0.1 %: 0.420 / 1.700. The drawn rectangle is 2.8 % wider than this.
    chordToSpan: 0.1453287197231834,
    // The drawing's root section is about 15 mm over a 0.24 m chord — 6 %, a fabric wing, not the
    // EPO trainer's 10 %. It is also what puts the wing's top at the drawing's own peak: `onRoof`
    // stands the section on the crown, so the crown is `2 x the half thickness` below the top line.
    thicknessToChord: 0.06,
    taperRatio: 1,
    // The drawn tip cap is 121.58 units spanwise (13.2 % of the half span), which is a
    // corner of 0.442 of the tip chord at the spanwise factor.
    tipCornerToTipChord: 0.4423,
    // A Super Cub's wing stands on the cabin's roof: its underside is the ceiling.
    mount: 'onRoof',
  },
  tailplane: {
    // The published 0.0402 m2 over the drawn 0.1420 m root chord: tip/root 0.3105. This stays the
    // The stabiliser ends **short of the rudder's trailing edge**, as the three-view draws it:
    // 0.9757 L is 1.1084 m aft of the nose, the drawing's 1.0721 m station carried onto the
    // published length (its top view is drawn 1.0988 m long against the published 1.136, so a
    // longitudinal station taken from it carries that 3.3 %).
    trailingEdgeToLength: 0.9757,
    // The stabiliser's planform is the three-view's own outline, row by row: full chord across the
    // inner 0.469 of the semi-span, then an elliptical tip that closes on the centreline point
    // 0.109 m ahead of the root trailing edge. These stations are `pa18-reference.json`'s
    // `tailplanePlanform` divided by its own root chord and semi-span, so the leading and trailing
    // edges are where the drawing puts them (`L14`) — not a linear taper, which draws a triangle.
    // No `taperRatio` and no `tipCornerToTipChord`: a traced planform sets every chord itself.
    planform: CUB_TAILPLANE_PLANFORM,
  },
  fin: {
    // The traced fin stands 0.1534 m above its own skin over the 0.4567 m tailplane span: 0.3359.
    // The drawing's fin is a **shallow, wide** surface — its height is 0.65 of its root chord — and
    // the 0.2212 m the DWG's 0.031 m2 needed was 44 % taller than the one the owner is looking at
    // (`L13` reported that; `L14` draws his three-view instead of the DWG's area-derived height).
    heightToTailplaneSpan: 0.33592,
    // The fin's silhouette, sampled at seventeen heights: the leading edge springs off the skin
    // 0.2367 m ahead of the tailpost and arcs up, the top is one rounded apex, and the rudder's
    // trailing edge starts **at** the tailpost — the published 1.136 m — and sweeps forward with
    // height. Both edges are `pa18-reference.json`'s `finTopLine` over its own root chord, so the
    // outline drawn is the one measured; the area it encloses is `geometry.verticalTailArea`.
    // No `taperRatio`: the outline's own top chord is the tip chord.
    outline: {
      leadingEdge: CUB_FIN_LEADING_EDGE,
      trailingEdge: CUB_FIN_TRAILING_EDGE,
    },
  },
  elevator: {
    // A constant share of each station's own chord: 0.070 m of the traced 0.1754 m root chord is
    // 0.399, and the planform's chord shrinks about its mid-chord, so that share traces a hinge
    // line that is straight to within a few millimetres (`tracedElevatorHingeX`).
    hinge: 'chordFraction',
    chordToLocalChordMax: 0.5,
  },
  cabin: {
    layout: {
      frontRamp: 0.169548,
      roofFront: 0.23755,
      // The flat crown is the wing's seat, so it ends with the wing it carries: 0.5114 m, the drawn
      // leading edge (0.232637 L) plus the visible chord (0.2471 m). `roofRear` is not declared —
      // a number no builder would read is not left in the file (`S7`).
      roofRearIsWingTrailingEdge: true,
      // The Ranger's rear-window run (0.09 L) below the roof's rear.
      rearRamp: 0.624526,
      wingLeadingEdge: 0.232637,
      roofIsChord: false,
    },
    // The greenhouse's base is the hull's own top line, which rises and dips through the cabin —
    // 0.0712 m at the windshield's base, down to 0.0572 m at 0.24 L and up to 0.0896 m at the rear —
    // so the windshield's base stays on the hood and the glazing's sill follows the deck under it.
    base: 'skin',
    // ...and it **is** that line, not a straight chord across it: `L16` measured the chord standing
    // 16.79 mm over the crown at 0.2727 m aft of the nose, a slit the owner read as a hole in the
    // cabin's middle. `F6` seats the floor on the skin station by station.
    deckFrom: 'skin',
    // 0.0589 m of greenhouse over the 0.1717 m hull: the roof's crown is 0.1278 m above the thrust
    // line, which with the 6 % section on it puts the wing's top at the drawing's own 0.1416 m.
    riseToFuselageDepth: 0.343,
    widthToFuselageWidth: 0.98,
    // The greenhouse follows the hull's own measured width, station by station: 0.117 m across where
    // the glazing begins, 0.136 m at the cabin's rear, so the windshield cannot overhang the hull.
    widthFrom: 'hull',
    // A rounded greenhouse: the owner's photograph shows a deep cabin whose glazing wraps a
    // crown that turns into the sides, not the box with 0.12 corners the first Cub was drawn as.
    // Half the half width is a radius the roof flat still lives inside (a 33 mm flat roof on a
    // 131 mm cabin) and the belly turns on the same radius into the deck.
    cornerToHalfWidth: 0.5,
    sillToHeight: 0.06,
    // The greenhouse's front edge sits on the hood (a fiftieth of the rise, so the ring is not
    // degenerate): the hierarchy the drawing draws, and no step between the cowl and the glazing.
    frontEdgeShare: 0.02,
  },
  // The drawing draws a shorter spinner than the trainer's half a prop radius: 50 mm of cone, which
  // is where its cowl's full-depth face begins 64 mm behind the tip. A declared shape, not a
  // measurement of a dimension the file could carry.
  nose: { spinnerLengthToPropRadius: 0.33, cowling: 'round' },
  livery: CUB_LIVERY,
  // A 4 mm lens on the 0.0794 m balloon tyre: the Ranger's 0.12 would give 9.5 mm and a
  // fairing 4 mm wider than the published span.
  navLightRadiusToWheelRadius: 0.0504,
  textureStem: 'cub',
  markings: { wingTipCheckers: false },
};

/** Every airframe whose shapes this file can draw. A third aircraft is a third row. */
export const SHAPE_PROFILES: readonly ShapeProfile[] = [RANGER_PROFILE, CUB_PROFILE];

/**
 * The shape profile of an aircraft, by the `name` its data file carries.
 *
 * Loud on purpose: the schema has no field for shapes, so the name is the only
 * declaration an airframe makes, and one that names no profile would otherwise be drawn
 * as whichever profile a fallback happened to be — a Cub-proportioned Ranger, which is
 * the lie this seam exists to remove. The error names the aircraft and every prefix the
 * file does know.
 */
export function shapeProfileFor(aircraft: Aircraft): ShapeProfile {
  const profile = SHAPE_PROFILES.find((candidate) =>
    aircraft.name.startsWith(candidate.aircraftNamePrefix),
  );
  if (profile === undefined) {
    const known = SHAPE_PROFILES.map((candidate) => `"${candidate.aircraftNamePrefix}"`).join(
      ', ',
    );
    throw new Error(
      `airframeDimensions: no shape profile for aircraft "${aircraft.name}"; ` +
        `the profiles this file can draw are ${known}`,
    );
  }
  return profile;
}

/** A fuselage section in metres: the plan's rounded-top family at one station. */
export interface FuselageSection {
  readonly halfWidth: number;
  readonly top: number;
  readonly bottom: number;
  /** The crown's radius: the shoulder that rolls the top over into the slab side. */
  readonly shoulder: number;
  /** The belly's radius: the turn under, wider than a clipped corner. */
  readonly corner: number;
}

/**
 * The section's two corner radii in metres, clamped so it cannot self-intersect.
 *
 * The ring, the clearance function and the tests all read the radii through here, so
 * the shape a part is seated on and the shape the ring is drawn with are the same
 * shape — a shoulder or belly larger than the half width or than the depth's share
 * would fold the outline back on itself, and the clamp is where that is prevented
 * rather than where two builders could disagree.
 */
export function fuselageSectionRadii(section: FuselageSection): {
  readonly shoulder: number;
  readonly belly: number;
} {
  const depth = section.top - section.bottom;
  let shoulder = Math.min(Math.max(section.shoulder, 0), section.halfWidth * 0.98, depth * 0.9);
  let belly = Math.min(Math.max(section.corner, 0), section.halfWidth * 0.98, depth * 0.9);
  // A flat side is part of the family: keep at least a fiftieth of the depth between the
  // two arcs, shrinking both radii in proportion when the station is too short for them.
  const keepFlat = depth * 0.02;
  if (shoulder + belly > depth - keepFlat) {
    const scale = Math.max(0, depth - keepFlat) / (shoulder + belly);
    shoulder *= scale;
    belly *= scale;
  }
  return { shoulder, belly };
}

/**
 * One station as the builder reads it: the box in metres, the two radii still as shares of the
 * section's own half width.
 *
 * The intermediate `fuselageShapeAt` multiplies — nothing else reads it, and it exists so the two
 * declared families (a ratio of one scalar, or a measured box) come out of one expression.
 */
interface InterpolatedStation {
  readonly t: number;
  readonly halfWidth: number;
  readonly top: number;
  readonly bottom: number;
  readonly shoulder: number;
  readonly corner: number;
}

/** Whether a station carries its own measured box. */
function isMeasuredStation(
  station: FuselageStation,
): station is MeasuredFuselageStation {
  return 'halfWidthToLength' in station;
}

/** One declared station's box in metres, with its radii as shares. */
function declaredStationBox(
  station: FuselageStation,
  frame: FuselageFrame,
): InterpolatedStation {
  if (isMeasuredStation(station)) {
    return {
      t: station.t,
      halfWidth: station.halfWidthToLength * frame.length,
      top: station.topToLength * frame.length,
      bottom: station.bottomToLength * frame.length,
      shoulder: station.shoulder,
      corner: station.corner,
    };
  }
  return {
    t: station.t,
    halfWidth: (frame.fuselageWidth / 2) * station.halfWidth,
    top: (frame.fuselageHeight / 2) * station.top,
    bottom: (frame.fuselageHeight / 2) * station.bottom,
    shoulder: station.shoulder,
    corner: station.corner,
  };
}

/**
 * The station table's entry at a fraction of the length, interpolated.
 *
 * The two families interpolate in their own units, and that is not a detail: a fractional table is
 * interpolated **as ratios** and multiplied by the airframe's width and height afterwards, which is
 * the arithmetic this file has always run, so the Ranger's hull is bit-identical to the mesh it had
 * before a measured family existed. A segment with a measured end is interpolated in metres, which
 * is what a box measured off a drawing means.
 */
function stationAt(
  stations: readonly FuselageStation[],
  t: number,
  frame: FuselageFrame,
): InterpolatedStation {
  const clamped = Math.min(Math.max(t, 0), 1);
  for (let index = 0; index < stations.length - 1; index += 1) {
    const current = stations[index] as FuselageStation;
    const next = stations[index + 1] as FuselageStation;
    if (clamped <= next.t) {
      const span = next.t - current.t;
      const blend = span > 0 ? (clamped - current.t) / span : 0;
      const radius = (from: number, to: number): number => from + (to - from) * blend;
      if (isMeasuredStation(current) || isMeasuredStation(next)) {
        const a = declaredStationBox(current, frame);
        const b = declaredStationBox(next, frame);
        return {
          t: clamped,
          halfWidth: radius(a.halfWidth, b.halfWidth),
          top: radius(a.top, b.top),
          bottom: radius(a.bottom, b.bottom),
          shoulder: radius(current.shoulder, next.shoulder),
          corner: radius(current.corner, next.corner),
        };
      }
      return {
        t: clamped,
        halfWidth: (frame.fuselageWidth / 2) * radius(current.halfWidth, next.halfWidth),
        top: (frame.fuselageHeight / 2) * radius(current.top, next.top),
        bottom: (frame.fuselageHeight / 2) * radius(current.bottom, next.bottom),
        shoulder: radius(current.shoulder, next.shoulder),
        corner: radius(current.corner, next.corner),
      };
    }
  }
  const last = declaredStationBox(stations[stations.length - 1] as FuselageStation, frame);
  return { ...last, t: 1 };
}

/**
 * What the section family needs from the airframe.
 *
 * A published width and height, the spinner's station, the length and the **station
 * table** of the airframe the section belongs to: the rest of `AirframeDimensions` is
 * assignable to this, so every builder can hand the whole object in, and a test can hand
 * in a moved dimension without building a whole airframe. The table is what makes the
 * family the airframe's own — a Cub's round cowling and rounded cabin are the Cub's stations,
 * not a second fuselage builder.
 */
export interface FuselageFrame {
  readonly fuselageWidth: number;
  readonly fuselageHeight: number;
  readonly noseX: number;
  readonly length: number;
  readonly stations: readonly FuselageStation[];
}

/** The fuselage's section at a fraction of the length from the spinner. */
export function fuselageShapeAt(frame: FuselageFrame, t: number): FuselageSection {
  const station = stationAt(frame.stations, t, frame);
  // The plan measures every corner *against the section's own half width*, so the two radii
  // are that share of the local width: a section that narrows toward the tail keeps the same
  // family shape instead of growing a radius wider than itself.
  const halfWidth = station.halfWidth;
  return {
    halfWidth,
    top: station.top,
    bottom: station.bottom,
    shoulder: halfWidth * station.shoulder,
    corner: halfWidth * station.corner,
  };
}

/**
 * A section's ring: a **rounded crown over slab sides over a wide belly**.
 *
 * Twenty-three points, built as **half the outline and its mirror image**, so the ring
 * is symmetric in z to the last bit: the right half is emitted from the crown's apex
 * round to the belly's keel, and the left half is that half mirrored and reversed.
 * The order is fixed, and every band in this file addresses the ring through it:
 *
 * - 0 the crown's apex, 1-2 the crown's flat run to its right end,
 * - 3-4 the top-right shoulder (the big radius), 5-6-7 the right slab (top, middle, bottom),
 * - 8-9 the bottom-right belly arc, 10 the belly's right end, 11 the belly's keel,
 * - 12 the belly's left end, 13-14 the bottom-left belly arc, 15-16-17 the left slab,
 * - 18-19 the top-left shoulder, 20-21 the crown's left run.
 *
 * Three samples on each flat run and two on each arc: a slab side is a straight
 * vertical run, and no amount of sampling can round it off. The crown's flat run is
 * `halfWidth - shoulder` and the belly's is `halfWidth - belly`, which is what makes
 * the family the plan's: a short flat at the top, a big radius over the shoulder, a
 * near-vertical side, a short flat under the belly and a wide turn under it.
 */
export function fuselageRingPoints(section: FuselageSection): { y: number; z: number }[] {
  const { top, bottom } = section;
  const halfWidth = section.halfWidth;
  const { shoulder, belly } = fuselageSectionRadii(section);
  const slabTop = top - shoulder;
  const slabBottom = bottom + belly;
  const roofFlat = halfWidth - shoulder;
  const bellyFlat = halfWidth - belly;

  const right: { y: number; z: number }[] = [];
  const push = (y: number, z: number): void => {
    right.push({ y, z });
  };
  // 0-2: the crown, from its apex out to its right-hand end.
  push(top, 0);
  push(top, roofFlat / 2);
  push(top, roofFlat);
  // 3-4: the top-right shoulder, 60 and 30 degrees.
  for (const degrees of [60, 30]) {
    const angle = (degrees * Math.PI) / 180;
    push(slabTop + shoulder * Math.sin(angle), halfWidth - shoulder + shoulder * Math.cos(angle));
  }
  // 5-7: the right slab, top to bottom.
  push(slabTop, halfWidth);
  push((slabTop + slabBottom) / 2, halfWidth);
  push(slabBottom, halfWidth);
  // 8-9: the bottom-right belly arc, -30 and -60 degrees.
  for (const degrees of [-30, -60]) {
    const angle = (degrees * Math.PI) / 180;
    push(slabBottom + belly * Math.sin(angle), halfWidth - belly + belly * Math.cos(angle));
  }
  // 10-11: the belly, its right-hand end and its centre.
  push(bottom, bellyFlat);
  push(bottom, 0);

  // The left half: the right half mirrored and reversed, without the two axis points.
  const left = right
    .slice(1)
    .reverse()
    .map((point) => ({ y: point.y, z: -point.z }));
  return [...right, ...left];
}

/** The top of the fuselage at a local x: where the fin's root and the fillet sit. */
export function fuselageTopAt(frame: FuselageFrame, x: number): number {
  return fuselageShapeAt(frame, (frame.noseX - x) / frame.length).top;
}

/** The bottom of the fuselage at a local x: the belly line that sweeps up aft. */
export function fuselageBottomAt(frame: FuselageFrame, x: number): number {
  return fuselageShapeAt(frame, (frame.noseX - x) / frame.length).bottom;
}

/**
 * How far a point is from the fuselage's skin at its own station, in metres:
 * negative inside, positive outside, zero on the surface.
 *
 * The exact distance to a rounded rectangle, so "every part that hangs off the
 * fuselage is on its skin" is a number a test can compare with a tolerance instead
 * of an adjective.
 */
export function fuselageClearance(
  frame: FuselageFrame,
  point: { x: number; y: number; z: number },
): number {
  const section = fuselageShapeAt(frame, (frame.noseX - point.x) / frame.length);
  const { shoulder, belly } = fuselageSectionRadii(section);
  const slabTop = section.top - shoulder;
  const slabBottom = section.bottom + belly;
  const slab = Math.abs(point.z) - section.halfWidth;
  if (point.y > slabTop) {
    // The crown's shoulder: the arc's centre sits a shoulder radius below the top and a
    // shoulder radius inboard of the flat side.
    const dy = point.y - slabTop;
    const dz = Math.abs(point.z) - (section.halfWidth - shoulder);
    return Math.hypot(Math.max(dy, 0), Math.max(dz, 0)) + Math.min(Math.max(dy, dz), 0) - shoulder;
  }
  if (point.y < slabBottom) {
    const dy = slabBottom - point.y;
    const dz = Math.abs(point.z) - (section.halfWidth - belly);
    return Math.hypot(Math.max(dy, 0), Math.max(dz, 0)) + Math.min(Math.max(dy, dz), 0) - belly;
  }
  return slab;
}

/** A section's ring point, pushed out or pulled in from the section's centre. */
function scaledPoint(
  section: FuselageSection,
  point: { y: number; z: number },
  scale: number,
): { y: number; z: number } {
  const centreY = (section.top + section.bottom) / 2;
  return { y: centreY + (point.y - centreY) * scale, z: point.z * scale };
}

/** One station of a panel's planform: where its leading edge is, and its chord. */
export interface PanelPlanform {
  readonly leadingX: number;
  readonly chord: number;
}

/**
 * A tapered panel's planform at an absolute spanwise station.
 *
 * Two families, and which one a panel belongs to is its own declaration:
 *
 * - **the cornered tip** (no `planform`: the Ranger's wing and tailplane, unchanged) —
 *   the taper is linear to `panelRoundStart`, where the chord is the published tip chord, and the
 *   last stretch is the **corner**: the leading edge moves aft and the trailing edge forward along
 *   a circular arc, so the tip is squared with softly rounded corners rather than elliptical. That
 *   is what the owner's photographs show (`Reference/Tres cuartos - superior.jpg`), and a corner
 *   radius of `TIP_CORNER_TO_TIP_CHORD` of the tip chord is small enough to read as a radius and
 *   large enough to have vertices.
 * - **the sampled planform** (`planform` declared: the Cub's stabiliser) —
 *   the chord **and** the station of the leading edge are read off the profile's table at every
 *   station, so the outline the loft draws is the outline that was measured: a Super Cub's
 *   stabiliser is full-chord inboard and closes on an elliptical tip, with both of its edges
 *   curving, and no taper ratio plus corner radius can express that (`L14`).
 */
export function panelPlanformAt(panel: PanelDimensions, absZ: number): PanelPlanform {
  if (panel.planform !== undefined) {
    const semi = panel.span / 2;
    const u = Math.min(Math.max(absZ / semi, 0), 1);
    const point = planformPointAt(panel.planform, u);
    return {
      leadingX: panel.leadingEdgeX - point.leadingShiftToRootChord * panel.rootChord,
      chord: point.chordToRootChord * panel.rootChord,
    };
  }
  const cornerStart = panelRoundStart(panel);
  const corner = panel.span / 2 - cornerStart;
  if (absZ <= cornerStart) {
    return {
      leadingX: panel.leadingEdgeX,
      chord: panel.rootChord + (panel.tipChord - panel.rootChord) * (absZ / cornerStart),
    };
  }
  const u = Math.min(1, (absZ - cornerStart) / corner);
  const inset = corner * (1 - Math.sqrt(Math.max(0, 1 - u * u)));
  return { leadingX: panel.leadingEdgeX - inset, chord: panel.tipChord - 2 * inset };
}

/**
 * A sampled planform's station at a spanwise fraction, linearly between the table's own points.
 *
 * The table's points are the drawing's rows, and the loft is given exactly those stations
 * (`tailplaneGeometry`), so the outline the silhouette measures is the drawing's own and not a
 * coarser resampling of it.
 */
export function planformPointAt(
  planform: readonly PanelPlanformPoint[],
  u: number,
): PanelPlanformPoint {
  const first = planform[0];
  const last = planform[planform.length - 1];
  if (first === undefined || last === undefined) {
    throw new Error('planformPointAt: a sampled planform declares no stations');
  }
  if (u <= first.u) {
    return first;
  }
  for (let index = 0; index < planform.length - 1; index += 1) {
    const point = planform[index] as PanelPlanformPoint;
    const next = planform[index + 1] as PanelPlanformPoint;
    if (u <= next.u) {
      const t = next.u === point.u ? 0 : (u - point.u) / (next.u - point.u);
      return {
        u,
        chordToRootChord:
          point.chordToRootChord + (next.chordToRootChord - point.chordToRootChord) * t,
        leadingShiftToRootChord:
          point.leadingShiftToRootChord +
          (next.leadingShiftToRootChord - point.leadingShiftToRootChord) * t,
      };
    }
  }
  return last;
}

/**
 * The mean chord of a sampled planform, over its root chord: `span * meanChord * rootChord` is the
 * area the drawn outline encloses, so the root chord a data file's area implies is
 * `area / span / this` (`L14`).
 *
 * Trapezoidal over the table's stations, which is exactly what the loft's piecewise-linear outline
 * encloses — the same integral the geometry test measures the drawn panel with.
 */
export function planformMeanChordRatio(planform: readonly PanelPlanformPoint[]): number {
  let integral = 0;
  for (let index = 0; index < planform.length - 1; index += 1) {
    const point = planform[index] as PanelPlanformPoint;
    const next = planform[index + 1] as PanelPlanformPoint;
    integral += ((point.chordToRootChord + next.chordToRootChord) / 2) * (next.u - point.u);
  }
  return integral;
}

/** The chord of a tapered panel at an absolute spanwise station, tip corner included. */
export function panelChordAt(panel: PanelDimensions, absZ: number): number {
  return panelPlanformAt(panel, absZ).chord;
}

/** The section thickness of a tapered panel at an absolute spanwise station. */
function panelThicknessAt(panel: PanelDimensions, absZ: number): number {
  const meanPanelChord =
    panel.planform === undefined
      ? (panel.rootChord + panel.tipChord) / 2
      : panel.area / panel.span;
  return panel.thickness * (panelChordAt(panel, absZ) / meanPanelChord);
}

/** Where a panel's tip corner begins, in metres from the centreline. */
function panelRoundStart(panel: PanelDimensions): number {
  // A sampled planform has no corner to start: its curve runs from the root to the tip, and the
  // "round start" the aileron and the elevator bay asked for is the tip itself.
  return panel.planform === undefined ? panel.span / 2 - panel.tipChord * panel.cornerToTipChord : panel.span / 2;
}

/** Every gear number that is a placeable length or radius: the station id is a name, not one. */
type PlaceableGearDimension = Exclude<keyof GearDimensions, 'thirdStationId'>;

/** The fields the builder checks, in the order a broken station is reported. */
const PLACEABLE_GEAR_DIMENSIONS: readonly PlaceableGearDimension[] = [
  'mainStationX',
  'thirdStationX',
  'halfTrack',
  'track',
  'axleY',
  'thirdAxleY',
  'wheelRadius',
  'wheelWidth',
  'thirdWheelRadius',
  'thirdWheelWidth',
];

/**
 * One gear dimension, or a build failure naming the field and the aircraft.
 *
 * The old dimensions read `mainWheelArmBehindCg` and `noseWheelArmAheadOfCg` directly, and those are
 * `NaN` on a taildragger by design, so the PA-18 was built with `NaN` stations: three geometries
 * with a non-finite bounding box and a model drawn without legs or wheels. A silent mesh is the
 * failure mode this guard removes — it is at the boundary where the gear dimensions are built, so
 * no future airframe can reintroduce it by handing the builders a station that is not there.
 */
function requireFiniteGearDimension(
  aircraft: Aircraft,
  field: PlaceableGearDimension,
  value: number,
): void {
  if (!Number.isFinite(value)) {
    throw new Error(
      `airframeDimensions: gear.${field} is not finite for aircraft "${aircraft.name}"; ` +
        'a gear station that cannot be placed is a build failure, never a mesh with NaN vertices',
    );
  }
}

/**
 * The gear dimensions, placed from the layout's own signed stations.
 *
 * `gearStations` is the single place the data file's positive, name-directed arms become signed
 * body-axis offsets, so both layouts are read the same way here: a taildragger's mains come out
 * ahead of the CG and its tail wheel behind, a tricycle's mains behind and its nose wheel ahead,
 * with no sign written down twice. The third station keeps its own wheel radius and axle drop, so
 * the tail wheel is the size its data declares instead of borrowing the mains' balloon tyre.
 */
function gearDimensions(aircraft: Aircraft): GearDimensions {
  const [main, , third] = gearStations(aircraft);
  const wheelRadius = main.tyreRadius;
  const thirdWheelRadius = third.tyreRadius;
  const halfTrack = Math.abs(main.armY);
  const dimensions: GearDimensions = {
    mainStationX: main.armX,
    thirdStationX: third.armX,
    thirdStationId: third.id === 'tail' ? 'tail' : 'nose',
    halfTrack,
    track: 2 * halfTrack,
    wheelRadius,
    wheelWidth: wheelRadius * WHEEL_WIDTH_TO_RADIUS,
    thirdWheelRadius,
    thirdWheelWidth: thirdWheelRadius * WHEEL_WIDTH_TO_RADIUS,
    axleY: -main.axleDrop,
    thirdAxleY: -third.axleDrop,
  };
  for (const field of PLACEABLE_GEAR_DIMENSIONS) {
    requireFiniteGearDimension(aircraft, field, dimensions[field]);
  }
  return dimensions;
}

/**
 * The flap's chord, hinge and span, from the group the airframe declares — or `undefined`.
 *
 * **Both numbers are the data file's, and each one is there for a different reason.** The chord
 * `controlSurfaceChordM` is the number `flapDeflectionRad` in `src/core/aircraft.ts` divides the
 * declared throw by, so the surface drawn here is the surface the physics flies: the owner's
 * drawing cuts flap and aileron at 23.5 % of its chord (0.0597 m, `L7`), but a 40 mm throw over
 * *that* chord is 42°, and a model showing 42° while the core integrates 34.8° would be lying
 * about the deflection the HUD prints beside it. The span `spanwiseFraction` is the inboard share
 * of each semi-span, measured from the centreline; **the drawing labels no split between flap and
 * aileron at all** (`L7`), so that number is the file's estimate and not a measurement — the
 * aileron's `aileronSpanFraction` is the same split seen from the outside.
 *
 * The chord is checked against the chord this file actually draws, not against the mean chord the
 * loader compares it with: on a profile that narrows the visible wing the two differ (the Ranger's
 * panel is 0.1867 m against its 0.2082 m mean), and a flap longer than the panel it is cut from
 * would give the builder a negative fixed chord and a hinge ahead of the trailing edge.
 */
function flapDimensions(
  aircraft: Aircraft,
  wing: PanelDimensions,
): FlapDimensions | undefined {
  const group = aircraft.control.flaps;
  if (group === undefined) {
    return undefined;
  }
  const innerZ = 0;
  const outerZ = (wing.span / 2) * group.spanwiseFraction;
  const localChord = Math.min(panelChordAt(wing, innerZ), panelChordAt(wing, outerZ));
  const chord = group.controlSurfaceChordM;
  if (!(chord > 0) || chord >= localChord) {
    throw new Error(
      `airframeDimensions: control.flaps.controlSurfaceChordM is ${chord} m on aircraft ` +
        `"${aircraft.name}", whose wing is ${localChord} m at the flap's innermost station; ` +
        'a flap must be shorter than the panel it is cut from, and one that is not is a build ' +
        'failure rather than a hinge ahead of the trailing edge',
    );
  }
  return {
    chord,
    hingeX: wing.leadingEdgeX - (localChord - chord),
    fixedChord: localChord - chord,
    chordFraction: chord / localChord,
    innerZ,
    outerZ,
    spanwiseFraction: group.spanwiseFraction,
  };
}

/**
 * The airframe's dimensions, every one of them from `aircraft`.
 *
 * Read the block above about the longitudinal layout before changing anything
 * here: the published length wins over the estimated tail arm.
 */
export function airframeDimensions(aircraft: Aircraft): AirframeDimensions {
  const { geometry, prop, mass, control, derivatives } = aircraft;
  // The airframe's own shapes: the station table, the cabin's layout, the planform's tip
  // rounding, the wing's mount, the nose treatment, the palette and the markings. An
  // airframe with no profile throws here instead of being drawn as another aircraft.
  const profile = shapeProfileFor(aircraft);
  const stations = profile.fuselage.stations;
  // The published mean chord — `area / span` — is what the section's **thickness** still reads (see
  // `WING_THICKNESS_TO_CHORD`). It is no longer the chord the panel is drawn with.
  const chord = meanChord(aircraft);

  // The three proportions the owner ruled on for his Ranger, each a share of the **published
  // wingspan** so a span moved in the data file still moves the hull and the wing with it: the
  // profile's width, depth and chord shares — 0.111, 0.101 and 0.153 on the Ranger, and the Cub's
  // own on the Cub (7.9 % of the span for the drawn hull, and the drawing's 0.2541 m chord).
  const fuselageWidth = geometry.wingspan * profile.fuselage.widthToWingspan;
  const fuselageHeight = geometry.wingspan * profile.fuselage.heightToWingspan;

  // ⚠ The visible panel takes the plan's chord (`WING_CHORD_TO_SPAN`), so `wing.area` below is the
  // area the mesh draws — 0.228 m² — and **not** the published `wingArea` (0.254 m²) the lift model
  // reads. That 10.3 % divergence is accepted for visual fidelity; re-deriving `wingArea` from this
  // chord would move the lift model, the stall speed and every measured band, and is the owner's
  // separate decision. Nothing here reads back into the physics.
  const visibleChord = geometry.wingspan * profile.wing.chordToSpan;
  const wingRootChord = (2 * visibleChord) / (1 + profile.wing.taperRatio);
  const wingTipChord = wingRootChord * profile.wing.taperRatio;
  const wingThickness = chord * profile.wing.thicknessToChord;
  const propellerRadius = prop.diameter / 2;
  const wingLeadingEdgeX = mass.cgFromLeadingEdge.nominal;

  // The visible airframe is anchored on the selected table's station for the wing's leading edge —
  // the roof's front, where the windshield ends — and the published CG-to-leading-edge relationship
  // then fixes where the spinner sits relative to the CG.
  // (The other reading — a CG 0.400 m behind the spinner — *adds* the 0.055 m instead of
  // subtracting it, and would put the CG ahead of the wing's leading edge: a 0 %-MAC CG.)
  // The layout in use: the wing's leading edge at its own fraction, and the cabin's stations round it.
  const layout = profile.cabin.layout;
  const noseX = wingLeadingEdgeX + layout.wingLeadingEdge * geometry.overallLength;
  // The spoken table's roof is one **visible** chord — the plan's 0.1867 m, not the published
  // 0.2082 m `chord` above — because the roof has to match the panel drawn over it: with the
  // narrower wing the spoken roof is 21 mm shorter, and it stays exactly one chord.
  // The roof's rear: `roofRear`, one visible chord, or the wing's own trailing edge for a cabin
  // whose flat crown is the wing's seat (the Cub, whose crown ends with the wing it carries).
  const roofLength =
    layout.roofIsChord
      ? visibleChord
      : ((layout.roofRear ?? layout.roofFront) - layout.roofFront) * geometry.overallLength;
  const tailX = noseX - geometry.overallLength;
  // The hull as the section family reads it: the one object the deck, the fin's base and the tail
  // lens all measure the airframe's own top line from.
  const frame: FuselageFrame = {
    fuselageWidth,
    fuselageHeight,
    noseX,
    length: geometry.overallLength,
    stations,
  };
  // The propeller disc sits one spinner cone behind the spinner's tip.
  const propellerStationX = noseX - propellerRadius * profile.nose.spinnerLengthToPropRadius;

  // The cabin greenhouse on the deck, and the wing standing behind its rear ramp: the stack
  // is fuselage deck -> raised cabin -> wing, one continuous structure.
  const cabinFrontX = noseX - layout.frontRamp * geometry.overallLength;
  const cabinRearX = noseX - layout.rearRamp * geometry.overallLength;
  const cabinLength = cabinFrontX - cabinRearX;
  const cabinStationX = cabinFrontX - cabinLength / 2;
  const deckSection = fuselageShapeAt(
    { fuselageWidth, fuselageHeight, noseX, length: geometry.overallLength, stations },
    (noseX - cabinStationX) / geometry.overallLength,
  );
  // Where the greenhouse's base sits. `deck` is the one deck height at the cabin's middle station
  // (the Ranger). `skin` is the fuselage's own top line at the cabin's front and rear, so a hull
  // whose top rises aft carries the greenhouse with it and the windshield's base stays on the hull.
  const deckFrontY =
    profile.cabin.base === 'skin' ? fuselageTopAt(frame, cabinFrontX) : deckSection.top;
  const deckRearY =
    profile.cabin.base === 'skin' ? fuselageTopAt(frame, cabinRearX) : deckSection.top;
  const deckSamples =
    profile.cabin.deckFrom === 'skin'
      ? cabinDeckSamples(frame, cabinRearX, cabinFrontX)
      : undefined;
  const cabinHeight = fuselageHeight * profile.cabin.riseToFuselageDepth;
  // The cabin's wall is the fuselage's wall: the same half width, a millimetre inboard so the
  // two surfaces cannot z-fight. Its corners are the greenhouse's own — a rounded rectangle of
  // `CABIN_CORNER_TO_HALF_WIDTH`, the family it always had — and not the hull's new shoulder and
  // belly radii, which belong to the fuselage the cabin stands on.
  const cabinHalfWidth = deckSection.halfWidth * profile.cabin.widthToFuselageWidth;
  // A cabin whose width follows the hull reads the hull at its own front and rear stations (`widthFrom`
  // `hull`); a cabin of one width writes the middle's number to both ends, which is the same double
  // the Ranger's mesh has always used.
  const cabinWidthAt = (x: number): number =>
    profile.cabin.widthFrom === 'hull'
      ? fuselageShapeAt(frame, (noseX - x) / geometry.overallLength).halfWidth *
        profile.cabin.widthToFuselageWidth
      : cabinHalfWidth;
  const cabinHalfWidthFront = cabinWidthAt(cabinFrontX);
  const cabinHalfWidthRear = cabinWidthAt(cabinRearX);
  const cabinCorner = cabinHalfWidth * profile.cabin.cornerToHalfWidth;
  const frontX = cabinFrontX;
  const rearX = cabinRearX;
  const roofFrontX = noseX - layout.roofFront * geometry.overallLength;
  const roofRearX =
    layout.roofRearIsWingTrailingEdge === true
      ? wingLeadingEdgeX - visibleChord
      : roofFrontX - roofLength;
  const frontRun = frontX - roofFrontX;
  const rearRun = roofRearX - rearX;
  const cabin: CabinDimensions = {
    stationX: cabinStationX,
    length: cabinLength,
    deckY: deckSection.top,
    deckFrontY,
    deckRearY,
    ...(deckSamples === undefined ? {} : { deckSamples }),
    roofY: deckSection.top + cabinHeight,
    height: cabinHeight,
    halfWidth: cabinHalfWidth,
    halfWidthFront: cabinHalfWidthFront,
    halfWidthRear: cabinHalfWidthRear,
    roofHalfWidth: cabinHalfWidth - cabinCorner,
    corner: cabinCorner,
    sillY: deckSection.top + cabinHeight * profile.cabin.sillToHeight,
    sillToHeight: profile.cabin.sillToHeight,
    frontEdgeShare: profile.cabin.frontEdgeShare,
    frontX,
    rearX,
    roofRearX,
    roofFrontX,
    roofLength: roofFrontX - roofRearX,
    frontRun,
    rearRun,
  };

  // The cabin's roof and the wing's mount.
  //
  // `flushCrown` (the Ranger): the wing fairings out of the cabin, so its highest point and the
  // cabin's highest point are one level and there is no pedestal — the wing's mid-plane sits its
  // own half thickness below that roof. `onRoof` (the Cub): the wing stands on the crown and the
  // whole section is above it. Either way the cabin's highest point is the wing's own reference,
  // so the two are one structure and not two parts placed near each other.
  const wingRootThickness = wingThickness * (wingRootChord / ((wingRootChord + wingTipChord) / 2));
  // The cabin's highest point is the wing's highest point, and with dihedral the wing's highest
  // point is at its *tip*: so the cabin's roof is set to the tip's top skin and the wing's
  // mid-plane sits below it by the tip's rise plus half the section's thickness. The root is
  // then inside the cabin's volume, which is what "the wing fairings out of the roof" means.
  const wingTopAboveMidPlane =
    Math.tan(WING_DIHEDRAL_RAD) * (geometry.wingspan / 2) +
    airfoilLowestHalfThickness(wingRootThickness);
  // `onRoof` is a Super Cub's mount: the wing stands on the crown, so its lowest skin is the
  // cabin's roof and the whole section is above it — you sit under the wing, not in it. The
  // flush crown keeps the Ranger's own arithmetic, unchanged to the last bit.
  const wingMidPlaneY =
    profile.wing.mount === 'onRoof'
      ? cabin.roofY + airfoilLowestHalfThickness(wingRootThickness)
      : cabin.roofY - wingTopAboveMidPlane;
  const wing: PanelDimensions = {
    span: geometry.wingspan,
    rootChord: wingRootChord,
    tipChord: wingTipChord,
    cornerToTipChord: profile.wing.tipCornerToTipChord,
    // The area the panel actually draws (0.228 m²). The published `wingArea` stays published and is
    // what the lift model reads: see `WING_CHORD_TO_SPAN` for the accepted divergence.
    area: (geometry.wingspan * (wingRootChord + wingTipChord)) / 2,
    thickness: wingThickness,
    leadingEdgeX: wingLeadingEdgeX,
    midPlaneY: wingMidPlaneY,
  };

  const tailplaneMeanChord = geometry.horizontalTailArea / geometry.horizontalTailSpan;
  const tailplanePlanform = profile.tailplane.planform;
  // The planform's own mean chord, over its root chord: on a traced planform the root chord is what
  // `area / span / this` gives, so the panel the loft draws encloses exactly the declared area
  // (`L14`). The cornered family keeps the nominal taper it has always been solved on.
  const tailplaneShapeMean =
    tailplanePlanform === undefined ? undefined : planformMeanChordRatio(tailplanePlanform);
  const tailplaneTaper = profile.tailplane.taperRatio;
  if (tailplaneShapeMean === undefined && tailplaneTaper === undefined) {
    throw new Error(
      `airframeDimensions: aircraft "${aircraft.name}" declares neither a tailplane taperRatio ` +
        'nor a traced planform; one of the two is what gives the stabiliser its chord',
    );
  }
  const tailplaneRootChord =
    tailplaneShapeMean === undefined
      ? (2 * tailplaneMeanChord) / (1 + (tailplaneTaper as number))
      : tailplaneMeanChord / tailplaneShapeMean;
  const tailplaneTipChord =
    tailplaneShapeMean === undefined
      ? tailplaneRootChord * (tailplaneTaper as number)
      : tailplaneRootChord *
        ((tailplanePlanform as readonly PanelPlanformPoint[]).at(-1)?.chordToRootChord ?? 0);
  // The stabiliser's trailing-edge station: the tailpost, or the drawn station on an airframe whose
  // three-view puts it short of the rudder's trailing edge (the Cub, 0.9757 L, carried onto the
  // published length from the top view's own 3.3 %-short scale).
  const tailplaneTrailingEdgeX =
    profile.tailplane.trailingEdgeToLength === undefined
      ? tailX
      : noseX - profile.tailplane.trailingEdgeToLength * geometry.overallLength;
  const tailplane: PanelDimensions = {
    span: geometry.horizontalTailSpan,
    rootChord: tailplaneRootChord,
    tipChord: tailplaneTipChord,
    // The cornered family's radius, and 0 on a sampled planform — which has no corner to round and
    // never reads it, so no number is stored that no builder uses.
    cornerToTipChord: profile.tailplane.tipCornerToTipChord ?? 0,
    // Only an airframe whose profile declares the traced planform gets the family at all: the
    // Ranger's dimensions keep the key absent, so its planform is byte for byte the one it had.
    ...(tailplanePlanform === undefined ? {} : { planform: tailplanePlanform }),
    // The area the drawn outline encloses, station by station: on a traced planform it is the
    // declared area by construction, and stating it as the shape's own integral is what keeps the
    // two from drifting apart.
    area: tailplaneShapeMean === undefined
      ? (geometry.horizontalTailSpan * (tailplaneRootChord + tailplaneTipChord)) / 2
      : geometry.horizontalTailSpan * tailplaneRootChord * tailplaneShapeMean,
    thickness: tailplaneMeanChord * TAILPLANE_THICKNESS_TO_CHORD,
    // The trailing edge at the root: the tail tip, or the drawn station the Cub's stabiliser ends on.
    leadingEdgeX: tailplaneTrailingEdgeX + tailplaneRootChord,
    midPlaneY: 0,
  };

  const finHeight = geometry.horizontalTailSpan * profile.fin.heightToTailplaneSpan;
  const finMeanChord = geometry.verticalTailArea / finHeight;
  const finOutline = profile.fin.outline;
  // On a traced outline the root chord is what the declared area needs: the outline's own
  // `∫ (leading - trailing) dv` is the share of it the plate encloses, so `rootChord = area / (height
  // * that)` — the plate drawn and the area the tail volume divides are then one shape (`L14`).
  // The trapezium keeps the nominal taper it has always been solved on.
  const finShapeMean = finOutline === undefined ? undefined : finEdgeMeanChord(finOutline);
  const finTaper = profile.fin.taperRatio;
  if (finShapeMean === undefined && finTaper === undefined) {
    throw new Error(
      `airframeDimensions: aircraft "${aircraft.name}" declares neither a fin taperRatio nor a ` +
        'traced outline; one of the two is what gives the fin its chord',
    );
  }
  const finRootChord =
    finShapeMean === undefined
      ? (2 * finMeanChord) / (1 + (finTaper as number))
      : finMeanChord / finShapeMean;
  const finTipChord = rootTipChord(finOutline, finRootChord, finTaper);
  const fin: FinDimensions = {
    height: finHeight,
    rootChord: finRootChord,
    tipChord: finTipChord,
    area:
      finShapeMean === undefined
        ? (finHeight * (finRootChord + finRootChord * (finTaper as number))) / 2
        : finHeight * finRootChord * finShapeMean,
    thickness: finMeanChord * FIN_THICKNESS_TO_CHORD,
    leadingEdgeX: tailX + finRootChord,
    // Where the plate starts, which the outline itself decides: a traced outline begins and ends on
    // the fuselage, so its base is the skin. The trapezium starts at the tail cone's **bottom**, and
    // its lower part is buried in the hull — the Ranger's mesh, unchanged.
    baseY:
      finOutline === undefined
        ? fuselageShapeAt(frame, 1).bottom
        : fuselageTopAt(frame, tailX + finRootChord),
    // Absent on the Ranger: its outline is the trapezium, unchanged.
    ...(finOutline === undefined ? {} : { outline: finOutline }),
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
    stationX: propellerStationX,
  };

  // The gear's stations, the track and both tyre sizes come from `gearStations` — the one place a
  // layout's named arms become signed offsets — so this file cannot read a tricycle-only field and
  // a taildragger's tail wheel is placed as what it is. The builder refuses a station it cannot
  // place: a gear dimension that is not finite is a build failure, not a mesh of `NaN` vertices.
  const gear = gearDimensions(aircraft);

  // The cockpit camera's eye reads the greenhouse: the same station, length, height and
  // centre, so the camera and the geometry cannot disagree about where the cabin is.
  const canopyHeight = cabin.height;
  const canopy: CanopyDimensions = {
    stationX: cabin.stationX,
    length: cabin.length,
    width: cabin.halfWidth * 2,
    height: canopyHeight,
    centreY: cabin.deckY + canopyHeight / 2,
  };

  // The ailerons start where the data's aileron span fraction says and end where
  // the wing starts to round off; the hinge is a straight line, because a control
  // surface is one rigid part.
  const aileronInnerZ = (geometry.wingspan / 2) * (1 - derivatives.aileronSpanFraction);
  const aileronOuterZ = panelRoundStart(wing);
  const aileronChord = control.controlSurfaceChordM.aileron;
  const aileronFixedChord = panelChordAt(wing, aileronInnerZ) - aileronChord;
  const aileron: AileronDimensions = {
    chord: aileronChord,
    hingeX: wing.leadingEdgeX - aileronFixedChord,
    fixedChord: aileronFixedChord,
    chordFraction: aileronChord / panelChordAt(wing, aileronInnerZ),
    innerZ: aileronInnerZ,
    outerZ: aileronOuterZ,
  };

  // The flaps take the inboard share of the same trailing edge, on the same kind of straight
  // hinge — the surface the core has flown since F2 closed and that the model did not have. An
  // airframe without the group gets nothing here: no zero-chord placeholder, no clean-wing
  // stand-in, so the builder below has no flap to draw.
  const flaps = flapDimensions(aircraft, wing);

  // The elevator is one part across both halves of the tailplane, so its hinge is a
  // straight line too, and the chord it takes is the data's chord at the root.
  const elevatorChord = control.controlSurfaceChordM.elevator;
  // Where that hinge sits is the profile's call. The Ranger's is a straight line a fixed
  // chord behind the leading edge — the mesh it has always drawn. The Cub's tailplane tapers
  // below the data file's estimated elevator chord at its tip, so a line placed that way would
  // leave the outer half of the tail with no elevator at all; its profile puts the hinge at the
  // constant share of each station's own chord that the drawing measures (42.1 %).
  const elevatorChordFraction =
    profile.elevator.hinge === 'midChord'
      ? Math.min(0.5, profile.elevator.chordToLocalChordMax)
      : profile.elevator.hinge === 'chordFraction'
        ? Math.min(profile.elevator.chordToLocalChordMax, elevatorChord / tailplane.rootChord)
        : elevatorChord / tailplane.rootChord;
  const elevatorFixedChord =
    profile.elevator.hinge === 'constantChord'
      ? tailplane.rootChord - elevatorChord
      : tailplane.rootChord * (1 - elevatorChordFraction);
  const elevator: SurfaceDimensions = {
    chord: elevatorChord,
    hingeX: tailplane.leadingEdgeX - elevatorFixedChord,
    fixedChord: elevatorFixedChord,
    chordFraction: elevatorChordFraction,
  };

  // The rudder hinges on a raked line (a vertically hinged tapered surface cannot
  // keep a straight trailing edge), and its chord is a share of the fin's, so it
  // tapers with the fin instead of vanishing at the tip.
  const rudderChordFraction = Math.min(
    CONTROL_SURFACE_CHORD_MAX_FRACTION,
    control.controlSurfaceChordM.rudder / finMeanChord,
  );
  const rudder: SurfaceDimensions = {
    chord: control.controlSurfaceChordM.rudder,
    // The hinge at the fin's root: the data chord, clamped to the share above.
    hingeX: fin.leadingEdgeX - finRootChord * (1 - rudderChordFraction),
    fixedChord: finRootChord * (1 - rudderChordFraction),
    chordFraction: rudderChordFraction,
  };


  // The wing struts: a pair per side from the lower fuselage to one point under
  // the wing, as the photographs show them.
  const strutTipZ = (geometry.wingspan / 2) * WING_STRUT_STATION_TO_HALF_SPAN;
  const strutTipX = wing.leadingEdgeX - wing.rootChord * 0.3;
  const strutTipY = panelUndersideY(wing, strutTipZ, true);
  const strutRootX = wing.rootChord * WING_STRUT_ROOT_SEPARATION_TO_ROOT_CHORD;
  const struts: StrutDimensions[] = [];
  for (const side of [-1, 1]) {
    for (const offset of [1, -1]) {
      const rootX = strutTipX + offset * strutRootX;
      // On the flat slab side, where the real brace's fitting is bolted — and read from the hull at
      // the strut's **own** station, not from one width for the whole airframe: the Super Cub's hull
      // is 0.0696 m a side under the cabin and 0.0598 at the windshield's shoulder, so a scalar would
      // either float the brace or bury it. On the Ranger that station's share is exactly 1.0, so its
      // roots are the same two points they have always been.
      const rootSection = fuselageShapeAt(
        frame,
        (noseX - rootX) / geometry.overallLength,
      );
      struts.push({
        root: {
          x: rootX,
          y: -fuselageHeight * 0.2,
          z: side * rootSection.halfWidth,
        },
        tip: { x: strutTipX, y: strutTipY, z: side * strutTipZ },
      });
    }
  }

  const lightRadius = gear.wheelRadius * profile.navLightRadiusToWheelRadius;
  const tipZ = geometry.wingspan / 2 - lightRadius;
  const tipY = wing.midPlaneY + Math.tan(WING_DIHEDRAL_RAD) * tipZ;
  const tipX = wing.leadingEdgeX - panelChordAt(wing, tipZ) * 0.4;
  const finTopY = fin.baseY + fin.height;
  // The tail lens sits on the rudder's trailing edge near its top. On a traced outline that edge is
  // the drawing's own curve, so the lens is read off it at nine tenths of the fin's height — where the
  // owner's side view draws it — and sits a couple of lens radii inside the surface; the buried
  // trapezium keeps its own expression and its own position, untouched.
  const tailLensX =
    fin.outline === undefined ? tailX + lightRadius : finTrailingEdgeAt(fin, 0.9);
  const tailLensY =
    fin.outline === undefined
      ? finTopY
      : fuselageTopAt(frame, tailLensX) + fin.height * 0.9;
  const navLights: readonly NavLightDimensions[] = [
    { name: 'left', x: tipX, y: tipY, z: -tipZ, radius: lightRadius },
    { name: 'right', x: tipX, y: tipY, z: tipZ, radius: lightRadius },
    // The tail light sits on the fin's trailing edge, not on the rudder: the lens
    // and its wire stay with the airframe while the rudder swings.
    {
      name: 'tail',
      x: tailLensX,
      y: tailLensY - lightRadius * 2.5,
      z: 0,
      radius: lightRadius,
    },
  ];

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
    gear,
    canopy,
    aileron,
    // Only an airframe that declares flaps has the key at all: an absent surface, not an empty one.
    ...(flaps === undefined ? {} : { flaps }),
    elevator,
    rudder,
    navLights,
    struts,
    cabin,
    profile,
    stations,
    restHeight: restHeight(aircraft),
  };
}

/* -------------------------------------------------------------------------- */
/* Geometry builders                                                           */
/* -------------------------------------------------------------------------- */

/* -------------------------------------------------------------------------- */
/* Finishing: crease-angle normals                                             */
/* -------------------------------------------------------------------------- */

/**
 * The crease angle, in degrees: above it an edge keeps its split normals, below it the two faces
 * are one smooth surface.
 *
 * This is the decision the whole finishing pass is built on, so it is declared here, once, and read
 * by the instrument (`tools/fit/quality.ts`) rather than guessed there. It was chosen from the
 * shading the mesh needs, not from a number the metric likes:
 *
 * - **What must stay sharp.** Everything the builders draw as a structural corner: the cowl's face,
 *   the hull's deck step, the wing's root and tip caps, the plate edges of the fin and the rudder,
 *   the cabin's frame, the strut and gear boxes. Measured, those edges sit at 60° and above, and the
 *   two deliberately cut ones — the plate bevels and a chamfer's own boundary — at 45°.
 * - **What must smooth.** The facets the lofts emit between two sampled stations or two sampled
 *   section points: measured over both airframes they run up to 36.3° on the fin's plate corner and
 *   39.9° on the elevator's aft skin, and the lofts' characteristic step is 25-34°.
 *
 * 40° is therefore the smallest angle that keeps every chamfer boundary a crisp crease — a chamfer is
 * 45° per side by construction, and `plateGeometry`'s bevel and every land this pass cuts sit there —
 * while leaving the loft's own facets smooth. It is also the value the measurement prefers for the
 * reason the shading gives, not because the number was tuned: at 45° the chamfers stop being creases
 * and their boundaries fall into the ugly band instead (29 extra facets on the Ranger's fin and 22 on
 * the Cub's), at 35° and 30° the fuselage's own shoulder rounding starts being split (14 → 16 → 27
 * facets on the Ranger, 39 → 33 → 86 on the Cub), and at 50° the band grows again. `L9` records the
 * four-point sweep.
 */
export const AIRFRAME_CREASE_ANGLE_DEG = 40;

/**
 * How close two corners have to be, in metres, to be the same vertex of the finished surface.
 *
 * The builders compute a shared corner once and reuse the number, so along a real edge the two
 * copies are bit-identical and this is a guard rather than a rule. It is a micrometre against a model
 * 1.1-1.7 m long: far below any distance the builders place two distinct vertices at, so it cannot
 * merge corners that are genuinely different and invent smoothing the mesh does not have.
 */
export const CORNER_WELD_TOLERANCE_M = 1e-6;

/**
 * The chamfer width, in metres, cut where a surface would otherwise meet at a hard intersection.
 *
 * Two figures justify it, and neither is the metric's:
 *
 * - **It is the width the 2 m condition can see.** S2's bar is "a 2 m del ala no se ve ninguna arista
 *   de cuchillo", and the viewer's camera sees 55° over 1080 rows: 0.89 mrad per pixel, so at 2 m one
 *   pixel is 1.8 mm. A 2 mm chamfer is 1.1 px: the narrowest band that reads as a lit line rather
 *   than as a corner a sampler may or may not catch.
 * - **It is thinner than the foam it stands for.** The panels' tip sections are 1.7-4.6 mm thick and
 *   the fin's plate is 5.6 mm on the Ranger and 8.7 mm on the Cub, carrying a 1.40 mm and a 2.18 mm
 *   bevel already; a moulded EPO airframe of this size carries a 1.5-2 mm trailing edge. A chamfer
 *   wider than the section it cuts would put one skin through the other, which is why
 *   `panelTipChamfer`, the panel sections and the plates clamp it to what the section can give
 *   instead of cutting it anyway.
 */
export const CHAMFER_WIDTH_M = 0.002;

/** The cosine of the crease angle: the largest step two faces may have and still be one surface. */
const CREASE_COSINE = Math.cos((AIRFRAME_CREASE_ANGLE_DEG * Math.PI) / 180);

/** Which corner of a triangle a welded vertex sits on, or `-1` when it is not one of them. */
function cornerOf(face: number, vertex: number, welded: Int32Array): number {
  for (let one = 0; one < 3; one += 1) {
    if (welded[face * 3 + one] === vertex) {
      return face * 3 + one;
    }
  }
  return -1;
}

/**
 * Replace a geometry's normals with explicit smooth ones, split only where the surface creases.
 *
 * The pass, in the order it happens:
 *
 * 1. **Weld corners by position** (`CORNER_WELD_TOLERANCE_M`), because the builders emit a triangle
 *    soup and the soup has no index to share them with.
 * 2. **Accumulate faces per vertex**: every face normal is the un-normalised cross product of its
 *    edges, so `|n|` is twice its area and summing them is area weighting — a sliver cannot outvote
 *    the panel it belongs to.
 * 3. **Split at creases, smooth elsewhere.** An edge whose two faces meet above
 *    `AIRFRAME_CREASE_ANGLE_DEG` is a crease: no smoothing crosses it. Below it the two faces are
 *    one surface, and the faces that reach a corner through smoothed edges form a *cluster* which
 *    shares one normal — computed once and written to every corner in it, so a smoothed edge reads
 *    exactly 0° in `tools/fit/quality.ts` instead of "nearly 0". A non-manifold edge (three or more
 *    faces) and a degenerate face are creases: there is no single neighbour to average with, and an
 *    invented average would be an invented surface.
 *
 * The result is an explicit `normal` attribute: nothing downstream calls `computeVertexNormals`, so
 * what the metric measures is what the renderer shades — the docblock of `tools/fit/shade.ts` says
 * why that matters. Indexed geometries are de-indexed here because a split normal is a per-corner
 * value and an index shares one normal between corners; every other attribute (the panels' `color`,
 * three's primitives' `uv`) is carried across untouched.
 */
function creaseNormals(geometry: BufferGeometry): BufferGeometry {
  const soup = geometry.index === null ? geometry : geometry.toNonIndexed();
  const position = soup.getAttribute('position');
  if (position === undefined) {
    return soup;
  }
  const corners = position.count;
  const triangles = Math.floor(corners / 3);
  if (triangles === 0) {
    return soup;
  }

  // 1. Weld: one id per distinct corner position.
  const welded = new Int32Array(corners);
  const ids = new Map<string, number>();
  const tolerance = CORNER_WELD_TOLERANCE_M;
  for (let corner = 0; corner < corners; corner += 1) {
    const key = `${Math.round(position.getX(corner) / tolerance)}:${Math.round(
      position.getY(corner) / tolerance,
    )}:${Math.round(position.getZ(corner) / tolerance)}`;
    let id = ids.get(key);
    if (id === undefined) {
      id = ids.size;
      ids.set(key, id);
    }
    welded[corner] = id;
  }
  const weldedCount = ids.size;

  // 2. Face normals, un-normalised so their length is the weight.
  const faceNormal = new Float64Array(triangles * 3);
  for (let triangle = 0; triangle < triangles; triangle += 1) {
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
    faceNormal[a] = uy * vz - uz * vy;
    faceNormal[a + 1] = uz * vx - ux * vz;
    faceNormal[a + 2] = ux * vy - uy * vx;
  }

  /** The cosine of the angle between two faces, or `null` when one of them has no area. */
  const faceCosine = (first: number, second: number): number | null => {
    const firstLength = Math.hypot(
      faceNormal[first * 3] as number,
      faceNormal[first * 3 + 1] as number,
      faceNormal[first * 3 + 2] as number,
    );
    const secondLength = Math.hypot(
      faceNormal[second * 3] as number,
      faceNormal[second * 3 + 1] as number,
      faceNormal[second * 3 + 2] as number,
    );
    if (!(firstLength > 1e-14) || !(secondLength > 1e-14)) {
      return null;
    }
    const dot =
      (faceNormal[first * 3] as number) * (faceNormal[second * 3] as number) +
      (faceNormal[first * 3 + 1] as number) * (faceNormal[second * 3 + 1] as number) +
      (faceNormal[first * 3 + 2] as number) * (faceNormal[second * 3 + 2] as number);
    return dot / (firstLength * secondLength);
  };

  // 3. Edges, and the smooth ones that a corner's cluster may cross.
  const claimed = new Map<number, number>();
  const smoothed: { readonly from: number; readonly to: number; readonly a: number; readonly b: number }[] =
    [];
  // The stride is the number of **welded vertices**, not the number of triangles: a key built on a
  // stride smaller than the ids it multiplies aliases two different edges into one, which merges
  // surfaces that do not touch and leaves a step the picture does not have.
  const edgeKey = (a: number, b: number): number =>
    a < b ? a * weldedCount + b : b * weldedCount + a;
  const pushEdge = (triangle: number, u: number, v: number): void => {
    if (u === v) {
      return;
    }
    const key = edgeKey(u, v);
    const first = claimed.get(key);
    if (first === undefined) {
      claimed.set(key, triangle);
      return;
    }
    if (first < 0) {
      return;
    }
    claimed.set(key, -1);
    const cosine = faceCosine(first, triangle);
    if (cosine !== null && cosine >= CREASE_COSINE) {
      smoothed.push({ from: first, to: triangle, a: u, b: v });
    }
  };
  for (let triangle = 0; triangle < triangles; triangle += 1) {
    const a = welded[triangle * 3] as number;
    const b = welded[triangle * 3 + 1] as number;
    const c = welded[triangle * 3 + 2] as number;
    pushEdge(triangle, a, b);
    pushEdge(triangle, b, c);
    pushEdge(triangle, c, a);
  }

  // 4. Clusters: the faces each welded vertex reaches through smoothed edges.
  const incident: number[][] = Array.from({ length: weldedCount }, () => []);
  for (let triangle = 0; triangle < triangles; triangle += 1) {
    for (let one = 0; one < 3; one += 1) {
      (incident[welded[triangle * 3 + one] as number] as number[]).push(triangle);
    }
  }
  const links = new Map<number, number[]>();
  const link = (vertex: number, face: number, other: number): void => {
    const key = vertex * triangles + face;
    const list = links.get(key);
    if (list === undefined) {
      links.set(key, [other]);
    } else {
      list.push(other);
    }
  };
  for (const edge of smoothed) {
    link(edge.a, edge.from, edge.to);
    link(edge.a, edge.to, edge.from);
    link(edge.b, edge.from, edge.to);
    link(edge.b, edge.to, edge.from);
  }

  const clusterOf = new Int32Array(corners).fill(-1);
  const clusterNormal: number[] = [];
  let nextCluster = 0;
  // A corner and every other corner of its own triangle that stands on the same welded vertex join
  // the same cluster. A sliver can collapse two of its corners onto one vertex, and a triangle whose
  // own two corners were shaded differently would show a seam inside a face — the one place the pass
  // can invent a facet that no edge has.
  const assign = (corner: number, cluster: number): void => {
    clusterOf[corner] = cluster;
    const face = Math.floor(corner / 3);
    for (let one = 0; one < 3; one += 1) {
      const sibling = face * 3 + one;
      if ((welded[sibling] as number) === (welded[corner] as number) && clusterOf[sibling] === -1) {
        clusterOf[sibling] = cluster;
      }
    }
  };
  for (let vertex = 0; vertex < weldedCount; vertex += 1) {
    for (const seed of incident[vertex] as number[]) {
      const seedCorner = cornerOf(seed, vertex, welded);
      if (seedCorner < 0 || (clusterOf[seedCorner] as number) >= 0) {
        continue;
      }
      const cluster = nextCluster;
      nextCluster += 1;
      clusterNormal.push(0, 0, 0);
      assign(seedCorner, cluster);
      const sum = (face: number): void => {
        clusterNormal[cluster * 3] = (clusterNormal[cluster * 3] as number) + (faceNormal[face * 3] as number);
        clusterNormal[cluster * 3 + 1] =
          (clusterNormal[cluster * 3 + 1] as number) + (faceNormal[face * 3 + 1] as number);
        clusterNormal[cluster * 3 + 2] =
          (clusterNormal[cluster * 3 + 2] as number) + (faceNormal[face * 3 + 2] as number);
      };
      const done = new Set<number>([seed]);
      sum(seed);
      const stack: number[] = [seed];
      while (stack.length > 0) {
        const face = stack.pop() as number;
        for (const next of links.get(vertex * triangles + face) ?? []) {
          if (done.has(next)) {
            continue;
          }
          const corner = cornerOf(next, vertex, welded);
          if (corner < 0) {
            continue;
          }
          done.add(next);
          assign(corner, cluster);
          sum(next);
          stack.push(next);
        }
      }
    }
  }

  // 5. The explicit normals.
  const normals = new Float32Array(corners * 3);
  for (let corner = 0; corner < corners; corner += 1) {
    const cluster = clusterOf[corner] as number;
    let nx = cluster >= 0 ? (clusterNormal[cluster * 3] as number) : 0;
    let ny = cluster >= 0 ? (clusterNormal[cluster * 3 + 1] as number) : 0;
    let nz = cluster >= 0 ? (clusterNormal[cluster * 3 + 2] as number) : 0;
    let length = Math.hypot(nx, ny, nz);
    if (!(length > 1e-12)) {
      // A cluster whose faces cancel — a doubled face wound both ways — still has to shade with
      // *something*: its own face normal, and up if even that has no area.
      const face = Math.floor(corner / 3);
      nx = faceNormal[face * 3] as number;
      ny = faceNormal[face * 3 + 1] as number;
      nz = faceNormal[face * 3 + 2] as number;
      length = Math.hypot(nx, ny, nz);
      if (!(length > 1e-12)) {
        nx = 0;
        ny = 1;
        nz = 0;
        length = 1;
      }
    }
    normals[corner * 3] = nx / length;
    normals[corner * 3 + 1] = ny / length;
    normals[corner * 3 + 2] = nz / length;
  }
  soup.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  return soup;
}

/**
 * Finish a bare triangle soup: an explicit crease-angle normal per corner, and a bounding box.
 *
 * No `computeVertexNormals` anywhere in this file's finishing path: the normals the renderer shades
 * with are the ones `creaseNormals` wrote, so the metric in `tools/fit/quality.ts` is measuring the
 * shading instead of a geometric approximation of it.
 */
function finish(positions: readonly number[]): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute([...positions], 3));
  const finished = creaseNormals(geometry);
  finished.computeBoundingBox();
  return finished;
}

/* -------------------------------------------------------------------------- */
/* UV projections: one declared family per part, and one atlas for all of them */
/* -------------------------------------------------------------------------- */

/**
 * The projection a part's UVs are laid out with: one family, one formula, no per-part special cases.
 *
 * The choice is stated in the table below, in the words the docblock of `airframeTextureRasters` uses.
 * A family is a **projection**, not a texture layout: the layout is the atlas' shared regions
 * (`HULL_UV_REGION` and the two beside it), so the families differ only in how a point is turned into
 * a pair of fractions.
 */
export type UvPartFamily = 'hull' | 'panel' | 'plate' | 'side' | 'wheel' | 'lens' | 'front';

/** The parts the hull's cylindrical unwrap is declared for, spelled as `buildAirframe` names them. */
const HULL_UV_PARTS: ReadonlySet<string> = new Set([
  'fuselage',
  'fuselageStripe',
  'canopy',
  'canopyFrame',
  'cabin',
]);

/**
 * Which projection a mounted part uses.
 *
 * The families, and why each is the one for its parts:
 *
 * - **`hull`** — cylindrical around the fuselage's own axis: `u` is the axial fraction from the
 *   spinner (0) to the tailpost (1), and `v` is the circumferential fraction, **0 on the crown and
 *   0.25 on the starboard side**, so the seam is the top centreline and it is hidden under the wing
 *   and the roof rail. The hull's perimeter is 0.44 m on the Ranger over 2 048 rows, so the seam is
 *   the only place the unwrap is discontinuous, and the triangles that cross it are unwrapped to
 *   `v > 1` and read through the texture's repeat rather than smeared across the atlas.
 * - **`panel`** — planar from above for the wing, tailplane and their hinged surfaces: `u` is the
 *   chordwise fraction (leading edge 0, trailing edge 1) and `v` is `|z|` over the part's own half
 *   span, so both wings share one half of the region mirrored about the **centreline seam at
 *   z = 0**. `u` is the atlas' short axis and `v` its long one, which is the orientation that keeps
 *   the two texel spacings within 1.5:1 instead of the 15:1 a span-on-`u` layout would give.
 * - **`plate`** — planar from the side for the fin and rudder: `u` chordwise, `v` from the root to the
 *   tip, which is the face the drawing gives and the face whose bevel `T3` cut.
 * - **`side`** — planar from the side for the gear legs, struts, pitot, antenna, hinges and the panel
 *   lines: small parts whose own bounding box is the only sensible frame, and whose materials carry
 *   no map, so their layout is measured by `uvStats` and not sampled by a shader.
 * - **`wheel`**, **`lens`**, **`front`** — cylindrical around an axle, spherical around a lens and
 *   planar from the front for the propeller: the same rule for the same reason, and equally
 *   un-mapped. They are here because "every airframe surface gets a `uv`" means every mesh, and a
 *   metric that skipped the tyres would be reporting the state the document expected rather than the
 *   state the mesh is in.
 *
 * The stretch each projection implies is in the docblock of `applyAirframeUv` below, beside the
 * texels-per-metre it produces, because the number and the choice are the same argument.
 */
export function uvFamilyForPart(name: string): UvPartFamily {
  if (HULL_UV_PARTS.has(name)) {
    return 'hull';
  }
  if (
    name === 'wing' ||
    name === 'tailplane' ||
    name === 'elevator' ||
    name === 'wingTipCheckers' ||
    name.startsWith('aileron') ||
    name.startsWith('flap')
  ) {
    return 'panel';
  }
  if (name === 'fin' || name === 'rudder' || name === 'panelLines') {
    return 'plate';
  }
  if (name.startsWith('wheel-') || name.startsWith('hub-')) {
    return 'wheel';
  }
  if (name.startsWith('navLight')) {
    return 'lens';
  }
  if (name.startsWith('propeller')) {
    return 'front';
  }
  return 'side';
}

/** `x` clamped to the unit interval, with a non-finite input read as zero. */
function unit(x: number): number {
  if (!Number.isFinite(x)) {
    return 0;
  }
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

/** A fraction wrapped into `[0, 1)`: the seam of a cylindrical projection. */
function wrapped(fraction: number): number {
  const value = fraction - Math.floor(fraction);
  return value < 0 ? value + 1 : value;
}

/** The circular mean of two circumferential fractions, across the seam if need be. */
function circularMean(a: number, b: number): number {
  let delta = b - a;
  if (delta > 0.5) {
    delta -= 1;
  } else if (delta < -0.5) {
    delta += 1;
  }
  return a + delta / 2;
}

/**
 * Write a `uv` attribute from a part's declared projection, into the shared livery atlas.
 *
 * **The choice, and the stretch it implies.** Texels per metre are measured on the Ranger, whose
 * fuselage is 0.947 m long with a 0.44 m perimeter and whose wing chord is 0.187 m over a 0.61 m
 * half span:
 *
 * | family | atlas region | horizontal texels/m | vertical texels/m | stretch |
 * | --- | --- | --- | --- | --- |
 * | hull | `u` 0..0.66, `v` full height | 1 427 (axial) | 4 650 (circumferential) | 3.3 : 1 |
 * | panel | `u` 0.66..0.86, `v` full height | 2 204 (chord) | 3 357 (span) | 1.5 : 1 |
 * | plate | `u` 0.86..1, `v` full height | 2 390 (chord) | 8 715 (height) | 3.6 : 1 |
 *
 * Every family clears the bar `L9` set T4 — **1 texel/mm** — in both directions, so a 2 mm chamfer
 * is at least two texels wide in the livery. The hull's 3.3:1 is the price of a cylindrical unwrap:
 * the circumference is small and the length is long, and the alternative (equal texel spacing) would
 * need an atlas two and a bit times wider to resolve the axial direction. The panel's 1.5:1 is
 * deliberately the most balanced of the three, because the wing is what the owner photographs at 2 m.
 *
 * **The seams.** The hull's is the **top centreline**, so it falls under the wing root and the roof
 * rail; the triangles that cross it are unwrapped to `v > 1` and the texture repeats there. The
 * panel's is the **centreline at z = 0**, with both wings sharing one mirrored half. The plate's is
 * the **leading edge** (u = 0), which is the edge a bevel already reads as a line. All three are
 * declared stations, not accidents of a bounding box.
 *
 * A cap's centre stands on the axis, where a circumference has no meaning; those corners take the
 * circular mean of the triangle's own ring corners, so the nose and tail caps continue the hull's
 * paint instead of spiralling it around a point. Geometries that are already indexed (three's own
 * primitives) get their layout per vertex, which is what an index can share; every hull and panel
 * built here is de-indexed by `creaseNormals`, so a seam can be split per corner.
 */
export function applyAirframeUv(
  name: string,
  geometry: BufferGeometry,
  dimensions: AirframeDimensions,
): void {
  const position = geometry.getAttribute('position');
  if (position === undefined) {
    geometry.setAttribute('uv', new Float32BufferAttribute([], 2));
    return;
  }
  const count = position.count;
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  const minX = box === null ? 0 : box.min.x;
  const maxX = box === null ? 0 : box.max.x;
  const minY = box === null ? 0 : box.min.y;
  const maxY = box === null ? 0 : box.max.y;
  const minZ = box === null ? 0 : box.min.z;
  const maxZ = box === null ? 0 : box.max.z;
  const chordSpan = maxX - minX;
  const heightSpan = maxY - minY;
  const depthSpan = maxZ - minZ;
  const halfSpanZ = Math.max(Math.abs(minZ), Math.abs(maxZ));
  const centreX = (minX + maxX) / 2;
  const centreY = (minY + maxY) / 2;
  const centreZ = (minZ + maxZ) / 2;
  const axisLength = dimensions.noseX - dimensions.tailX;
  const family = uvFamilyForPart(name);

  const lateral = new Float64Array(count);
  const uValues = new Float64Array(count);
  const vValues = new Float64Array(count);
  for (let index = 0; index < count; index += 1) {
    const x = position.getX(index);
    const y = position.getY(index);
    const z = position.getZ(index);
    switch (family) {
      case 'hull': {
        lateral[index] = Math.hypot(y, z);
        const axial = unit((dimensions.noseX - x) / axisLength);
        // The region's u is the axial fraction; v is the circumference itself (full height), so a
        // seam triangle can be unwrapped past 1 and read through the texture's repeat.
        uValues[index] = HULL_UV_REGION.u0 + (HULL_UV_REGION.u1 - HULL_UV_REGION.u0) * axial;
        vValues[index] =
          (lateral[index] as number) < 1e-9
            ? Number.NaN
            : wrapped(Math.atan2(z, y) / (2 * Math.PI));
        break;
      }
      case 'panel': {
        const chord = unit(chordSpan > 0 ? (maxX - x) / chordSpan : 0);
        const span = unit(halfSpanZ > 0 ? Math.abs(z) / halfSpanZ : 0);
        uValues[index] =
          PANEL_UV_REGION.u0 + (PANEL_UV_REGION.u1 - PANEL_UV_REGION.u0) * chord;
        vValues[index] = span;
        break;
      }
      case 'plate':
      case 'side': {
        const chord = unit(chordSpan > 0 ? (maxX - x) / chordSpan : 0);
        const height = unit(heightSpan > 0 ? (y - minY) / heightSpan : 0);
        uValues[index] =
          PLATE_UV_REGION.u0 + (PLATE_UV_REGION.u1 - PLATE_UV_REGION.u0) * chord;
        vValues[index] = height;
        break;
      }
      case 'wheel': {
        const around = wrapped(Math.atan2(y - centreY, x - centreX) / (2 * Math.PI) + 0.5);
        const across = unit(depthSpan > 0 ? (z - minZ) / depthSpan : 0);
        uValues[index] =
          PLATE_UV_REGION.u0 + (PLATE_UV_REGION.u1 - PLATE_UV_REGION.u0) * around;
        vValues[index] = across;
        break;
      }
      case 'lens': {
        const around = wrapped(Math.atan2(z - centreZ, x - centreX) / (2 * Math.PI) + 0.5);
        const up = unit(heightSpan > 0 ? (y - minY) / heightSpan : 0);
        uValues[index] =
          PLATE_UV_REGION.u0 + (PLATE_UV_REGION.u1 - PLATE_UV_REGION.u0) * around;
        vValues[index] = up;
        break;
      }
      case 'front': {
        const across = unit(depthSpan > 0 ? (z - minZ) / depthSpan : 0);
        const up = unit(heightSpan > 0 ? (maxY - y) / heightSpan : 0);
        uValues[index] =
          PLATE_UV_REGION.u0 + (PLATE_UV_REGION.u1 - PLATE_UV_REGION.u0) * across;
        vValues[index] = up;
        break;
      }
    }
  }

  // The hull's seam: one triangle at a time, so the interpolation the rasteriser does runs across the
  // wrap instead of backwards through the atlas. A cap's centre (on the axis, no circumference) takes
  // the circular mean of the triangle's own ring corners.
  if (family === 'hull') {
    const index = geometry.getIndex();
    const vertexAt = (slot: number): number => (index === null ? slot : index.getX(slot));
    const slots = index === null ? count : index.count;
    let maxLateral = 0;
    for (const value of lateral) {
      if (value > maxLateral) {
        maxLateral = value;
      }
    }
    const axisTolerance = Math.max(1e-9, maxLateral * 0.02);
    for (let slot = 0; slot + 2 < slots; slot += 3) {
      const corners = [vertexAt(slot), vertexAt(slot + 1), vertexAt(slot + 2)] as const;
      const ring: number[] = [];
      const caps: number[] = [];
      for (const corner of corners) {
        if ((lateral[corner] as number) < axisTolerance) {
          caps.push(corner);
        } else {
          ring.push(corner);
        }
      }
      if (caps.length > 0) {
        const finite = ring
          .map((corner) => vValues[corner] as number)
          .filter((value) => Number.isFinite(value));
        const mean =
          finite.length === 2
            ? circularMean(finite[0] as number, finite[1] as number)
            : finite.length === 1
              ? (finite[0] as number)
              : finite.length === 0
                ? 0
                : finite.reduce((sum, value) => sum + value, 0) / finite.length;
        for (const cap of caps) {
          vValues[cap] = mean;
        }
      }
      // Unwrap: a triangle that spans the seam is shifted to one side of it.
      let lowest = Infinity;
      let highest = -Infinity;
      for (const corner of corners) {
        const value = vValues[corner] as number;
        if (!Number.isFinite(value)) {
          continue;
        }
        lowest = Math.min(lowest, value);
        highest = Math.max(highest, value);
      }
      if (Number.isFinite(lowest) && highest - lowest > 0.5) {
        for (const corner of corners) {
          const value = vValues[corner] as number;
          if (Number.isFinite(value) && value < 0.5) {
            vValues[corner] = value + 1;
          }
        }
      }
    }
  }

  const uvValues = new Float64Array(count * 2);
  for (let index = 0; index < count; index += 1) {
    uvValues[index * 2] = uValues[index] as number;
    // A corner the seam pass could not resolve — a degenerate sliver with two on-axis corners —
    // still needs a finite coordinate: a NaN would propagate through the rasteriser's interpolation
    // and shade the triangle black, which is a worse lie than the crown's own row.
    const v = vValues[index] as number;
    uvValues[index * 2 + 1] = Number.isFinite(v) ? v : 0;
  }
  geometry.setAttribute('uv', new Float32BufferAttribute(uvValues, 2));
}

/**
 * Push one triangle, wound so its normal points away from `inside`.
 *
 * Winding is derived rather than hand-written: a hand-written index list is how a
 * mesh ends up with one black face that nobody notices until the sun happens to be
 * behind the camera. Deriving it from the centroid of the solid cannot be wrong
 * for the convex volumes and the tube rings this file builds.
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

/** The centre of a ring of points. */
function centroid(points: readonly Vector3[]): Vector3 {
  const centre = new Vector3();
  for (const point of points) {
    centre.add(point);
  }
  return centre.multiplyScalar(1 / points.length);
}

/**
 * Loft a series of closed rings into a tube, optionally capping the ends with a
 * fan from each ring's centre.
 */
function loftClosed(loops: readonly (readonly Vector3[])[], capEnds: boolean): number[] {
  const positions: number[] = [];
  const centres = loops.map((loop) => centroid(loop));

  for (let index = 0; index < loops.length - 1; index += 1) {
    const current = loops[index] as readonly Vector3[];
    const next = loops[index + 1] as readonly Vector3[];
    const inside = (centres[index] as Vector3)
      .clone()
      .add(centres[index + 1] as Vector3)
      .multiplyScalar(0.5);
    for (let side = 0; side < current.length; side += 1) {
      const following = (side + 1) % current.length;
      pushQuad(
        positions,
        current[side] as Vector3,
        next[side] as Vector3,
        next[following] as Vector3,
        current[following] as Vector3,
        inside,
      );
    }
  }

  if (capEnds) {
    const first = loops[0] as readonly Vector3[];
    const firstInside = centres[1] as Vector3;
    const firstCentre = centres[0] as Vector3;
    for (let side = 0; side < first.length; side += 1) {
      pushTriangle(
        positions,
        firstCentre,
        first[side] as Vector3,
        first[(side + 1) % first.length] as Vector3,
        firstInside,
      );
    }
    const last = loops[loops.length - 1] as readonly Vector3[];
    const lastInside = centres[centres.length - 2] as Vector3;
    const lastCentre = centres[centres.length - 1] as Vector3;
    for (let side = 0; side < last.length; side += 1) {
      pushTriangle(
        positions,
        lastCentre,
        last[side] as Vector3,
        last[(side + 1) % last.length] as Vector3,
        lastInside,
      );
    }
  }

  return positions;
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
  const inside = centroid(corners);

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

/**
 * An airframe's palette in three's working space: the two tones and the spinner.
 *
 * Allocated once per build from the profile, never per vertex. On a single-colour airframe
 * (`CUB_LIVERY`) the two tones are the same colour, so the builders' two-tone rule paints one
 * colour without a second code path — the paint differs, the rule does not.
 */
interface LiveryTints {
  readonly body: Color;
  readonly underside: Color;
  readonly spinner: Color;
}

function liveryTints(livery: LiveryPalette): LiveryTints {
  return {
    body: new Color(livery.body),
    underside: new Color(livery.underside),
    spinner: new Color(livery.spinner),
  };
}

/**
 * Give a geometry per-vertex colours.
 *
 * The two-tone paint is carried by vertices, not by the livery atlas: the owner's photographs show a
 * red upper airframe and white beneath the belt line, the wing's upper and lower skins share one
 * planar `uv`, and a texture cannot tell them apart. The atlas carries what a vertex colour cannot
 * (registration, panel lines, grain and wear), and the two multiply in the material.
 */
function tinted(
  geometry: BufferGeometry,
  tintAt: (x: number, y: number, z: number) => Color,
): BufferGeometry {
  const positions = geometry.getAttribute('position');
  const colours: number[] = [];
  for (let index = 0; index < positions.count; index += 1) {
    const colour = tintAt(positions.getX(index), positions.getY(index), positions.getZ(index));
    colours.push(colour.r, colour.g, colour.b);
  }
  geometry.setAttribute('color', new Float32BufferAttribute(colours, 3));
  return geometry;
}

/**
 * The body colour above a surface's mid-plane, the underside colour below it.
 *
 * The photographs' two-tone on the Ranger (red over white); one colour on the Cub, because
 * its profile declares the same colour for both tones. A vertical surface passes a mid-plane
 * far below itself and is painted entirely in the body colour, which is what a fin is.
 */
function tintLiftingSurface(
  geometry: BufferGeometry,
  midAt: (x: number, z: number) => number,
  tints: LiveryTints,
): BufferGeometry {
  return tinted(geometry, (x, y, z) =>
    y >= midAt(x, z) - 1e-9 ? tints.body : tints.underside,
  );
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

/** Chordwise stations of a lofted section, 0 = leading edge, 1 = trailing edge. */
const CHORDWISE = [0, 0.2, 0.45, 0.7, 0.9, 1] as const;

/** A symmetric NACA four-digit thickness distribution, normalised so the peak is 1. */
function airfoilShape(u: number): number {
  if (u <= 0 || u >= 1) {
    return 0;
  }
  const root = Math.sqrt(u);
  return 0.2969 * root - 0.126 * u - 0.3516 * u * u + 0.2843 * u ** 3 - 0.1015 * u ** 4;
}

/** Half thickness of a section at a chordwise fraction, for a given full thickness. */
function airfoilHalfThickness(u: number, thickness: number): number {
  // The classic NACA formula peaks at a tenth of the polynomial's scale, so
  // 5 * thickness * shape is a section whose maximum total thickness is `thickness`.
  return 5 * thickness * airfoilShape(u);
}

/**
 * Half thickness of a section at a chordwise fraction, **as the loft draws it**.
 *
 * The panel's skin is not the analytic section: it is a loft through the `CHORDWISE`
 * samples, so between two of them the surface is the straight facet joining them, and it
 * lies inside the analytic curve wherever the curve bends. Anything painted on the skin has
 * to read this, not the curve — a sticker at the leading edge drawn from the curve would
 * chord across the nose's bend and float a couple of millimetres off the foam.
 */
function airfoilHalfThicknessOnSkin(u: number, thickness: number): number {
  const clamped = Math.min(Math.max(u, 0), 1);
  for (let index = 0; index < CHORDWISE.length - 1; index += 1) {
    const from = CHORDWISE[index] as number;
    const to = CHORDWISE[index + 1] as number;
    if (clamped <= to) {
      const blend = (clamped - from) / (to - from);
      return (
        airfoilHalfThickness(from, thickness) +
        (airfoilHalfThickness(to, thickness) - airfoilHalfThickness(from, thickness)) * blend
      );
    }
  }
  return airfoilHalfThickness(1, thickness);
}

/**
 * The lowest point of a lofted section's skin, which is the largest half thickness
 * over the chordwise samples the loft actually draws — not half the nominal
 * thickness, which the NACA polynomial never quite reaches at a sampled station.
 * A strut, a saddle or a hinge fitting placed against "half the thickness" would
 * float a fraction of a millimetre off the surface.
 */
function airfoilLowestHalfThickness(thickness: number): number {
  let lowest = 0;
  for (const u of CHORDWISE) {
    lowest = Math.max(lowest, airfoilShape(u));
  }
  return 5 * thickness * lowest;
}

/** One closed section outline, leading edge first along the upper surface. */
function sectionOutline(spec: {
  /** Local x at the section's chordwise zero. */
  leadingX: number;
  chord: number;
  thickness: number;
  /** Chordwise fraction the section starts and ends at: 0 and 1 for a full panel. */
  u0: number;
  u1: number;
  y: number;
  z: number;
}): Vector3[] {
  const { leadingX, chord, thickness, u0, u1, y, z } = spec;
  const points: Vector3[] = [];
  const last = CHORDWISE[CHORDWISE.length - 1] as number;
  const previous = CHORDWISE[CHORDWISE.length - 2] as number;
  // The trailing edge is a **land**, not a point: a zero-thickness edge is the knife edge S2 names.
  // Its half thickness is the declared chamfer, clamped to what the section is at its own last
  // sample — a tapered station thinner than the chamfer takes the taper instead, so the two skins
  // cannot cross. The aft-most x does not move: the land stands at the station the point did, so the
  // planform the silhouette measures is the same outline with a thickness on it.
  const landHalf = Math.min(
    CHAMFER_WIDTH_M / 2,
    airfoilHalfThickness(u0 + (u1 - u0) * previous, thickness),
  );
  for (const fraction of CHORDWISE) {
    const u = u0 + (u1 - u0) * fraction;
    const half = fraction === last ? landHalf : airfoilHalfThickness(u, thickness);
    points.push(new Vector3(leadingX - u * chord, y + half, z));
  }
  // Down the land and back along the lower surface, so the aft-most edge is a face with a width and
  // not a line two faces meet on.
  points.push(new Vector3(leadingX - u1 * chord, y - landHalf, z));
  for (let index = CHORDWISE.length - 2; index >= 1; index -= 1) {
    const u = u0 + (u1 - u0) * (CHORDWISE[index] as number);
    points.push(new Vector3(leadingX - u * chord, y - airfoilHalfThickness(u, thickness), z));
  }
  return points;
}

/** Where the wing's mid-plane is at an absolute spanwise station. */
function wingMidPlaneY(absZ: number, midPlaneY: number): number {
  return midPlaneY + Math.tan(WING_DIHEDRAL_RAD) * absZ;
}

/** A lifting surface's lower side at an absolute spanwise station. */
function panelUndersideY(panel: PanelDimensions, absZ: number, dihedral: boolean): number {
  const midPlane = dihedral ? wingMidPlaneY(absZ, panel.midPlaneY) : panel.midPlaneY;
  return midPlane - airfoilLowestHalfThickness(panelThicknessAt(panel, absZ));
}

/** One station of a lofted panel: where it is in the span, and what it covers. */
interface PanelStation {
  readonly z: number;
  readonly u0: number;
  readonly u1: number;
}

/** The loops of a tapered horizontal panel, per side, with an optional notch. */
function panelLoops(
  panel: PanelDimensions,
  stations: readonly PanelStation[],
  dihedral: boolean,
): Vector3[][] {
  return stations.map((station) => {
    const absZ = Math.abs(station.z);
    const planform = panelPlanformAt(panel, absZ);
    return sectionOutline({
      leadingX: planform.leadingX,
      chord: planform.chord,
      thickness: panelThicknessAt(panel, absZ),
      u0: station.u0,
      u1: station.u1,
      y: dihedral ? wingMidPlaneY(absZ, panel.midPlaneY) : panel.midPlaneY,
      z: station.z,
    });
  });
}

/**
 * A horizontal panel's tip, chamfered: a band cut round the cap so the wing does not end in a lid.
 *
 * The builders raise the **counts of the loft** rather than subdividing a finished mesh, which is
 * what the task asks for: the shape lives in the profile, so the extra ring is another sampled
 * station and not a general smoothing pass. The chamfer is the declared `CHAMFER_WIDTH_M`:
 *
 * - **In span**, the band's inboard edge is at `width` inside the cap, and its points are the loft's
 *   own surface there — interpolating each outline point between the last two stations *is* the facet
 *   the loft already drew, so the band changes no shape by itself, it only gives the cap an edge to
 *   meet.
 * - **In the section plane**, the cap is pulled in by the declared width along the chord, and by as
 *   much of it along the thickness as the section can give: a tip section is 1.7-4.6 mm thick and
 *   half of that is less than the chamfer, so the thickness scale stops at a half. A section narrower
 *   than two chamfers within its own chord keeps its flat cap: there is nothing there to cut.
 *
 * The span does not move — the cap stays at the station the profile put it at, so
 * `tests/fit.test.ts`'s 2 mm span pin still measures the published wingspan — and the only shape it
 * takes away is `width` of chord at the last station, reported in `L9` of the task document.
 */
function panelTipChamfer(loops: readonly Vector3[][], width: number): Vector3[][] {
  if (loops.length < 2) {
    return loops.map((loop) => [...loop]);
  }
  const first = loops[0] as Vector3[];
  const last = loops[loops.length - 1] as Vector3[];
  // A panel is lofted root to tip, but not always in that order: the tailplane's left half is the
  // right one mirrored and reversed, so its *first* ring is the tip. The end to chamfer is therefore
  // the one farther from the centreline, which is a property of the panel and not of the argument
  // order — the alternative is two builders that have to remember which way their loops run.
  const atTip = Math.abs(centroid(last).z) >= Math.abs(centroid(first).z);
  const tip = atTip ? last : first;
  const previous = atTip ? (loops[loops.length - 2] as Vector3[]) : (loops[1] as Vector3[]);
  if (tip.length !== previous.length || tip.length < 4) {
    return loops.map((loop) => [...loop]);
  }
  const tipCentre = centroid(tip);
  const run = tipCentre.distanceTo(centroid(previous));
  const chord = Math.max(...tip.map((point) => point.x)) - Math.min(...tip.map((point) => point.x));
  // The band's inboard edge is the declared width inside the cap, so the loft has to have at least
  // that much room between its last two stations — a panel whose tip stations are closer together
  // than the chamfer keeps its cap rather than folding the band back through itself.
  if (!(run > width) || !(chord > width * 2)) {
    return loops.map((loop) => [...loop]);
  }
  const thickness =
    Math.max(...tip.map((point) => point.y)) - Math.min(...tip.map((point) => point.y));
  const chordScale = (chord - 2 * width) / chord;
  const thicknessScale = thickness > 2 * width ? (thickness - 2 * width) / thickness : 0.5;

  const band = tip.map((point, index) =>
    point.clone().lerp(previous[index] as Vector3, width / run),
  );
  const cap = tip.map(
    (point) =>
      new Vector3(
        tipCentre.x + (point.x - tipCentre.x) * chordScale,
        tipCentre.y + (point.y - tipCentre.y) * thicknessScale,
        point.z,
      ),
  );
  return atTip
    ? [...loops.slice(0, loops.length - 1).map((loop) => [...loop]), band, cap]
    : [cap, band, ...loops.slice(1).map((loop) => [...loop])];
}

/**
 * The wing's spanwise stations: root to tip, with a notch where the aileron sits.
 *
 * The two stations at the aileron's outer end are deliberate: between a reduced
 * chord and a full one at the same z the loft builds the wall the aileron's tip
 * closes against, which is what a real wing's aileron bay looks like.
 */
function wingStations(dimensions: AirframeDimensions, side: 1 | -1): PanelStation[] {
  const wing = dimensions.wing;
  const semi = wing.span / 2;
  const inner = dimensions.aileron.innerZ;
  const outer = dimensions.aileron.outerZ;

  // One complete rectangle plus the ailerons: the panel carries its full chord at every station,
  // so its trailing edge is one straight line from root to tip. The owner's last round of
  // corrections: "justo antes de comenzar los alerones se hacen como un corte que va hacia
  // arriba del ala … debe continuar junto a los alerones, es un rectángulo completo más los
  // alerones". The ailerons are separate surfaces laid on that trailing edge, a fraction of a
  // millimetre proud of it.
  const stations: PanelStation[] = [];
  for (const absZ of [0, semi * 0.2, semi * 0.4, inner]) {
    stations.push({ z: side * absZ, u0: 0, u1: 1 });
  }
  for (const fraction of [0.25, 0.5, 0.75]) {
    const absZ = inner + (outer - inner) * fraction;
    stations.push({ z: side * absZ, u0: 0, u1: 1 });
  }
  stations.push({ z: side * outer, u0: 0, u1: 1 });
  // The squared tip's corner: the arc of `panelPlanformAt` sampled twice, then the
  // straight tip itself.
  for (const fraction of [0.45, 0.8]) {
    stations.push({ z: side * (outer + (semi - outer) * fraction), u0: 0, u1: 1 });
  }
  stations.push({ z: side * semi, u0: 0, u1: 1 });
  return stations;
}

/**
 * The wing.
 *
 * Dihedral is applied as a shear, so the model's projected span stays exactly the
 * published wingspan; see `WING_DIHEDRAL_RAD`. Each half is lofted separately, so
 * the two-piece wing keeps the seam it has on the real model.
 */
export function wingGeometry(dimensions: AirframeDimensions): BufferGeometry {
  const halves = [1, -1].map((side) =>
    finish(
      loftClosed(
        panelTipChamfer(
          panelLoops(dimensions.wing, wingStations(dimensions, side as 1 | -1), true),
          CHAMFER_WIDTH_M,
        ),
        true,
      ),
    ),
  );
  // The body colour on top, the underside colour underneath: the owner's photographs show a red
  // upper surface over a pale one on the Ranger, and one colour on the Cub.
  return tintLiftingSurface(
    mergePositions(halves),
    (x, z) => wingMidPlaneY(Math.abs(z), dimensions.wing.midPlaneY),
    liveryTints(dimensions.profile.livery),
  );
}

/** The tailplane: the same loft, flat, its trailing edge at the tail tip. */
export function tailplaneGeometry(dimensions: AirframeDimensions): BufferGeometry {
  const panel = dimensions.tailplane;
  const semi = panel.span / 2;
  const outer = panelRoundStart(panel);
  const fixedChord = dimensions.elevator.fixedChord;
  const coverage = (absZ: number): number => Math.min(1, fixedChord / panelChordAt(panel, absZ));

  const right: PanelStation[] = [];
  if (panel.planform === undefined) {
    for (const fraction of [0, 0.25, 0.5, 0.75, 1]) {
      const absZ = outer * fraction;
      right.push({ z: absZ, u0: 0, u1: coverage(absZ) });
    }
    // The second station at the same z closes the elevator bay: full chord from here
    // out, so the loft builds the wall the elevator's tip fairs into.
    right.push({ z: outer, u0: 0, u1: 1 });
    for (const fraction of [0.45, 0.8, 1]) {
      right.push({ z: outer + (semi - outer) * fraction, u0: 0, u1: 1 });
    }
  } else {
    // A traced planform is one continuous outline to the tip, so the panel carries its full chord at
    // every station and the elevator lies on it the way the aileron lies on the wing. The stations
    // **are the profile's own samples** — the drawing's rows — so the outline the silhouette measures
    // is the drawing's and not a coarser resampling of it (`L14`).
    for (const point of panel.planform) {
      right.push({ z: semi * point.u, u0: 0, u1: 1 });
    }
  }
  const left: PanelStation[] = [...right]
    .map((station) => ({ ...station, z: -station.z }))
    .reverse();

  return tintLiftingSurface(
    mergePositions([
      finish(loftClosed(panelTipChamfer(panelLoops(panel, right, false), CHAMFER_WIDTH_M), true)),
      finish(loftClosed(panelTipChamfer(panelLoops(panel, left, false), CHAMFER_WIDTH_M), true)),
    ]),
    () => panel.midPlaneY,
    liveryTints(dimensions.profile.livery),
  );
}

/* -------------------------------------------------------------------------- */
/* Hinged surfaces                                                             */
/* -------------------------------------------------------------------------- */

/** A part that swings about a hinge: its geometry, and where the hinge is. */
export interface HingedGeometry {
  readonly geometry: BufferGeometry;
  /** A point on the hinge line, in the airframe's local axes. */
  readonly origin: Vector3;
  /** The rotation carrying the hinge-local axes into the airframe's. */
  readonly orientation: Quaternion;
}

/**
 * Move a set of loops into a hinge frame, where the hinge is the local z (or y)
 * axis, and return the rotation that puts them back.
 *
 * A hinge on a tapered surface is a straight but *swept* line, so the surface is
 * built in the airframe's axes and then expressed around that line: rotating the
 * part about its own local axis is then a rotation about the real hinge, with no
 * translation at the ends. The axis is flipped to the nearer direction so the
 * placement is the smaller of the two rotations, which keeps the deflection signs
 * the same on both sides of the aircraft.
 */
function hingeFrame(
  loops: readonly (readonly Vector3[])[],
  origin: Vector3,
  axis: Vector3,
  align: 'z' | 'y',
): { loops: Vector3[][]; orientation: Quaternion } {
  const direction = axis.clone().normalize();
  const dominant = align === 'z' ? direction.z : direction.y;
  if (dominant < 0) {
    direction.negate();
  }
  const from = align === 'z' ? new Vector3(0, 0, 1) : new Vector3(0, 1, 0);
  const orientation = new Quaternion().setFromUnitVectors(from, direction);
  const inverse = orientation.clone().invert();
  return {
    loops: loops.map((loop) =>
      loop.map((point) => point.clone().sub(origin).applyQuaternion(inverse)),
    ),
    orientation,
  };
}

/** The aileron: the aft slice of one wing outboard, hinged on a straight line. */
export function aileronGeometry(
  dimensions: AirframeDimensions,
  side: 1 | -1,
): HingedGeometry {
  const wing = dimensions.wing;
  const { innerZ, outerZ, fixedChord } = dimensions.aileron;
  const stations: PanelStation[] = [];
  for (const fraction of [0, 0.25, 0.5, 0.75, 1]) {
    const absZ = innerZ + (outerZ - innerZ) * fraction;
    const chord = panelChordAt(wing, absZ);
    // From the hinge to a millimetre past the panel's own trailing edge, and proud of it, so the
    // surface reads as a separate part laid on a complete wing rather than as a plug in a bay.
    stations.push({ z: side * absZ, u0: fixedChord / chord, u1: 1 + 0.001 / chord });
  }
  const loops = panelLoops(wing, stations, true).map((loop) =>
    loop.map((point) => {
      // Thicken the surface by 0.6 mm so it cannot z-fight with the wing under it.
      const mid = wingMidPlaneY(Math.abs(point.z), wing.midPlaneY);
      return new Vector3(point.x, mid + (point.y - mid) * 1.06, point.z);
    }),
  );

  const hingeAt = (absZ: number): Vector3 =>
    new Vector3(
      dimensions.aileron.hingeX,
      wingMidPlaneY(absZ, wing.midPlaneY),
      side * absZ,
    );
  const origin = hingeAt(innerZ);
  const axis = hingeAt(outerZ).sub(origin);
  const framed = hingeFrame(loops, origin, axis, 'z');
  return {
    // In the hinge frame the section's mid-plane *is* the hinge line, so the tint is the same
    // two tones as the wing it belongs to — one colour on a single-colour airframe.
    geometry: tintLiftingSurface(
      finish(loftClosed(framed.loops, true)),
      () => 0,
      liveryTints(dimensions.profile.livery),
    ),
    origin,
    orientation: framed.orientation,
  };
}

/**
 * The flap: the inboard share of the wing's aft slice, hinged on a straight line.
 *
 * Built exactly like `aileronGeometry`, because it is the same kind of part: the wing's own
 * sections from the hinge aft, laid a fraction of a millimetre proud of the fixed panel so the two
 * cannot z-fight and the surface reads as a separate piece, thickened by the same 6 %, and hinged
 * on the straight line the flap's own chord puts at the panel's bay edge. What it *is* — its chord
 * and its span — is `flapDimensions`' work from the airframe's declared facts; this builder only
 * carries those numbers onto the panel and into the hinge frame.
 *
 * A deflection is then a rotation about the hinge frame's own +z, the same single rotation the
 * ailerons and the elevator use, so the model needs no second convention for a moving surface.
 */
export function flapGeometry(dimensions: AirframeDimensions, side: 1 | -1): HingedGeometry {
  const flaps = dimensions.flaps;
  if (flaps === undefined) {
    throw new Error(
      'flapGeometry: this aircraft declares no flaps; an airframe without `control.flaps` has ' +
        'no flap surface to build',
    );
  }
  const wing = dimensions.wing;
  const { innerZ, outerZ, fixedChord } = flaps;
  const stations: PanelStation[] = [];
  for (const fraction of [0, 0.25, 0.5, 0.75, 1]) {
    const absZ = innerZ + (outerZ - innerZ) * fraction;
    const chord = panelChordAt(wing, absZ);
    // From the hinge to a millimetre past the panel's own trailing edge, and proud of it, so the
    // flap is a part laid on a complete wing rather than a plug dropped into a hole.
    stations.push({ z: side * absZ, u0: fixedChord / chord, u1: 1 + 0.001 / chord });
  }
  const loops = panelLoops(wing, stations, true).map((loop) =>
    loop.map((point) => {
      // Thicken the surface by 0.6 mm so it cannot z-fight with the wing under it.
      const mid = wingMidPlaneY(Math.abs(point.z), wing.midPlaneY);
      return new Vector3(point.x, mid + (point.y - mid) * 1.06, point.z);
    }),
  );

  const hingeAt = (absZ: number): Vector3 =>
    new Vector3(flaps.hingeX, wingMidPlaneY(absZ, wing.midPlaneY), side * absZ);
  const origin = hingeAt(innerZ);
  const axis = hingeAt(outerZ).sub(origin);
  const framed = hingeFrame(loops, origin, axis, 'z');
  return {
    geometry: tintLiftingSurface(
      finish(loftClosed(framed.loops, true)),
      () => 0,
      liveryTints(dimensions.profile.livery),
    ),
    origin,
    orientation: framed.orientation,
  };
}

/**
 * Where a traced planform's elevator hinge sits: one straight line across the tail.
 *
 * The hinge is `chordFraction` of the **root** chord forward of its trailing edge — on the Cub's
 * stabiliser that is 0.070 m of the 0.175 m root chord — and it crosses the tail at one x, which is
 * what a real elevator swings on. Outboard, where the traced chord has shrunk below that line, the
 * surface simply takes the whole local chord; the panel's leading edge is then its own forward edge.
 */
function tracedElevatorHingeX(panel: PanelDimensions, chordFraction: number): number {
  return panel.leadingEdgeX - panel.rootChord * (1 - chordFraction);
}

/** The elevator: one part across the tail, hinged where its profile puts the hinge. */
export function elevatorGeometry(dimensions: AirframeDimensions): HingedGeometry {
  const panel = dimensions.tailplane;
  const semi = panel.span / 2;
  const outer = panelRoundStart(panel);
  const fixedChord = dimensions.elevator.fixedChord;
  // The two hinges a profile can declare. `constantChord` is a straight line `fixedChord` behind
  // the leading edge (the Ranger); `chordFraction` is a constant share of each station's own chord,
  // which is the swept hinge the drawing measures on the Cub and the one its tapered tail needs.
  const chordFractionHinge = dimensions.profile.elevator.hinge === 'chordFraction';

  const stations: PanelStation[] = [];
  let hingeAxis: Vector3;
  // Whether the surface is a **bay filler** or a **proud part**. The squared tailplane is cut at the
  // elevator's hinge inboard, so the Ranger's elevator fills that bay and its surfaces are the
  // panel's own — no offset, and its vertices on the tailplane's skin. The rounded planform has no
  // bay: its loft is the full chord at every station, so a surface laid on it would z-fight it and
  // a deflection would cut into it. The Cub's elevator is therefore built the way the ailerons and
  // the flaps are — thickened 6 % about the mid-plane, so its skins stand proud of the panel's —
  // while its trailing edge stays the planform's own: the root's trailing edge *is* the published
  // tail tip, and a millimetre past it (the pride the aileron takes in mid-wing) would make the
  // whole model a millimetre longer than FMS's 1.136 m.
  const proud = panel.planform !== undefined;
  if (proud) {
    // The traced planform has no bay — its loft is the full chord at every station — so the surface
    // is laid on it from the one straight hinge line the root's chord fraction puts across the tail,
    // and the stations crowd toward the tip where the chord closes.
    const hingeX = tracedElevatorHingeX(panel, dimensions.elevator.chordFraction);
    const right: PanelStation[] = [
      0, 0.15, 0.3, 0.45, 0.6, 0.72, 0.82, 0.9, 0.95, 0.98, 0.995, 1,
    ].map((fraction) => {
      const absZ = semi * fraction;
      const planform = panelPlanformAt(panel, absZ);
      const chord = planform.chord;
      const u0 = chord > 0 ? (planform.leadingX - hingeX) / chord : 1;
      return { z: absZ, u0: Math.min(Math.max(u0, 0), 1), u1: 1 };
    });
    const mirrored = right
      .slice(1)
      .map((station) => ({ ...station, z: -station.z }))
      .reverse();
    stations.push(...mirrored, ...right);
    // The hinge axis is the straight line across the tail: the constant x the root's share gives.
    hingeAxis = new Vector3(0, 0, 1);
  } else {
    // The elevator stops where the tip starts to round off, like the aileron, so
    // every one of its stations has a chord left to give it.
    for (const fraction of [0, 0.25, 0.5, 0.75, 1, -0.25, -0.5, -0.75, -1]) {
      const absZ = outer * fraction;
      const chord = panelChordAt(panel, Math.abs(absZ));
      const hingeFraction = chordFractionHinge
        ? 1 - dimensions.elevator.chordFraction
        : Math.min(1, fixedChord / chord);
      stations.push({ z: absZ, u0: hingeFraction, u1: 1 });
    }
    stations.sort((a, b) => a.z - b.z);
    // A swept hinge is the line through the hinge point at each end of the bay, so the part swings
    // about the hinge it is drawn with rather than about a vertical through its root.
    hingeAxis = chordFractionHinge
      ? new Vector3(
          panelChordAt(panel, 0) * (1 - dimensions.elevator.chordFraction) -
            panelChordAt(panel, outer) * (1 - dimensions.elevator.chordFraction),
          0,
          2 * outer,
        )
      : new Vector3(0, 0, 1);
  }
  const loops = panelLoops(panel, stations, false).map((loop) =>
    proud
      ? loop.map(
          (point) =>
            new Vector3(
              point.x,
              panel.midPlaneY + (point.y - panel.midPlaneY) * 1.06,
              point.z,
            ),
        )
      : loop,
  );
  const origin = new Vector3(dimensions.elevator.hingeX, panel.midPlaneY, 0);
  const framed = hingeFrame(loops, origin, hingeAxis, 'z');
  return {
    geometry: tintLiftingSurface(
      finish(loftClosed(framed.loops, true)),
      () => 0,
      liveryTints(dimensions.profile.livery),
    ),
    origin,
    orientation: framed.orientation,
  };
}

/* -------------------------------------------------------------------------- */
/* Vertical surfaces: plates with a rounded, faired outline                    */
/* -------------------------------------------------------------------------- */

/**
 * The fin's chord at a height fraction `v` of its height.
 *
 * On a **trapezium** (no `outline`: the Ranger) this is the nominal taper the published area was
 * solved on, and nothing about it has changed. On a **traced outline** it is the chord actually
 * drawn — the measured leading edge to the measured trailing edge at that height — because that is
 * what the plate is extruded from and what a reader measuring the silhouette will find.
 */
export function finChordAt(fin: FinDimensions, v: number): number {
  if (fin.outline === undefined) {
    return fin.rootChord + (fin.tipChord - fin.rootChord) * v;
  }
  return finLeadingEdgeAt(fin, v) - finTrailingEdgeAt(fin, v);
}

/** One traced edge's station at a height fraction, linearly between the profile's own samples. */
function finEdgeAt(edge: readonly FinEdgePoint[], v: number): FinEdgePoint {
  const first = edge[0];
  const last = edge[edge.length - 1];
  if (first === undefined || last === undefined) {
    throw new Error('finEdgeAt: a traced fin edge declares no samples');
  }
  const height = Math.min(Math.max(v, 0), 1);
  if (height <= first.v) {
    return first;
  }
  for (let index = 0; index < edge.length - 1; index += 1) {
    const point = edge[index] as FinEdgePoint;
    const next = edge[index + 1] as FinEdgePoint;
    if (height <= next.v) {
      const t = next.v === point.v ? 0 : (height - point.v) / (next.v - point.v);
      return {
        v: height,
        forwardToRootChord:
          point.forwardToRootChord +
          (next.forwardToRootChord - point.forwardToRootChord) * t,
      };
    }
  }
  return last;
}

/**
 * The share of the root chord a traced outline encloses: `∫ (leading - trailing) dv`.
 *
 * The plate's area is `height * rootChord * this`, so the root chord the declared area implies is
 * `area / height / this` — which is what makes the drawn fin and the flown fin the same shape
 * (`L14`). Trapezoidal over the profile's own samples, which is exactly what the two plates' edges
 * enclose.
 */
export function finEdgeMeanChord(outline: FinOutline): number {
  const heights = [...new Set([...outline.leadingEdge, ...outline.trailingEdge].map((p) => p.v))].sort(
    (a, b) => a - b,
  );
  let integral = 0;
  for (let index = 0; index < heights.length - 1; index += 1) {
    const v = heights[index] as number;
    const next = heights[index + 1] as number;
    const chordAt = (at: number): number =>
      finEdgeAt(outline.leadingEdge, at).forwardToRootChord -
      finEdgeAt(outline.trailingEdge, at).forwardToRootChord;
    integral += ((chordAt(v) + chordAt(next)) / 2) * (next - v);
  }
  return integral;
}

/** The tip chord: the outline's own top chord when traced, the nominal taper otherwise. */
function rootTipChord(
  outline: FinOutline | undefined,
  rootChord: number,
  taper: number | undefined,
): number {
  if (outline === undefined) {
    return rootChord * (taper as number);
  }
  return (
    rootChord *
    (finEdgeAt(outline.leadingEdge, 1).forwardToRootChord -
      finEdgeAt(outline.trailingEdge, 1).forwardToRootChord)
  );
}

/**
 * The fin's leading edge at a height fraction.
 *
 * On a **trapezium** the edge is swept by exactly the chord the tip loses, which is what keeps the
 * trailing edge — and so the rudder's hinge — a straight vertical line.
 *
 * A **traced** edge (`FinDimensions.outline`) is the drawing's own curve: measured forward of the
 * tailpost, sampled from `pa18-reference.json`, and therefore no law at all (`L14`).
 */
export function finLeadingEdgeAt(fin: FinDimensions, v: number): number {
  if (fin.outline === undefined) {
    return fin.leadingEdgeX - (fin.rootChord - fin.tipChord) * v;
  }
  const tailX = fin.leadingEdgeX - fin.rootChord;
  return tailX + finEdgeAt(fin.outline.leadingEdge, v).forwardToRootChord * fin.rootChord;
}

/**
 * The fin's trailing edge at a height fraction.
 *
 * On a trapezium this is the published tail tip at every height, written as "leading edge minus
 * chord" so the sweep and the taper have to stay in step for it to be vertical.
 *
 * On a **traced** outline it is the rudder's trailing edge: **0** at the base — the tailpost itself,
 * so the airframe's aft-most point is still exactly the station the published length puts it at — and
 * sweeping forward with height along the drawing's own curve to the fin's apex.
 */
export function finTrailingEdgeAt(fin: FinDimensions, v: number): number {
  if (fin.outline === undefined) {
    return finLeadingEdgeAt(fin, v) - finChordAt(fin, v);
  }
  const tailX = fin.leadingEdgeX - fin.rootChord;
  return tailX + finEdgeAt(fin.outline.trailingEdge, v).forwardToRootChord * fin.rootChord;
}

/**
 * The fin's aft edge, which is the rudder's forward edge: the line the rudder hinges on.
 *
 * On a trapezium it is the constant share of each station's chord the profile declares — a straight
 * raked line, because there the sweep and the taper are one relation. On a traced outline that same
 * share would itself be a curve, and a rudder cannot hinge on a curve: the hinge is the **straight**
 * line between the root's and the top's hinge points, which is what a real rudder hangs on, so the
 * fin's aft edge and the rudder's front edge are one line and a deflection cannot open a gap.
 */
function finHingeLine(fin: FinDimensions, chordFraction: number, v: number): number {
  if (fin.outline === undefined) {
    return finTrailingEdgeAt(fin, v) + finChordAt(fin, v) * chordFraction;
  }
  const root = finTrailingEdgeAt(fin, 0) + finChordAt(fin, 0) * chordFraction;
  const top = finTrailingEdgeAt(fin, 1) + finChordAt(fin, 1) * chordFraction;
  return root + (top - root) * Math.min(Math.max(v, 0), 1);
}

/** How many samples a plate's bottom edge is drawn with along the fuselage's top line. */
const FIN_BASE_SAMPLES = 6;

/** How many samples a plate's top chord is drawn with between its two forward/aft ends. */
const FIN_TOP_SAMPLES = 3;

/** A point on a quarter arc, for the rounded corners and the tip of a plate. */
function arcPoint(
  centreX: number,
  centreY: number,
  radius: number,
  fromDegrees: number,
  toDegrees: number,
  steps: number,
): { x: number; y: number }[] {
  const points: { x: number; y: number }[] = [];
  for (let step = 0; step <= steps; step += 1) {
    const angle = ((fromDegrees + ((toDegrees - fromDegrees) * step) / steps) * Math.PI) / 180;
    points.push({ x: centreX + radius * Math.cos(angle), y: centreY + radius * Math.sin(angle) });
  }
  return points;
}

/** Extrude a closed 2D outline in the x-y plane into a plate of the given thickness. */
function plateGeometry(
  outline: readonly { x: number; y: number }[],
  thickness: number,
  bevel: number,
): BufferGeometry {
  // Consecutive duplicate points (an arc repeated where an edge already ended)
  // would give the triangulator a zero-length edge to divide by.
  const points = outline.filter((point, index) => {
    const previous = outline[index === 0 ? outline.length - 1 : index - 1] as {
      x: number;
      y: number;
    };
    return Math.hypot(point.x - previous.x, point.y - previous.y) > 1e-6;
  });

  const shape = new Shape();
  const first = points[0] as { x: number; y: number };
  shape.moveTo(first.x, first.y);
  for (const point of points.slice(1)) {
    shape.lineTo(point.x, point.y);
  }
  shape.closePath();

  const geometry = new ExtrudeGeometry(shape, {
    depth: Math.max(thickness - 2 * bevel, thickness * 0.2),
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    // The bevel widens the mid-depth contour by `bevelSize`, which would make the
    // plate's silhouette `bevelSize` bigger than the outline it was given; a
    // negative offset puts the widest contour back on the outline, so the shape a
    // test measures is the shape this function was handed.
    bevelOffset: -bevel,
    bevelSegments: 1,
    curveSegments: 1,
  });
  // ExtrudeGeometry builds from z = -bevelThickness to depth + bevelThickness, so
  // centring is half the depth — not half the total, which would leave the plate
  // a bevel proud of its own centreline.
  geometry.translate(0, 0, -Math.max(thickness - 2 * bevel, thickness * 0.2) / 2);
  // `ExtrudeGeometry` runs `computeVertexNormals`, which is flat on a soup: the fin's bevel would
  // shade as a stack of facets instead of as the chamfer it is. The finishing pass replaces them with
  // the crease-angle normals the rest of the airframe carries, after the translate so the positions
  // it welds are the plate's own.
  const finished = creaseNormals(geometry);
  finished.computeBoundingBox();
  return finished;
}

/**
 * The rudder's hinge in the fin's own plane, at a height fraction `v`.
 *
 * On a trapezium this is the swept hinge the profile declares; on a traced outline it is the
 * straight line between the root's and the top's hinge points (`finHingeLine`). The `y` is the
 * plate's own height: from `baseY` on the buried trapezium, and from the skin at that station on a
 * traced outline — so the two ends of the line are the two points the plate's forward edge passes
 * through, which is what makes a deflection a rotation about the drawn hinge.
 */
export function finHingeAt(
  dimensions: AirframeDimensions,
  v: number,
): { x: number; y: number } {
  const { fin } = dimensions;
  const x = finHingeLine(fin, dimensions.rudder.chordFraction, v);
  if (fin.outline === undefined) {
    return { x, y: fin.baseY + fin.height * v };
  }
  // The traced hinge: its root on the skin at its own station, its top the same skin plus the drawn
  // height, and a straight line between them — so both plates' edges start at the skin and the
  // surface swings about the line it is drawn on.
  const fraction = dimensions.rudder.chordFraction;
  const rootX = finHingeLine(fin, fraction, 0);
  const topX = finHingeLine(fin, fraction, 1);
  const rootY = fuselageTopAt(dimensions, rootX);
  const topY = fuselageTopAt(dimensions, topX) + fin.height;
  return { x, y: rootY + (topY - rootY) * Math.min(Math.max(v, 0), 1) };
}

/**
 * The traced fin's outline: the drawing's own silhouette, standing on the skin.
 *
 * Three edges, and every one of them is measured rather than constructed: the bottom is
 * `fuselageTopAt` between the hinge's foot and the fin's forward-most base point, the upper boundary
 * is the leading edge sampled from the profile up to the fin's apex, and the aft edge is the hinge
 * line the rudder hangs on. Nothing is rounded off afterwards — the trace already carries the rounded
 * top and the curving leading edge, so a corner arc here would cut the shape the drawing gives.
 */
function tracedFinOutline(dimensions: AirframeDimensions): { x: number; y: number }[] {
  const { fin } = dimensions;
  const outline = fin.outline as FinOutline;
  const skin = (x: number): number => fuselageTopAt(dimensions, x);
  const seated = (x: number, depth: number): { x: number; y: number } => ({ x, y: skin(x) + depth });

  const points: { x: number; y: number }[] = [];
  // The bottom edge, from the hinge's foot forward along the fuselage's top line.
  const aft = finHingeAt(dimensions, 0).x;
  const fore = finLeadingEdgeAt(fin, 0);
  for (let step = 0; step <= FIN_BASE_SAMPLES; step += 1) {
    points.push(seated(aft + ((fore - aft) * step) / FIN_BASE_SAMPLES, 0));
  }
  // The leading edge, station by station, from the skin to the apex.
  for (const point of outline.leadingEdge) {
    if (point.v <= 0) {
      continue;
    }
    points.push(seated(finLeadingEdgeAt(fin, point.v), fin.height * point.v));
  }
  // The top edge, from the leading edge's apex to the hinge's: at the drawing's own apex the two
  // meet, and on a fin whose traced top chord is not zero this is the short edge between them.
  const topFore = finLeadingEdgeAt(fin, 1);
  const topAft = finHingeAt(dimensions, 1).x;
  for (let step = 1; step <= FIN_TOP_SAMPLES; step += 1) {
    const x = topFore + ((topAft - topFore) * step) / (FIN_TOP_SAMPLES + 1);
    points.push(seated(x, fin.height));
  }
  // Down the hinge, which is the rudder's forward edge: the two plates share this line exactly.
  points.push(finHingeAt(dimensions, 0.75));
  points.push(finHingeAt(dimensions, 0.5));
  points.push(finHingeAt(dimensions, 0.25));
  return points;
}

/**
 * The fin's outline in the airframe's x-y plane: the plate a fin's silhouette is extruded from.
 *
 * **A traced outline is a plate standing on the skin; a trapezium is one buried in the tail cone.**
 * On the tail-cone base (the Ranger's) the bottom edge is the straight line at `baseY`, which is the
 * *bottom* of the tail section, so the lower part of the plate is buried inside the fuselage — the
 * mesh this repository has drawn since the fin existed, and the differential pins it. A traced
 * outline (the Cub's, `L14`) is the drawing's own silhouette, so its bottom edge follows
 * `fuselageTopAt` from the hinge forward and **nothing is drawn through the hull**.
 */
export function finOutline(dimensions: AirframeDimensions): { x: number; y: number }[] {
  const { fin } = dimensions;
  if (fin.outline !== undefined) {
    return tracedFinOutline(dimensions);
  }
  const baseY = fin.baseY;
  const topY = baseY + fin.height;
  const leading = finLeadingEdgeAt(fin, 0);
  const leadingTop = finLeadingEdgeAt(fin, 1);
  const hinge = (v: number): number =>
    finHingeLine(fin, dimensions.rudder.chordFraction, v);
  // The tip's rounding has to fit inside the *fixed* part of the fin, not the whole
  // chord: the rudder owns the aft share.
  const corner = Math.min((leadingTop - hinge(1)) * 0.4, fin.height * 0.12);

  const filletRun = fin.rootChord * DORSAL_FILLET_RUN_TO_FIN_CHORD;
  const filletTopY =
    fuselageTopAt(dimensions, leading) + fin.height * DORSAL_FILLET_RISE_TO_FIN_HEIGHT;
  const filletRise = filletTopY - fuselageTopAt(dimensions, leading);

  const outline: { x: number; y: number }[] = [];
  // Bottom edge, aft to forward, along the line the tail cone rises above.
  outline.push({ x: hinge(0), y: baseY });
  outline.push({ x: leading + filletRun, y: baseY });
  // The dorsal fillet: a ridge that runs forward along the fuselage top and down
  // to it, instead of a fairing that dives under the surface. The part of the
  // outline below the fuselage top is buried inside the tail cone.
  for (const distance of [1, 0.85, 0.6, 0.35, 0.15, 0]) {
    const x = leading + filletRun * distance;
    outline.push({
      x,
      y: fuselageTopAt(dimensions, x) + filletRise * (1 - distance) ** 1.5,
    });
  }
  outline.push({ x: leadingTop, y: topY - corner });
  outline.push(...arcPoint(leadingTop - corner, topY - corner, corner, 0, 90, 3));
  outline.push(...arcPoint(hinge(1) + corner, topY - corner, corner, 90, 180, 3));
  outline.push({ x: hinge(0.8), y: baseY + fin.height * 0.8 });
  outline.push({ x: hinge(0.4), y: baseY + fin.height * 0.4 });
  return outline;
}

/** The fin: the plate its outline is extruded from. */
export function finGeometry(dimensions: AirframeDimensions): BufferGeometry {
  const { fin } = dimensions;
  // The plate's own bevel is the declared chamfer — `plateGeometry` insets it, so the outline (and
  // the silhouette measured against the drawing) does not move — clamped to what the plate's
  // thickness can give: a bevel wider than two fifths of it would leave no flat left.
  return plateGeometry(
    finOutline(dimensions),
    fin.thickness,
    Math.min(CHAMFER_WIDTH_M, fin.thickness * 0.4),
  );
}

/**
 * The rudder: the aft share of the fin, hinged on the straight line its own forward edge is drawn on.
 */
export function rudderOutline(dimensions: AirframeDimensions): { x: number; y: number }[] {
  const { fin } = dimensions;
  if (fin.outline !== undefined) {
    return tracedRudderOutline(dimensions);
  }
  const fraction = dimensions.rudder.chordFraction;
  const baseY = fin.baseY;
  const topY = baseY + fin.height;

  /** The hinge x at a height fraction, from the fin's own outline. */
  const hingeAt = (v: number): number => finHingeLine(fin, fraction, v);
  /** The rudder's trailing edge at a height fraction: the fin's own trailing edge. */
  const trailingAt = (v: number): number => finTrailingEdgeAt(fin, v);
  const corner = Math.min((hingeAt(1) - trailingAt(1)) * 0.4, fin.height * 0.12);

  const outline: { x: number; y: number }[] = [];
  outline.push({ x: hingeAt(0), y: baseY });
  outline.push({ x: trailingAt(0), y: baseY });
  for (const v of [0.33, 0.66]) {
    outline.push({ x: trailingAt(v), y: baseY + fin.height * v });
  }
  // Rounded aft-top corner, the top edge, then the rounded hinge-top corner.
  outline.push({ x: trailingAt(1), y: topY - corner });
  outline.push(...arcPoint(trailingAt(1) + corner, topY - corner, corner, 180, 90, 3));
  outline.push(...arcPoint(hingeAt(1) - corner, topY - corner, corner, 90, 0, 3));
  for (const v of [0.66, 0.33]) {
    outline.push({ x: hingeAt(v), y: baseY + fin.height * v });
  }
  return outline;
}

/**
 * The traced rudder's outline: the aft share of the measured silhouette.
 *
 * Its forward edge is the fin's own hinge line — the same two ends, so the two plates meet there with
 * no gap and no overlap — its bottom edge is the skin between the hinge's foot and the tailpost, and
 * its aft edge is the drawing's trailing edge. The top is the outline's own top chord, which on the
 * owner's three-view closes to nothing: the two plates meet at the fin's apex.
 */
function tracedRudderOutline(dimensions: AirframeDimensions): { x: number; y: number }[] {
  const { fin } = dimensions;
  const outline = fin.outline as FinOutline;
  const skin = (x: number): number => fuselageTopAt(dimensions, x);
  const seated = (x: number, depth: number): { x: number; y: number } => ({ x, y: skin(x) + depth });

  const points: { x: number; y: number }[] = [finHingeAt(dimensions, 0)];
  // The base: the skin from the hinge aft to the tailpost, sampled along it.
  const fore = finHingeAt(dimensions, 0).x;
  const aft = finTrailingEdgeAt(fin, 0);
  for (let step = 1; step <= FIN_BASE_SAMPLES; step += 1) {
    points.push(seated(fore + ((aft - fore) * step) / FIN_BASE_SAMPLES, 0));
  }
  // The trailing edge, station by station, from the tailpost up to the apex.
  for (const point of outline.trailingEdge) {
    if (point.v <= 0) {
      continue;
    }
    points.push(seated(finTrailingEdgeAt(fin, point.v), fin.height * point.v));
  }
  // The top chord back to the hinge's own top.
  const topAft = finTrailingEdgeAt(fin, 1);
  const topFore = finHingeAt(dimensions, 1).x;
  for (let step = 1; step <= FIN_TOP_SAMPLES; step += 1) {
    const x = topAft + ((topFore - topAft) * step) / (FIN_TOP_SAMPLES + 1);
    points.push(seated(x, fin.height));
  }
  // Down the hinge.
  points.push(finHingeAt(dimensions, 0.75));
  points.push(finHingeAt(dimensions, 0.5));
  points.push(finHingeAt(dimensions, 0.25));
  return points;
}

/** The rudder: the plate its outline is extruded from, in its own hinge frame. */
export function rudderGeometry(dimensions: AirframeDimensions): HingedGeometry {
  const { fin } = dimensions;
  const plate = plateGeometry(
    rudderOutline(dimensions),
    fin.thickness * 0.72,
    Math.min(CHAMFER_WIDTH_M, fin.thickness * 0.72 * 0.4),
  );
  const base = finHingeAt(dimensions, 0);
  const top = finHingeAt(dimensions, 1);
  const origin = new Vector3(base.x, base.y, 0);
  // The line the surface swings on: the two ends of its own forward edge. On a traced outline those
  // two points already carry the rise from the skin at the root to the skin plus the height at the
  // top, so the axis is the hinge itself; the buried trapezium keeps its own expression, unchanged.
  const axis =
    fin.outline !== undefined
      ? new Vector3(top.x - base.x, top.y - base.y, 0)
      : new Vector3(top.x - base.x, fin.height, 0);
  const orientation = new Quaternion().setFromUnitVectors(
    new Vector3(0, 1, 0),
    axis.clone().normalize(),
  );
  // Express the plate around its own hinge: subtract the hinge's base point, then
  // turn the raked hinge line onto the local +y axis, so a deflection is a
  // rotation about the hinge itself and not about a vertical through its root.
  plate.translate(-origin.x, -origin.y, -origin.z);
  plate.applyQuaternion(orientation.clone().invert());
  plate.computeBoundingBox();
  return { geometry: plate, origin, orientation };
}

/* -------------------------------------------------------------------------- */
/* The fuselage, the cabin and the lights                                      */
/* -------------------------------------------------------------------------- */
/**
 * The hull's cowl lip, chamfered: the one station step the airframe draws as a **face**, cut back to
 * a 45° bevel instead of ending in a corner.
 *
 * Which step is the lip is **derived from the hull's own rings**, not declared a second time here:
 * it is the pair of consecutive stations with the largest radial rise, which on both airframes is the
 * step out of the spinner's base onto the cowl — `FUSELAGE_STATIONS` t 0.067 → 0.072 on the Ranger and
 * the Cub's t 0.0443 → 0.04868, and both are more than twice any other rise in their table. A
 * declared index would be a second copy of the station table; a threshold on the rise would be a
 * number looking for a physical meaning.
 *
 * The cut, as `CHAMFER_WIDTH_M` in metres:
 *
 * - the annulus that is the cowl's forward face now ends at the aft ring **inset radially by the
 *   width**;
 * - a band runs from that inset ring, aft by the width, to the point the hull's own skin has there —
 *   the linear interpolation between the lip's ring and the next station, which is the surface the
 *   loft draws anyway;
 * - so the corner between the face and the cowl's outer skin is replaced by a 45° band. Nothing is
 *   added around the outside: a chamfer cuts the corner, it does not fill it.
 */
function chamferCowlLip(rings: readonly Vector3[][], width: number): Vector3[][] {
  if (rings.length < 4) {
    return rings.map((ring) => [...ring]);
  }
  const centres = rings.map((ring) => centroid(ring));
  const radii = rings.map((ring, index) => {
    const centre = centres[index] as Vector3;
    let total = 0;
    for (const point of ring) {
      total += Math.hypot(point.y - centre.y, point.z - centre.z);
    }
    return total / ring.length;
  });
  let lip = -1;
  let rise = 0;
  for (let index = 0; index + 2 < rings.length; index += 1) {
    const step = (radii[index + 1] as number) - (radii[index] as number);
    if (step > rise) {
      rise = step;
      lip = index;
    }
  }
  if (lip < 0 || !(rise > width)) {
    return rings.map((ring) => [...ring]);
  }
  const aft = rings[lip + 1] as Vector3[];
  const next = rings[lip + 2] as Vector3[];
  const centre = centres[lip + 1] as Vector3;
  const run = Math.abs((next[0] as Vector3).x - (aft[0] as Vector3).x);
  if (!(run > width)) {
    return rings.map((ring) => [...ring]);
  }
  const fraction = width / run;
  const inset = aft.map((point) => {
    const dy = point.y - centre.y;
    const dz = point.z - centre.z;
    const radius = Math.hypot(dy, dz);
    if (!(radius > width)) {
      return point.clone();
    }
    const scale = (radius - width) / radius;
    return new Vector3(point.x, centre.y + dy * scale, centre.z + dz * scale);
  });
  const band = aft.map((point, index) =>
    point.clone().lerp(next[index] as Vector3, fraction),
  );
  return [
    ...rings.slice(0, lip + 1).map((ring) => [...ring]),
    inset,
    band,
    ...rings.slice(lip + 2).map((ring) => [...ring]),
  ];
}

/**
 * The fuselage: a lofted body from the spinner to the rudder, in the airframe's own section family.
 *
 * The nose is a point at `noseX` (the spinner cone) and the tail is a flat cap at
 * `tailX`, so the model's own length is exactly the published `overallLength` —
 * the test measures that on the assembled group. The stations are the profile's: a rounded
 * EPO hull with slab sides and a blunt cowl face for the Ranger, a round cowling over a rounded
 * tube-and-fabric body for the Cub. One loft either way — the family differs, the builder does not.
 *
 * The cowl's lip is chamfered by `chamferCowlLip`; the panels' trailing edges are lands
 * (`sectionOutline`); everything else is the shape the profile declares.
 */
export function fuselageGeometry(dimensions: AirframeDimensions): BufferGeometry {
  const rings = dimensions.stations.map((station) => {
    const section = fuselageShapeAt(dimensions, station.t);
    const x = dimensions.noseX - station.t * dimensions.length;
    return fuselageRingPoints(section).map((point) => new Vector3(x, point.y, point.z));
  });

  // One loft through the whole family, closed at the spinner's rounded tip and at the
  // tail. The step from the spinner's base ring to the cowl's face is the forward face the
  // spinner sits in the middle of — blunt on the Ranger, round on the Cub.
  const positions = loftClosed(chamferCowlLip(rings, CHAMFER_WIDTH_M), true);

  // The body colour above the belt line, the underside colour below it, and a light spinner
  // ahead of the propeller disc. On a single-colour airframe the two tones are one colour.
  const tints = liveryTints(dimensions.profile.livery);
  return tinted(finish(positions), (x, y) =>
    x > dimensions.propeller.stationX - 0.001
      ? tints.spinner
      : y > 1e-9
        ? tints.body
        : tints.underside,
  );
}

/**
 * The greenhouse's base line at a station: the fuselage's own top there, or the one deck height.
 *
 * On the Ranger the two ends are the same number, so this is `cabin.deckY` exactly and its mesh does
 * not move. On the Super Cub the hull's top rises aft through the cabin, so the greenhouse's base
 * rises with it, the windshield's base stays on the hull, and the greenhouse's flanks are visible
 * from their own sill instead of being buried by a taller deck.
 */
export function cabinDeckAt(cabin: CabinDimensions, x: number): number {
  const samples = cabin.deckSamples;
  if (samples !== undefined) {
    return deckSampleAt(samples, x);
  }
  const run = cabin.frontX - cabin.rearX;
  if (run <= 0) {
    return cabin.deckY;
  }
  const t = Math.min(Math.max((cabin.frontX - x) / run, 0), 1);
  return cabin.deckFrontY + (cabin.deckRearY - cabin.deckFrontY) * t;
}

/**
 * The hull's own top line across the cabin, sampled where it bends.
 *
 * The station table is piecewise linear in `x` — each row is a straight run to the next — so
 * sampling it at its own rows inside the cabin, and at the cabin's two ends, is not an approximation
 * of `fuselageTopAt`: the interpolation `deckSampleAt` does between those samples *is* that line.
 * Nothing is smoothed and no curve is fitted to the hull.
 */
function cabinDeckSamples(frame: FuselageFrame, rearX: number, frontX: number): DeckSample[] {
  const stations = [frontX, rearX];
  for (const station of frame.stations) {
    const x = frame.noseX - station.t * frame.length;
    if (x < frontX && x > rearX) {
      stations.push(x);
    }
  }
  stations.sort((a, b) => b - a);
  const samples: DeckSample[] = [];
  for (const x of stations) {
    const previous = samples[samples.length - 1];
    if (previous !== undefined && Math.abs(previous.x - x) < 1e-12) {
      continue;
    }
    samples.push({ x, y: fuselageTopAt(frame, x) });
  }
  return samples;
}

/** A deck sampled across the cabin, read at one station: linear between its own points, clamped. */
function deckSampleAt(samples: readonly DeckSample[], x: number): number {
  const first = samples[0] as DeckSample;
  const last = samples[samples.length - 1] as DeckSample;
  if (x >= first.x) {
    return first.y;
  }
  if (x <= last.x) {
    return last.y;
  }
  for (let index = 0; index < samples.length - 1; index += 1) {
    const a = samples[index] as DeckSample;
    const b = samples[index + 1] as DeckSample;
    if (x <= a.x && x >= b.x) {
      const run = a.x - b.x;
      return run <= 0 ? b.y : a.y + ((b.y - a.y) * (a.x - x)) / run;
    }
  }
  return last.y;
}

/** The greenhouse's rise above its own station's deck: `roofY` minus `cabinDeckAt`. */
export function cabinRiseAt(cabin: CabinDimensions, x: number): number {
  return cabin.roofY - cabinDeckAt(cabin, x);
}

/** The glazing's lower edge at a station: the same share of that station's own rise. */
export function cabinSillAt(cabin: CabinDimensions, x: number): number {
  return cabinDeckAt(cabin, x) + cabinRiseAt(cabin, x) * cabin.sillToHeight;
}

/**
 * The greenhouse's half width at its own station: its front and rear, interpolated.
 *
 * A cabin of one width returns that width at every station, because its two ends are that number —
 * which is the Ranger's mesh, unchanged to the last vertex.
 */
export function cabinHalfWidthAt(cabin: CabinDimensions, x: number): number {
  const run = cabin.frontX - cabin.rearX;
  if (run <= 0) {
    return cabin.halfWidthFront;
  }
  const t = Math.min(Math.max((cabin.frontX - x) / run, 0), 1);
  return cabin.halfWidthFront + (cabin.halfWidthRear - cabin.halfWidthFront) * t;
}

/** One greenhouse section: a rounded rectangle from the deck up to a local top. */
function cabinSectionAt(
  cabin: CabinDimensions,
  x: number,
  top: number,
  bottom: number,
): FuselageSection {
  // The greenhouse is the cabin's own rounded rectangle: one radius at both the roof and the
  // deck, which is what keeps its flat roof and its flat-topped roof band. The hull's shoulder
  // and belly radii are the *fuselage's* family and would round the cabin's roof away.
  const halfWidth = cabinHalfWidthAt(cabin, x);
  // The corner radius is the cabin's own, scaled by how much narrower this station is than the
  // cabin's middle: on a greenhouse of one width the ratio is exactly 1, and its ring is the mesh it
  // has always been.
  const corner = cabin.halfWidth === 0 ? cabin.corner : cabin.corner * (halfWidth / cabin.halfWidth);
  return {
    halfWidth,
    top,
    bottom,
    shoulder: corner,
    corner,
  };
}

/**
 * The greenhouse's stations, front to rear, with the local top line: a low front edge
 * (the windshield's lower frame), the roof, the roof again, and a lower rear edge (the
 * rear window's slope).
 */
function cabinStations(cabin: CabinDimensions): { x: number; top: number; bottom: number }[] {
  /** A station on the cabin's base: its top is a share of the rise above its own deck. */
  const at = (x: number, riseShare: number): { x: number; top: number; bottom: number } => {
    const bottom = cabinDeckAt(cabin, x);
    return { x, top: bottom + (cabin.roofY - bottom) * riseShare, bottom };
  };
  return [
    // The windshield's base, one steep run up to the roof. Its front station sits **on the deck**
    // — a fiftieth of the rise, which is what keeps the ring from being degenerate — because the
    // greenhouse's base is now the hull's own top line: a 0.16 share here lifted the front edge
    // 9 mm above the hood and drew the cowl's top line with a step in it, which is the defect `L14`
    // removes (`PA18`'s hood is the drawing's line to the windshield's base).
    at(cabin.frontX, cabin.frontEdgeShare),
    { x: cabin.roofFrontX, top: cabin.roofY, bottom: cabinDeckAt(cabin, cabin.roofFrontX) },
    // The flat roof, shorter than the cabin's base.
    { x: cabin.roofRearX, top: cabin.roofY, bottom: cabinDeckAt(cabin, cabin.roofRearX) },
    // The rear transition: two gentler runs down to the deck.
    at(cabin.rearX + cabin.rearRun * 0.42, 0.52),
    at(cabin.rearX, 0.1),
  ];
}

/**
 * The greenhouse's own top line at a station, interpolated across `cabinStations` and clamped at
 * both ends of the cabin.
 *
 * The glazing and its frame take their heads from this, not from the front ramp's line extended
 * past its own top. That was the defect in the round where the side panes ran aft to the wing's
 * leading edge under the flat roof: the ramp's line, extrapolated past its own top, keeps climbing
 * instead of flattening, and it put the pane's head 0.1611 m above the CG against a 0.0999 m roof,
 * i.e. **0.0572 m above the cabin's own crown**, a pane floating out of the body and through the
 * wing (L21's round). The wing's leading edge is now the roof's front station, so the panes end
 * there and every head is on the ramp, below the crown; on the ramp itself this interpolates the
 * same line the ramp always had.
 */
function cabinTopAt(cabin: CabinDimensions, x: number): number {
  const stations = cabinStations(cabin);
  const front = stations[0] as { x: number; top: number };
  const rear = stations[stations.length - 1] as { x: number; top: number };
  if (x >= front.x) {
    return front.top;
  }
  if (x <= rear.x) {
    return rear.top;
  }
  for (let index = 0; index < stations.length - 1; index += 1) {
    const a = stations[index] as { x: number; top: number };
    const b = stations[index + 1] as { x: number; top: number };
    if (x <= a.x && x >= b.x) {
      const run = Math.max(1e-9, a.x - b.x);
      return a.top + ((b.top - a.top) * (a.x - x)) / run;
    }
  }
  return front.top;
}

/**
 * The cabin greenhouse: a **volume** that rises out of the fuselage's deck.
 *
 * The owner: "La cabina no tiene nada de profundidad, está pegada directamente al
 * fuselaje. Tiene que estar más alta que el fuselaje y tiene que juntarse con las
 * alas." So this is a closed lofted solid — its own base on the deck's section, its
 * own shoulders in the foam family's rounded rectangles, its own roof — and the saddle
 * and the wing stand on that roof. The roof band is dark as every photograph shows;
 * the pillars between the windows are the upper airframe's red, so the glazing can sit
 * *in* the sides rather than be painted on the hull.
 */
export function cabinGeometry(dimensions: AirframeDimensions): BufferGeometry {
  const { cabin } = dimensions;
  const rings = cabinStations(cabin).map(({ x, top, bottom }) => {
    const section = cabinSectionAt(cabin, x, top, bottom);
    return fuselageRingPoints(section).map((point) => new Vector3(x, point.y, point.z));
  });
  // The whole greenhouse is the body colour: "los pilares, el alero y el techo llevan el color
  // del fuselaje" — the dark belongs to the panes, not to the volume.
  const tints = liveryTints(dimensions.profile.livery);
  return tinted(finish(loftClosed(rings, true)), () => tints.body);
}

/**
 * The greenhouse's own right half-section at a station, from the crown's apex down to
 * `floor` and standing `scale` times the section's own radii proud of it.
 *
 * This is what makes the glazing *the section* rather than a rectangle laid over it: the
 * run comes from `fuselageRingPoints`, the function the greenhouse's volume is lofted
 * from, so the pane bends over the crown's shoulder — the chamfer the owner saw in body
 * red — and its flank edge lands on the sill the side windows' lower edge is declared at.
 * Scaling a point about the section's own centre is the same offset `fuselageStripeGeometry`
 * paints its band with, and it is affine in the station, so a pane lofted between two
 * stations is exactly the surface those stations stand on: proud of the skin at every x.
 */
function glazingHalfArc(
  cabin: CabinDimensions,
  x: number,
  scale: number,
  floor: number = cabinSillAt(cabin, x),
): { y: number; z: number }[] {
  const section = cabinSectionAt(cabin, x, cabinTopAt(cabin, x), cabinDeckAt(cabin, x));
  return glazingProfileHalf(section, floor).map((point) => scaledPoint(section, point, scale));
}

/** How many samples the belly's arc gets between the flank's turn-under and the sill. */
const GLAZING_BELLY_SAMPLES = 3;

/**
 * A section's right half from the crown's apex down to `floor`, sampled the same number of
 * times at every station.
 *
 * The crown, the shoulder and the flat flank are the section's **own** ring points, so the
 * pane passes exactly through the shape the greenhouse's volume is drawn with and cannot
 * chord across a corner of it. Only the belly below the flank is resampled: the sill is a
 * height, not a ring vertex, and it falls between two of them — and the number of ring
 * vertices above it changes from station to station. A loft between two arcs of different
 * lengths would twist, pairing a point on one side of the crown with one on the other, so
 * the belly is cut analytically: an arc point at the sill, and two between it and the
 * flank's turn-under. The analytic arc stands outside the loft's own chords, never inside
 * them, so the extra proudness always clears the skin.
 */
function glazingProfileHalf(
  section: FuselageSection,
  floor: number,
): { y: number; z: number }[] {
  const ring = fuselageRingPoints(section);
  const run = ring.slice(0, SECTION_RIGHT_SLAB_BOTTOM + 1);
  const { belly } = fuselageSectionRadii(section);
  const slabBottom = section.bottom + belly;
  const cut = Math.min(Math.max(floor, section.bottom), slabBottom);
  const reach =
    belly > 1e-12 ? Math.asin(Math.min(Math.max((slabBottom - cut) / belly, 0), 1)) : 0;
  for (let sample = 1; sample <= GLAZING_BELLY_SAMPLES; sample += 1) {
    const angle = (reach * sample) / GLAZING_BELLY_SAMPLES;
    run.push({
      y: slabBottom - belly * Math.sin(angle),
      z: section.halfWidth - belly + belly * Math.cos(angle),
    });
  }
  return run;
}

/**
 * The windshield's stations, front to rear: the ramp's own run, from the hood's top edge up
 * to the roof's front, inset by half a frame member at each end so the header and the front
 * pillar cap the pane's edges.
 */
function windshieldStations(cabin: CabinDimensions): number[] {
  const front = cabin.frontX - CANOPY_MEMBER_HALF_WIDTH_M;
  const rear = cabin.roofFrontX + CANOPY_MEMBER_HALF_WIDTH_M;
  const stations: number[] = [];
  for (let band = 0; band <= WINDSHIELD_BANDS; band += 1) {
    stations.push(front + ((rear - front) * band) / WINDSHIELD_BANDS);
  }
  return stations;
}

/**
 * The glazing: the greenhouse's **whole front face**, wrapped round its own section.
 *
 * The owner, with the free camera in his hand, saw the windshield as "a small rectangle".
 * It was one flat quad in the middle of the front ramp — from the ramp's base up to the
 * roof, inside ±`zInset` — so the ramp's chamfered corners and the tops of its flanks were
 * painted body red, and the glass read as a sticker on the nose of the cabin.
 *
 * The pane is now a grid lofted over the cabin's own sections (`cabinSectionAt` and
 * `fuselageRingPoints`, the functions the greenhouse's volume is built from): at every
 * station it runs from the sill on one flank, over the crown, down to the sill on the other.
 * That is the owner's requirement in his own terms — the *whole* front face, the full width
 * at every height including the corner chamfers, and onto part of each flank so the corner
 * reads as glass. One wraparound pane, divided into the windshield and the two side windows
 * by the frame's mullion, instead of a rectangle with red corners.
 *
 * Its lower edge is the cabin's declared `sillY` — the glazing's lower edge, which the side
 * window's flat pane used to draw — and its head is the greenhouse's own top line
 * (`cabinTopAt`), so no pane can climb out of the crown the way the round of L21's ramp
 * extension did.
 */
export function canopyGeometry(dimensions: AirframeDimensions): BufferGeometry {
  const { cabin } = dimensions;
  const inside = new Vector3(cabin.stationX, cabin.deckY + cabin.height / 2, 0);
  const positions: number[] = [];
  const stations = windshieldStations(cabin);
  // One arc per station, left flank to right flank: the right half's mirror, then the right
  // half itself, so the two sides are symmetric to the last bit.
  const arcs = stations.map((x) => {
    const half = glazingHalfArc(cabin, x, SECTION_PROUD_FACTOR);
    const left = half
      .slice(1)
      .reverse()
      .map((point) => ({ y: point.y, z: -point.z }));
    return [...left, ...half].map((point) => new Vector3(x, point.y, point.z));
  });
  for (let index = 0; index < arcs.length - 1; index += 1) {
    const current = arcs[index] as Vector3[];
    const next = arcs[index + 1] as Vector3[];
    for (let point = 0; point < current.length - 1; point += 1) {
      pushQuad(
        positions,
        current[point] as Vector3,
        next[point] as Vector3,
        next[point + 1] as Vector3,
        current[point + 1] as Vector3,
        inside,
      );
    }
  }
  return finish(positions);
}

/**
 * The greenhouse's dark frame: the pillars between the panes, the sill trim and the header.
 *
 * Every member used to be a flat vertical strip at z = ±(halfWidth + 1.2 mm) reaching from
 * the sill up to the crown's own height, which worked only while the panes were flat planes
 * at the same z. Now that the glazing follows the greenhouse's section, a flat strip would
 * stand off it by up to a centimetre at the sill and 25 mm at its head — a blade in the air
 * beside the shoulder. So a member is a **stave of the pane's own arc**: the same section,
 * standing `CANOPY_FRAME_PROUD_FACTOR` instead of `SECTION_PROUD_FACTOR`, from the sill up to
 * the crown's edge. That is what an A-pillar is on the real cabin, and the sill trim runs
 * along the glazing's lower edge for the same reason.
 */
export function canopyFrameGeometry(dimensions: AirframeDimensions): BufferGeometry {
  const { cabin, wing } = dimensions;
  const inside = new Vector3(cabin.stationX, cabin.deckY + cabin.height / 2, 0);
  const positions: number[] = [];
  const quad = (a: Vector3, b: Vector3, c: Vector3, d: Vector3): void => {
    pushQuad(positions, a, b, c, d, inside);
  };
  const halfMember = CANOPY_MEMBER_HALF_WIDTH_M;
  const paneFront = cabin.frontX - 0.005;
  const paneRear = Math.max(wing.leadingEdgeX + 0.004, cabin.rearX);
  const mullionX = (paneFront + paneRear) / 2;

  /**
   * A member across the glass: the pane's own arc, from the crown's edge down the flank to
   * the sill, as a narrow band in x. Both ends of every member land on the pane, so nothing
   * is buried in it and nothing hangs off it.
   */
  const pillar = (x: number): void => {
    for (const side of [1, -1] as const) {
      const forward = glazingHalfArc(cabin, x + halfMember, CANOPY_FRAME_PROUD_FACTOR).slice(
        SECTION_ROOF_RIGHT,
      );
      const aft = glazingHalfArc(cabin, x - halfMember, CANOPY_FRAME_PROUD_FACTOR).slice(
        SECTION_ROOF_RIGHT,
      );
      const points = Math.min(forward.length, aft.length);
      for (let index = 0; index < points - 1; index += 1) {
        const a = forward[index] as { y: number; z: number };
        const b = forward[index + 1] as { y: number; z: number };
        const c = aft[index + 1] as { y: number; z: number };
        const d = aft[index] as { y: number; z: number };
        quad(
          new Vector3(x + halfMember, a.y, side * a.z),
          new Vector3(x + halfMember, b.y, side * b.z),
          new Vector3(x - halfMember, c.y, side * c.z),
          new Vector3(x - halfMember, d.y, side * d.z),
        );
      }
    }
  };

  // The A-pillar at the front of the side window, the mullion between the two, and the rear
  // post — the same three stations the windows have always been divided at.
  pillar(paneRear - halfMember);
  pillar(mullionX);
  pillar(paneFront);

  // The sill trim: a two-millimetre band along the glazing's own lower edge, on each side,
  // from the rear post to the front one. It follows the section because the glass does.
  const stations = windshieldStations(cabin);
  const sillEdge = (x: number, drop: number): { y: number; z: number } => {
    const arc = glazingHalfArc(cabin, x, CANOPY_FRAME_PROUD_FACTOR, cabinSillAt(cabin, x) - drop);
    return arc[arc.length - 1] as { y: number; z: number };
  };
  for (const side of [1, -1] as const) {
    for (let index = 0; index < stations.length - 1; index += 1) {
      const front = stations[index] as number;
      const rear = stations[index + 1] as number;
      const a = sillEdge(front, 0);
      const b = sillEdge(front, 0.002);
      const c = sillEdge(rear, 0.002);
      const d = sillEdge(rear, 0);
      quad(
        new Vector3(front, a.y, side * a.z),
        new Vector3(front, b.y, side * b.z),
        new Vector3(rear, c.y, side * c.z),
        new Vector3(rear, d.y, side * d.z),
      );
    }
  }

  // The header along the roof's front edge, where the windshield meets the roof: from the
  // pane's own crown up onto the roof's skin, so it caps the glass instead of hovering over it.
  const zRail = cabin.roofHalfWidth + 0.0012;
  const railFront = stations[stations.length - 1] as number;
  const railRear = cabin.roofFrontX - halfMember;
  const crown = glazingHalfArc(cabin, railFront, SECTION_PROUD_FACTOR)[0] as {
    y: number;
    z: number;
  };
  quad(
    new Vector3(railFront, crown.y, zRail),
    new Vector3(railRear, cabin.roofY + 0.0012, zRail),
    new Vector3(railRear, cabin.roofY + 0.0012, -zRail),
    new Vector3(railFront, crown.y, -zRail),
  );
  return finish(positions);
}

/**
 * The dark blue accent stripe along the fuselage side.
 *
 * `Lateral.jpg` and `Morro.jpg` put a thin navy band along the belt line, under the
 * red and over the white. With the section now a rounded rectangle the band lies on a
 * **flat** slab side, which is why it reads as a painted stripe and not as a smear
 * round a tube. It straddles the belt line so no white seam shows between the red and
 * the blue.
 */
export function fuselageStripeGeometry(dimensions: AirframeDimensions): BufferGeometry {
  const stations = [0.12, 0.2, 0.28, 0.36, 0.44, 0.52, 0.6, 0.68, 0.76, 0.84, 0.91, 0.97];
  const from = -0.004;
  const to = 0.009;
  const parts: BufferGeometry[] = [];
  for (const side of [1, -1] as const) {
    const rings = stations.map((t) => {
      const x = dimensions.noseX - t * dimensions.length;
      const section = fuselageShapeAt(dimensions, t);
      const { shoulder, belly } = fuselageSectionRadii(section);
      const slab = section.halfWidth * SECTION_PROUD_FACTOR;
      // The band lies on the *flat* side the section still has between its two arcs, so a
      // station whose shoulder or belly has eaten into the belt line cannot leave the stripe
      // hanging off the skin: the band is clamped to the slab it is painted on.
      const low = Math.max(from, section.bottom + belly);
      const high = Math.min(to, section.top - shoulder);
      return [
        new Vector3(x, low, side * slab),
        new Vector3(x, Math.max(high, low), side * slab),
      ];
    });
    const positions: number[] = [];
    for (let index = 0; index < rings.length - 1; index += 1) {
      const current = rings[index] as Vector3[];
      const next = rings[index + 1] as Vector3[];
      pushQuad(
        positions,
        current[0] as Vector3,
        next[0] as Vector3,
        next[1] as Vector3,
        current[1] as Vector3,
        new Vector3(
          ((current[0] as Vector3).x + (next[0] as Vector3).x) / 2,
          0,
          0,
        ),
      );
    }
    parts.push(finish(positions));
  }
  return mergePositions(parts);
}

/** A navigation light's lens: a small sphere, shared by all three lights. */
export function navLightGeometry(radius: number): BufferGeometry {
  const geometry = new SphereGeometry(radius, 12, 8);
  geometry.computeBoundingBox();
  return geometry;
}

/* -------------------------------------------------------------------------- */
/* Wheels and gear                                                             */
/* -------------------------------------------------------------------------- */

/**
 * One tyre: a pneumatic profile revolved about the axle (local +z), at a radius and half width.
 *
 * The shoulder is rounded and the tread is that radius, because the tyre the owner flies is the
 * oversized pneumatic one, not the stock foam wheel — and because a test measures the model's
 * lowest point against the radius the airframe declares. Taking the two sizes as arguments is what
 * lets the main balloon tyre and the taildragger's small tail wheel be the same tyre geometry
 * family, from the same builders, at the sizes their own data gives.
 *
 * **The sidewall carries no relief of its own, and that is deliberate.** A bead ring was tried and is
 * gone. Two things were wrong with it, and both are measured rather than argued: a torus is already
 * built round the +z axis, which *is* the axle here, and the old code rotated it by a quarter turn
 * before placing it — so the ring stood *across* the tyre instead of lying in its sidewall, and the
 * wheel's assemblies reached **±0.0328 m** along the axle where the tyre itself is 0.0126 m half
 * wide: a hoop 20 mm out of each side, and 57 mm on the Cub's 0.0794 m balloon tyre. Laid flat it
 * would have been invisible as well, because its outer radius, 0.925 of the tread, sits inside the
 * 0.97 the profile puts the sidewall at. A detail that reads as a stray hoop and never as moulded
 * rubber is cost and confusion, not fidelity, so the tyre is exactly one lathe of this profile and
 * nothing else — and a test counts its vertices against what that lathe gives.
 */
function tyreGeometry(radius: number, halfWidth: number): BufferGeometry {
  const profile = [
    new Vector2(radius * WHEEL_HUB_RADIUS_TO_RADIUS, -halfWidth),
    new Vector2(radius * 0.86, -halfWidth),
    new Vector2(radius * 0.97, -halfWidth * 0.55),
    new Vector2(radius, 0),
    new Vector2(radius * 0.97, halfWidth * 0.55),
    new Vector2(radius * 0.86, halfWidth),
    new Vector2(radius * WHEEL_HUB_RADIUS_TO_RADIUS, halfWidth),
  ];
  const tyre = new LatheGeometry(profile, WHEEL_SEGMENTS);
  // A lathe is built about +y; the axle is along +z (to the right).
  tyre.rotateX(Math.PI / 2);
  return tyre;
}

/** The mains' balloon tyre, at the radius and width the gear's main station declares. */
export function wheelGeometry(gear: GearDimensions): BufferGeometry {
  return tyreGeometry(gear.wheelRadius, gear.wheelWidth / 2);
}

/**
 * The third station's tyre: the tail wheel's own small one, or a tricycle's nose wheel.
 *
 * On a tricycle this is the same size as the mains, and on the PA-18 it is 0.020 m against their
 * 0.0794 m, so it is built from the gear's own third radius rather than borrowing the mains'.
 */
export function thirdWheelGeometry(gear: GearDimensions): BufferGeometry {
  return tyreGeometry(gear.thirdWheelRadius, gear.thirdWheelWidth / 2);
}

/** The hub that shows through the tyre: the wheel's visible centre, at a radius and width. */
function hubGeometry(radius: number, width: number): BufferGeometry {
  const geometry = new CylinderGeometry(
    radius * WHEEL_HUB_RADIUS_TO_RADIUS,
    radius * WHEEL_HUB_RADIUS_TO_RADIUS,
    width * 1.04,
    16,
    1,
  );
  geometry.rotateX(Math.PI / 2);

  // The hub's bolts: small studs on both faces, the detail that makes a wheel read
  // as a wheel at a distance.
  const bolts: BufferGeometry[] = [];
  for (let index = 0; index < 5; index += 1) {
    const angle = (2 * Math.PI * index) / 5;
    const across = radius * 0.3;
    for (const side of [1, -1]) {
      const stud = new CylinderGeometry(
        radius * 0.055,
        radius * 0.055,
        width * 0.1,
        6,
        1,
      );
      stud.rotateX(Math.PI / 2);
      stud.translate(
        Math.cos(angle) * across,
        Math.sin(angle) * across,
        side * ((width * 1.04) / 2),
      );
      bolts.push(stud);
    }
  }
  return mergePositions([geometry, ...bolts]);
}

/** The mains' hub, sized from the gear's main tyre. */
export function wheelHubGeometry(gear: GearDimensions): BufferGeometry {
  return hubGeometry(gear.wheelRadius, gear.wheelWidth);
}

/** The third station's hub, sized from that wheel's own tyre. */
export function thirdWheelHubGeometry(gear: GearDimensions): BufferGeometry {
  return hubGeometry(gear.thirdWheelRadius, gear.thirdWheelWidth);
}

/**
 * A flat strut from `from` to `to`: a rectangular section, the wide side fore-and-aft.
 *
 * A strut on this aeroplane is a streamline: wide in the chordwise direction and thin
 * across, never a rod, and never the other way round — a strut framed the wrong way is
 * a 9 mm-thick blade hanging under the wing.
 */
function flatStrut(
  from: Vector3,
  to: Vector3,
  halfWidth: number,
  halfThickness: number,
): BufferGeometry {
  const axis = new Vector3().subVectors(to, from);
  const direction = axis.clone().normalize();
  const hint = Math.abs(direction.x) > 0.9 ? new Vector3(0, 0, 1) : new Vector3(1, 0, 0);
  const wide = new Vector3()
    .copy(hint)
    .addScaledVector(direction, -hint.dot(direction))
    .normalize()
    .multiplyScalar(halfWidth);
  const thick = new Vector3().crossVectors(direction, wide).normalize().multiplyScalar(halfThickness);
  const corners: Vector3[] = [];
  for (const base of [from, to]) {
    corners.push(
      base.clone().add(wide).add(thick),
      base.clone().sub(wide).add(thick),
      base.clone().sub(wide).sub(thick),
      base.clone().add(wide).sub(thick),
    );
  }
  return hullGeometry(corners);
}

/** A cylinder from `from` to `to`: the axles and the nose leg's shaft. */
function strut(from: Vector3, to: Vector3, radius: number): BufferGeometry {
  const direction = new Vector3().subVectors(to, from);
  const length = direction.length();
  const geometry = new CylinderGeometry(radius, radius, length, 10, 1);
  geometry.translate(0, length / 2, 0);
  geometry.applyQuaternion(
    new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), direction.clone().normalize()),
  );
  geometry.translate(from.x, from.y, from.z);
  return geometry;
}

/**
 * The two main legs, in the airframe's axes: a flat CNC leg each, plus the axle
 * stub that shows through the hub. Merged into one geometry, because the two legs
 * are the repetition S5 is about.
 */
export function mainGearGeometry(dimensions: AirframeDimensions): BufferGeometry {
  const { gear, fuselageHeight, fuselageWidth } = dimensions;
  const parts: BufferGeometry[] = [];
  // The legs rake forward and outward down to their axles, as the side view and the
  // underside view both show: the attachment is aft of the axle and inboard of it.
  const rake = dimensions.wing.rootChord * MAIN_LEG_RAKE_TO_ROOT_CHORD;
  for (const side of [-1, 1] as const) {
    const top = new Vector3(
      gear.mainStationX - rake,
      -fuselageHeight * 0.18,
      side * fuselageWidth * 0.4,
    );
    const axle = new Vector3(
      gear.mainStationX,
      gear.axleY,
      side * (gear.halfTrack - gear.wheelWidth * 0.35),
    );
    parts.push(flatStrut(top, axle, GEAR_LEG_HALF_WIDTH_M, GEAR_LEG_HALF_THICKNESS_M));
    parts.push(
      strut(
        axle,
        new Vector3(
          gear.mainStationX,
          gear.axleY,
          side * (gear.halfTrack + gear.wheelWidth * AXLE_STUB_OVERSHOOT_TO_WHEEL_WIDTH),
        ),
        GEAR_LEG_RADIUS_M * 0.8,
      ),
    );
    // The fittings the owner asked for: a collar where the leg meets the belly, one
    // at the axle end, and one round the axle itself.
    const direction = new Vector3().subVectors(axle, top).normalize();
    parts.push(
      strut(
        top.clone().addScaledVector(direction, -0.002),
        top.clone().addScaledVector(direction, 0.008),
        GEAR_LEG_RADIUS_M * 1.9,
      ),
    );
    parts.push(
      strut(
        axle.clone().addScaledVector(direction, -0.01),
        axle.clone().addScaledVector(direction, -0.001),
        GEAR_LEG_RADIUS_M * 1.7,
      ),
    );
    parts.push(
      strut(
        new Vector3(gear.mainStationX, gear.axleY, side * (gear.halfTrack - gear.wheelWidth * 0.5)),
        new Vector3(gear.mainStationX, gear.axleY, side * (gear.halfTrack - gear.wheelWidth * 0.2)),
        GEAR_LEG_RADIUS_M * 1.6,
      ),
    );
  }
  return mergePositions(parts);
}

/**
 * The nose leg: the real model's spring-cushioned steerable leg, in its own frame
 * (the origin is the steering axis at the third station, so the assembly can turn
 * about y without moving).
 *
 * A shaft, a visible coil spring, a fork that straddles the tyre and the axle. It
 * is deliberately *not* merged with the main legs: it steers, so it has to be its
 * own part. Every size here is the **third station's own** — the nose wheel's radius,
 * width and axle drop — so a tricycle's leg is the size its data declares and a
 * taildragger never reaches for this builder through a borrowed nose arm.
 */
export function noseLegGeometry(dimensions: AirframeDimensions): BufferGeometry {
  const { gear, fuselageHeight } = dimensions;
  const radius = gear.thirdWheelRadius;
  const coilRadius = radius * NOSE_SPRING_RADIUS_TO_WHEEL_RADIUS;
  const wireRadius = radius * NOSE_SPRING_WIRE_TO_WHEEL_RADIUS;
  const forkThickness = radius * NOSE_FORK_THICKNESS_TO_WHEEL_RADIUS;

  // The nose leg is long and rakes forward: its attachment is aft of the axle, which
  // stays on the contact point the core derives.
  const rake = dimensions.wing.rootChord * NOSE_LEG_RAKE_TO_ROOT_CHORD;
  const top = new Vector3(-rake, -fuselageHeight * 0.12, 0);
  const springTop = new Vector3(-rake * 0.75, -fuselageHeight * 0.28, 0);
  const springBottom = new Vector3(-rake * 0.2, gear.thirdAxleY + radius * 1.4, 0);
  const axle = new Vector3(0, gear.thirdAxleY, 0);

  const parts: BufferGeometry[] = [
    strut(top, new Vector3(-rake * 0.75, springTop.y + wireRadius * 2, 0), GEAR_LEG_RADIUS_M),
    flatStrut(
      new Vector3(-rake * 0.15, springBottom.y - wireRadius * 2, 0),
      new Vector3(0, axle.y + radius * 1.1, 0),
      GEAR_LEG_HALF_WIDTH_M,
      GEAR_LEG_HALF_THICKNESS_M,
    ),
  ];

  // The coil: stacked rings, which is what a spring looks like at this size.
  const span = springTop.y - springBottom.y;
  for (let ring = 0; ring < NOSE_SPRING_RINGS; ring += 1) {
    const y =
      springTop.y - (span * (ring + 0.5)) / NOSE_SPRING_RINGS;
    const torus = new TorusGeometry(coilRadius, wireRadius, 4, 12);
    torus.rotateX(Math.PI / 2);
    torus.translate(-rake * (0.75 - 0.55 * ((ring + 0.5) / NOSE_SPRING_RINGS)), y, 0);
    parts.push(torus);
  }

  // The fork: two plates straddling the tyre, and the axle through it.
  const halfSpace = gear.thirdWheelWidth / 2 + forkThickness;
  for (const side of [-1, 1] as const) {
    parts.push(
      flatStrut(
        new Vector3(0, axle.y + radius * 0.5, side * gear.thirdWheelWidth * 0.25),
        new Vector3(0, axle.y, side * halfSpace),
        forkThickness,
        GEAR_LEG_HALF_THICKNESS_M,
      ),
    );
  }
  parts.push(
    strut(
      new Vector3(0, axle.y, -halfSpace - forkThickness),
      new Vector3(0, axle.y, halfSpace + forkThickness),
      GEAR_LEG_RADIUS_M * 0.7,
    ),
  );

  // The fittings: a collar at the trunnion, one under the coil, and the steering arm
  // the pull-pull from the rudder servo drives — visible on the real model's leg.
  parts.push(
    strut(
      new Vector3(top.x, top.y, 0),
      new Vector3(top.x - 0.004, top.y - 0.012, 0),
      GEAR_LEG_RADIUS_M * 1.9,
    ),
  );
  parts.push(
    strut(
      new Vector3(-rake * 0.2, springBottom.y + 0.004, 0),
      new Vector3(-rake * 0.15, springBottom.y - 0.006, 0),
      GEAR_LEG_RADIUS_M * 1.7,
    ),
  );
  parts.push(
    flatStrut(
      new Vector3(-rake * 0.1, axle.y + radius * 1.15, 0),
      new Vector3(0.026, axle.y + radius * 1.25, radius * 0.5),
      0.004,
      0.0022,
    ),
  );
  parts.push(
    strut(
      new Vector3(0.026, axle.y + radius * 1.25, radius * 0.5),
      new Vector3(0.026, axle.y + radius * 1.25, radius * 0.5),
      0.0035,
    ),
  );

  return mergePositions(parts);
}

/**
 * The tail leg: the short steerable leg the layout puts behind the CG.
 *
 * A small wheel on a short fork under one strut, in its own frame (the origin is the steering axis
 * at the third station, so the assembly turns about y without moving) — the same visual language as
 * the nose leg, at the third station's own small tyre, so it is the tail wheel's size and not the
 * mains'. There is no coil spring: the PA-18's tail wheel is a plain fork on a CNC bracket, and the
 * shorter strut and fork are what make it read as the smaller wheel it is.
 */
export function tailLegGeometry(dimensions: AirframeDimensions): BufferGeometry {
  const { gear, fuselageHeight } = dimensions;
  const radius = gear.thirdWheelRadius;
  const halfWidth = gear.thirdWheelWidth / 2;
  const forkThickness = radius * NOSE_FORK_THICKNESS_TO_WHEEL_RADIUS;

  // The tail leg rakes the other way from the nose leg: its trunnion is ahead of the axle, so the
  // strut runs down and back to the wheel that the pedal steers.
  const rake = dimensions.wing.rootChord * TAIL_LEG_RAKE_TO_ROOT_CHORD;
  const top = new Vector3(rake, -fuselageHeight * 0.12, 0);
  const crown = new Vector3(0, gear.thirdAxleY + radius * 1.4, 0);
  const axle = new Vector3(0, gear.thirdAxleY, 0);
  const direction = new Vector3().subVectors(crown, top).normalize();

  const parts: BufferGeometry[] = [strut(top, crown, GEAR_LEG_RADIUS_M)];

  // The fork: two plates straddling the tyre, and the axle through it.
  const halfSpace = halfWidth + forkThickness;
  for (const side of [-1, 1] as const) {
    parts.push(
      flatStrut(
        new Vector3(0, axle.y + radius * 0.5, side * halfWidth * 0.25),
        new Vector3(0, axle.y, side * halfSpace),
        forkThickness,
        GEAR_LEG_HALF_THICKNESS_M,
      ),
    );
  }
  parts.push(
    strut(
      new Vector3(0, axle.y, -halfSpace - forkThickness),
      new Vector3(0, axle.y, halfSpace + forkThickness),
      GEAR_LEG_RADIUS_M * 0.7,
    ),
  );

  // The fittings: a collar where the leg meets the tail cone and one at the fork's crown, the same
  // family the main legs and the nose leg carry.
  parts.push(
    strut(
      top.clone().addScaledVector(direction, -0.002),
      top.clone().addScaledVector(direction, 0.008),
      GEAR_LEG_RADIUS_M * 1.9,
    ),
  );
  parts.push(
    strut(
      crown.clone().addScaledVector(direction, -0.008),
      crown.clone().addScaledVector(direction, 0.001),
      GEAR_LEG_RADIUS_M * 1.7,
    ),
  );
  // The steering arm the pull-pull from the rudder servo drives, as the nose leg has.
  parts.push(
    flatStrut(
      new Vector3(0, axle.y + radius * 1.15, 0),
      new Vector3(-0.018, axle.y + radius * 1.25, radius * 0.5),
      0.0032,
      0.0018,
    ),
  );

  return mergePositions(parts);
}

/**
 * The third leg: the nose leg on a tricycle, the tail leg on a taildragger.
 *
 * One name for the wheel the layout puts at the third station, so the model that mounts it — it
 * steers, so it is its own part — does not have to re-derive a layout rule here.
 */
export function thirdLegGeometry(dimensions: AirframeDimensions): BufferGeometry {
  return dimensions.gear.thirdStationId === 'tail'
    ? tailLegGeometry(dimensions)
    : noseLegGeometry(dimensions);
}

/**
 * The whole gear as one object: the two main legs plus the third leg moved to its
 * station. The model mounts the third leg separately (it steers), so this exists for
 * the geometry test, which measures the three legs as one airframe part.
 */
export function gearLegGeometry(dimensions: AirframeDimensions): BufferGeometry {
  const third = thirdLegGeometry(dimensions);
  third.translate(dimensions.gear.thirdStationX, 0, 0);
  return mergePositions([mainGearGeometry(dimensions), third]);
}

/**
 * The wing struts: the plastic V-braces of a high-wing trainer, from the lower
 * fuselage to mid-span, merged into one part.
 */
export function wingStrutGeometry(dimensions: AirframeDimensions): BufferGeometry {
  const parts: BufferGeometry[] = [];
  for (const strut of dimensions.struts) {
    const root = new Vector3(strut.root.x, strut.root.y, strut.root.z);
    const tip = new Vector3(strut.tip.x, strut.tip.y, strut.tip.z);
    parts.push(flatStrut(root, tip, WING_STRUT_HALF_WIDTH_M, WING_STRUT_HALF_THICKNESS_M));
    // Fittings: a shoe where the brace meets the wing's underside, and one where it
    // meets the fuselage's side.
    const direction = new Vector3().subVectors(tip, root).normalize();
    for (const end of [tip, root]) {
      const inward = end === tip ? -1 : 1;
      parts.push(
        flatStrut(
          end.clone().addScaledVector(direction, inward * 0.001),
          end.clone().addScaledVector(direction, inward * 0.011),
          WING_STRUT_HALF_WIDTH_M * 1.7,
          WING_STRUT_HALF_THICKNESS_M * 2.1,
        ),
      );
    }
  }
  return mergePositions(parts);
}

/* -------------------------------------------------------------------------- */
/* The painted markings and the finished detail                                  */
/* -------------------------------------------------------------------------- */

/** A point on a lifting surface's skin at a chordwise fraction and a span station. */
function panelSurfacePoint(
  panel: PanelDimensions,
  z: number,
  u: number,
  surface: 1 | -1,
  dihedral: boolean,
  proud: number,
): Vector3 {
  // The station is the *magnitude* of z; the sign is only the side of the aircraft.
  // Passing a signed station into the planform extrapolated the taper past the root
  // and pushed the left wing's checkers off its trailing edge — the misplaced sticker.
  const station = Math.abs(z);
  const planform = panelPlanformAt(panel, station);
  const thickness = panelThicknessAt(panel, station);
  const midPlane = dihedral ? wingMidPlaneY(station, panel.midPlaneY) : panel.midPlaneY;
  return new Vector3(
    planform.leadingX - u * planform.chord,
    midPlane + surface * (airfoilHalfThicknessOnSkin(u, thickness) + proud),
    z,
  );
}

/** A rounded rectangle in a plane, counter-clockwise: x fore-and-aft, y lateral. */
function roundedRectangle(
  halfLength: number,
  halfWidth: number,
  corner: number,
): { x: number; y: number }[] {
  const radius = Math.min(corner, halfLength * 0.9, halfWidth * 0.9);
  const points: { x: number; y: number }[] = [];
  const corners = [
    { cx: halfLength - radius, cy: halfWidth - radius, from: 0 },
    { cx: -(halfLength - radius), cy: halfWidth - radius, from: 90 },
    { cx: -(halfLength - radius), cy: -(halfWidth - radius), from: 180 },
    { cx: halfLength - radius, cy: -(halfWidth - radius), from: 270 },
  ];
  for (const entry of corners) {
    for (let step = 0; step <= 2; step += 1) {
      const angle = ((entry.from + step * 30) * Math.PI) / 180;
      points.push({
        x: entry.cx + radius * Math.cos(angle),
        y: entry.cy + radius * Math.sin(angle),
      });
    }
  }
  return points;
}

/**
 * The wingtip checker block's grid at one tip: where it starts, how wide it is, and how it is
 * cut into cells.
 *
 * The owner's two statements are the rule: the stickers "run to the front of the wing … and
 * not over the ailerons". So the block's chordwise extent is **the wing's own fixed chord**,
 * from the leading edge (u = 0) aft to the aileron's hinge — `controlSurfaceChordM.aileron`,
 * the data file's own chord, over the local panel chord (`panelChordAt`), which is the hinge
 * fraction the aileron geometry itself is built from. Nothing is hand-tuned: move the
 * aileron's chord in the data file and the stickers stop where the hinge does.
 *
 * The cells then follow the block's **real proportions**, which is what the counts are for:
 * the block is `fixedChord` deep and `CHECKER_SPAN_TO_TIP_CHORD × tipChord` wide, so the four
 * spanwise columns the photographs show need `round(columns × depth / width)` chordwise rows
 * — five on the Ranger's 0.132 m over 0.103 m, i.e. 26 × 26 mm cells — instead of the two
 * rows of 56 × 26 mm slivers that the old aft-of-the-aileron block was cut into.
 */
export interface CheckerGrid {
  /** The inboard end of the spanwise block, metres from the centreline. */
  readonly innerZ: number;
  /** The block's span, tipwards of `innerZ`. */
  readonly span: number;
  readonly rows: number;
  readonly columns: number;
  /** The chord fraction the block covers at a station, measured from the leading edge. */
  readonly chordFractionAt: (absZ: number) => number;
}

/** The wingtip checker block's grid, derived from the aileron's own chord. */
export function wingTipCheckerGrid(dimensions: AirframeDimensions): CheckerGrid {
  const wing = dimensions.wing;
  const span = wing.tipChord * CHECKER_SPAN_TO_TIP_CHORD;
  const innerZ = wing.span / 2 - span;
  const depth = dimensions.aileron.fixedChord;
  return {
    innerZ,
    span,
    // At least two rows, so a shorter aileron cannot turn the block into one band.
    rows: Math.max(2, Math.round((CHECKER_COLUMNS * depth) / span)),
    columns: CHECKER_COLUMNS,
    chordFractionAt: (absZ: number): number =>
      Math.min(1, depth / panelChordAt(wing, absZ)),
  };
}

/**
 * The wingtip checker block, in geometry.
 *
 * This is the most identifiable marking the Ranger carries: a black-and-white
 * checkerboard on both tips, upper and lower surface (`Tres cuartos - superior.jpg`,
 * `Tren de aterrizaje-Vista inferior.jpg`). It is cut into a grid of small quads laid
 * on the wing's own skin, each cell a flat colour, so its squares do not depend on the livery
 * atlas' resolution and cannot be smeared by a bilinear sample. The grid's chordwise limits are the
 * aileron's hinge, derived in `wingTipCheckerGrid`, so no sticker reaches the moving
 * surface.
 */
export function wingTipCheckersGeometry(dimensions: AirframeDimensions): BufferGeometry {
  // The marking set is the profile's. A single-colour airframe carries no checker block, and the
  // honest way to say that is to emit no geometry at all rather than a block painted body-colour:
  // the part exists for every airframe, and on one that declares no checkers it is empty.
  if (!dimensions.profile.markings.wingTipCheckers) {
    return finish([]);
  }
  const wing = dimensions.wing;
  const grid = wingTipCheckerGrid(dimensions);
  const dark = new Color(dimensions.profile.livery.checkerDark);
  const light = new Color(dimensions.profile.livery.checkerLight);
  const positions: number[] = [];
  const colours: number[] = [];

  for (const side of [1, -1] as const) {
    for (const surface of [1, -1] as const) {
      for (let row = 0; row < grid.rows; row += 1) {
        for (let column = 0; column < grid.columns; column += 1) {
          const z0 = side * (grid.innerZ + (grid.span * column) / grid.columns);
          const z1 = side * (grid.innerZ + (grid.span * (column + 1)) / grid.columns);
          // The hinge fraction is read at each edge of the cell, so the block's aft boundary is
          // the hinge line even where the tip's corner rounds the chord — and never past it.
          const inner = grid.chordFractionAt(Math.abs(z0));
          const outer = grid.chordFractionAt(Math.abs(z1));
          const colour = (row + column) % 2 === 0 ? dark : light;
          for (let strip = 0; strip < CHECKER_CELL_STRIPS; strip += 1) {
            const from = (row + strip / CHECKER_CELL_STRIPS) / grid.rows;
            const to = (row + (strip + 1) / CHECKER_CELL_STRIPS) / grid.rows;
            const corners = [
              panelSurfacePoint(wing, z0, from * inner, surface, true, PAINT_PROUD_M),
              panelSurfacePoint(wing, z0, to * inner, surface, true, PAINT_PROUD_M),
              panelSurfacePoint(wing, z1, to * outer, surface, true, PAINT_PROUD_M),
              panelSurfacePoint(wing, z1, from * outer, surface, true, PAINT_PROUD_M),
            ];
            // A cell is a quad on the skin: wound from the cell's own normal against
            // the side of the wing it is painted on, so neither the mirrored wing nor
            // the underside ends up inside out.
            const first = corners[0] as Vector3;
            const along = new Vector3().subVectors(corners[1] as Vector3, first);
            const across = new Vector3().subVectors(corners[2] as Vector3, first);
            const normal = new Vector3().crossVectors(along, across);
            const order =
              normal.y * surface < 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3];
            for (const index of order) {
              const corner = corners[index] as Vector3;
              positions.push(corner.x, corner.y, corner.z);
              colours.push(colour.r, colour.g, colour.b);
            }
          }
        }
      }
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colours, 3));
  // The same finishing pass as every other part: a painted marking bent over the skin is a surface
  // and it shades like one, instead of taking `computeVertexNormals`' flat per-face normals.
  const finished = creaseNormals(geometry);
  finished.computeBoundingBox();
  return finished;
}

/** Merge geometry pieces that carry their own flat colour. */
function mergeTinted(pieces: readonly { geometry: BufferGeometry; colour: Color }[]): BufferGeometry {
  const positions: number[] = [];
  const colours: number[] = [];
  for (const piece of pieces) {
    const source = piece.geometry.index === null ? piece.geometry : piece.geometry.toNonIndexed();
    const attribute = source.getAttribute('position');
    for (let index = 0; index < attribute.count; index += 1) {
      positions.push(attribute.getX(index), attribute.getY(index), attribute.getZ(index));
      colours.push(piece.colour.r, piece.colour.g, piece.colour.b);
    }
  }
  const geometry = finish(positions);
  geometry.setAttribute('color', new Float32BufferAttribute(colours, 3));
  return geometry;
}

/** The saddle's own roof line, the fuselage's seams and the doors: panel lines. */
export function panelLinesGeometry(dimensions: AirframeDimensions): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const halfWidthX = 0.0012;

  /** A painted band between two x stations across a run of the section's ring. */
  const band = (
    x: number,
    run: (ring: { y: number; z: number }[]) => { y: number; z: number }[],
    closed = false,
  ): BufferGeometry => {
    const section = fuselageShapeAt(dimensions, (dimensions.noseX - x) / dimensions.length);
    const ring = fuselageRingPoints(section);
    const points = run(ring).map((point) => scaledPoint(section, point, SECTION_PROUD_FACTOR));
    const positions: number[] = [];
    const steps = closed ? points.length : points.length - 1;
    const centreY = (section.top + section.bottom) / 2;
    for (let index = 0; index < steps; index += 1) {
      const from = points[index] as { y: number; z: number };
      const to = points[(index + 1) % points.length] as { y: number; z: number };
      pushQuad(
        positions,
        new Vector3(x - halfWidthX, from.y, from.z),
        new Vector3(x + halfWidthX, from.y, from.z),
        new Vector3(x + halfWidthX, to.y, to.z),
        new Vector3(x - halfWidthX, to.y, to.z),
        new Vector3(x, centreY, 0),
      );
    }
    return finish(positions);
  };

  // The two-section fuselage's seam under the cabin, and the cowl's panel line: each
  // a band that goes all the way round the hull.
  for (const fraction of [0.62, 0.2]) {
    parts.push(band(dimensions.noseX - fraction * dimensions.length, (ring) => ring, true));
  }

  // The cabin door's outline on each side: a post fore and aft on the flat slab. The post runs
  // from the slab's top down to the belt line, and stops at the slab's bottom where the plan's
  // belly radius has already turned the section under.
  const doorFront = dimensions.canopy.stationX + dimensions.canopy.length * 0.45;
  const doorRear = dimensions.canopy.stationX - dimensions.canopy.length * 0.55;
  for (const x of [doorFront, doorRear]) {
    for (const side of [1, -1] as const) {
      parts.push(
        band(x, (ring) => {
          const halfWidth = (ring[SECTION_RIGHT_SLAB_TOP] as { y: number; z: number }).z;
          const slabTop = (ring[SECTION_RIGHT_SLAB_TOP] as { y: number; z: number }).y;
          const slabBottom = (ring[SECTION_RIGHT_SLAB_BOTTOM] as { y: number; z: number }).y;
          return [
            { y: slabTop, z: side * halfWidth },
            { y: Math.max(-0.02, slabBottom), z: side * halfWidth },
          ];
        }),
      );
    }
  }

  // The aileron's and the elevator's hinge lines, drawn on the skin of the fixed
  // surface they hinge off, on both faces.
  const hingeRibbon = (
    panel: PanelDimensions,
    dihedral: boolean,
    fixed: number | ((absZ: number) => number),
    from: number,
    to: number,
  ): BufferGeometry => {
    // A constant share of the local chord — the Ranger's straight hinges — or a function of the
    // station, for a rounded planform whose hinge is a straight line and therefore not a constant
    // share of a chord that is itself a curve.
    const fractionAt = typeof fixed === 'function' ? fixed : (): number => fixed;
    const positions: number[] = [];
    const stations = 5;
    for (const surface of [1, -1] as const) {
      for (const side of [1, -1] as const) {
        for (let index = 0; index < stations; index += 1) {
          const z0 = side * (from + ((to - from) * index) / stations);
          const z1 = side * (from + ((to - from) * (index + 1)) / stations);
          const f0 = fractionAt(Math.abs(z0));
          const f1 = fractionAt(Math.abs(z1));
          const corners = [
            panelSurfacePoint(panel, Math.abs(z0), f0 - 0.02, surface, dihedral, PAINT_PROUD_M),
            panelSurfacePoint(panel, Math.abs(z0), f0 + 0.004, surface, dihedral, PAINT_PROUD_M),
            panelSurfacePoint(panel, Math.abs(z1), f1 + 0.004, surface, dihedral, PAINT_PROUD_M),
            panelSurfacePoint(panel, Math.abs(z1), f1 - 0.02, surface, dihedral, PAINT_PROUD_M),
          ].map((point) => new Vector3(point.x, point.y, Math.sign(z0) * Math.abs(point.z)));
          for (const corner of [0, 1, 2, 0, 2, 3]) {
            const point = corners[corner] as Vector3;
            positions.push(point.x, point.y, point.z);
          }
        }
      }
    }
    return finish(positions);
  };
  const aileronFixed = 1 - dimensions.aileron.chordFraction;
  parts.push(
    hingeRibbon(
      dimensions.wing,
      true,
      dimensions.aileron.fixedChord / panelChordAt(dimensions.wing, dimensions.aileron.innerZ),
      dimensions.aileron.innerZ,
      dimensions.aileron.outerZ,
    ),
  );
  void aileronFixed;
  parts.push(
    hingeRibbon(
      dimensions.tailplane,
      false,
      // The tailplane's hinge line, on whichever family its planform belongs to: a share of the
      // root chord on the squared tail, and on a traced planform the constant share its hinge is
      // placed at (`tracedElevatorHingeX`), read per station.
      dimensions.tailplane.planform === undefined
        ? dimensions.elevator.fixedChord / dimensions.tailplane.rootChord
        : dimensions.elevator.chordFraction,
      0.02,
      panelRoundStart(dimensions.tailplane),
    ),
  );

  // The rudder's hinge line: a thin bar down the fin's trailing edge.
  const rudderRings: Vector3[][] = [];
  for (const v of [0, 0.25, 0.5, 0.75, 1]) {
    // The hinge the rudder is drawn with — its two ends are read from the fin's own outline, so the
    // bar lies on the part whether the plate is the buried trapezium or the traced silhouette.
    const hinge = finHingeAt(dimensions, v);
    const x = hinge.x;
    const y = hinge.y;
    const halfThickness = (dimensions.fin.thickness / 2) * 0.72 + PAINT_PROUD_M;
    rudderRings.push([
      new Vector3(x - halfWidthX, y, halfThickness),
      new Vector3(x + halfWidthX, y, halfThickness),
      new Vector3(x + halfWidthX, y, -halfThickness),
      new Vector3(x - halfWidthX, y, -halfThickness),
    ]);
  }
  parts.push(finish(loftClosed(rudderRings, true)));

  return mergePositions(parts);
}

/**
 * The finished hardware the photographs show: the spinner's backplate, the cowl's
 * cooling intake and its exhaust stub, a pitot under the wing, the antenna on the
 * cabin roof, and a fairing behind each navigation lens.
 *
 * One mesh with per-vertex colours instead of six draw calls (the batching decision
 * S5 asks for): dark for the aerodynamic bits, light metal for the spinner's plate
 * and the lens fairings.
 */
export function externalHardwareGeometry(dimensions: AirframeDimensions): BufferGeometry {
  const { wing, fuselageWidth, fuselageHeight, propeller } = dimensions;
  const dark = new Color(dimensions.profile.livery.hardwareDark);
  const metal = new Color(dimensions.profile.livery.hardwareMetal);
  const light = new Color(dimensions.profile.livery.hardwareLight);
  const pieces: { geometry: BufferGeometry; colour: Color }[] = [];

  // The spinner's backplate: the plate the propeller bolts to, just behind the disc.
  const backplate = new CylinderGeometry(0.024, 0.024, 0.003, 18);
  backplate.rotateZ(Math.PI / 2);
  backplate.translate(propeller.stationX + 0.003, 0, 0);
  pieces.push({ geometry: backplate, colour: light });

  // The engine's air. A `blunt` cowl (the Ranger) takes its cooling air through a scoop sunk into
  // the underside; a `round` one (the Cub) has its mouth on the front face, inside the spinner's
  // ring — the whole reason the cowling is a circle. The profile decides, and the difference is
  // geometry: the cowl section and this mouth are the same shape seen from two sides.
  if (dimensions.profile.nose.cowling === 'round') {
    // A round cowl's mouth: the dark opening behind the propeller disc, inside the spinner's
    // ring, which is the whole reason a round cowling is a circle. It reaches 1 mm short of the
    // disc so no blade can cut into it.
    const mouth = new CylinderGeometry(
      propeller.hubRadius * 2.1,
      propeller.hubRadius * 1.7,
      0.012,
      14,
    );
    mouth.rotateZ(Math.PI / 2);
    mouth.translate(propeller.stationX - 0.007, 0, 0);
    pieces.push({ geometry: mouth, colour: dark });
  } else {
    // The cowl's cooling intake, sunk into the underside of the cowl.
    const intake = new CylinderGeometry(0.013, 0.011, 0.012, 12);
    intake.rotateZ(Math.PI / 2);
    intake.scale(1, 0.6, 1);
    intake.translate(propeller.stationX + 0.03, -fuselageHeight * 0.28, 0);
    pieces.push({ geometry: intake, colour: dark });
  }

  // The exhaust stub, out of the cowl's lower right side.
  const exhaust = new CylinderGeometry(0.0035, 0.0045, 0.03, 8);
  exhaust.rotateZ(Math.PI / 2);
  exhaust.rotateY(-0.5);
  exhaust.translate(propeller.stationX - 0.06, -fuselageHeight * 0.2, fuselageWidth * 0.3);
  pieces.push({ geometry: exhaust, colour: metal });

  // The pitot: a tube under the left wing, ahead of the leading edge.
  // At a station the wing's loft actually draws, so the tube hangs off a real skin
  // instead of a gap between two sections.
  const pitotZ = -wing.span * 0.2;
  const pitotY = panelUndersideY(wing, Math.abs(pitotZ), true) - 0.004;
  const pitot = new CylinderGeometry(0.0008, 0.0008, 0.05, 6);
  pitot.rotateZ(Math.PI / 2);
  pitot.translate(wing.leadingEdgeX + 0.016, pitotY, pitotZ);
  pieces.push({ geometry: pitot, colour: dark });

  // The antenna: a blade on the fuselage's top, a hand's width aft of the cabin's rear ramp.
  const antennaX = dimensions.cabin.rearX - 0.1;
  const antennaBase = fuselageTopAt(dimensions, antennaX) - 0.002;
  pieces.push({
    geometry: plateGeometry(
      [
        { x: antennaX + 0.008, y: antennaBase },
        { x: antennaX - 0.008, y: antennaBase },
        { x: antennaX - 0.002, y: antennaBase + 0.018 },
        { x: antennaX + 0.002, y: antennaBase + 0.018 },
      ],
      0.0016,
      0.0004,
    ),
    colour: dark,
  });

  // A fairing behind each navigation lens, in light metal. The tail lens sits on the
  // fin's trailing edge, which is the aft-most point of the aircraft, so its fairing
  // goes forward into the fin instead of aft past the published length.
  for (const light_ of dimensions.navLights) {
    const fairing = new CylinderGeometry(light_.radius * 1.7, light_.radius * 1.2, 0.007, 10);
    fairing.rotateZ(Math.PI / 2);
    const along = light_.name === 'tail' ? 0.0045 : -0.0045;
    fairing.translate(light_.x + along, light_.y, light_.z * 0.995);
    pieces.push({ geometry: fairing, colour: light });
  }

  return mergeTinted(pieces);
}

/* -------------------------------------------------------------------------- */
/* The propeller                                                               */
/* -------------------------------------------------------------------------- */

/**
 * The propeller blades and hub, built around the local origin so the caller can
 * put them at `dimensions.propeller.stationX` and spin them about +x.
 *
 * The blades taper and are twisted by `incidenceRad`, which comes from the
 * published pitch: a propeller with a coarse pitch has its blades at a bigger
 * angle, and the geometry follows the data file on that too.
 */
export function propellerGeometry(dimensions: PropellerDimensions): BufferGeometry {
  const { hubRadius, hubLength } = dimensions;
  const parts: BufferGeometry[] = [];

  const hub = new CylinderGeometry(hubRadius, hubRadius * 0.9, hubLength, 12, 1);
  hub.rotateZ(Math.PI / 2); // axis +y -> +x, the thrust axis
  parts.push(hub);

  parts.push(...bladeHulls(dimensions, 0, 1, 1));

  return mergePositions(parts);
}

/** Where the propeller's white tip marking starts, as a fraction of the blade. */
export const PROP_TIP_MARK_FROM = 0.9;

/**
 * The white tips of the propeller: the outer tenth of each blade, emitted just
 * inside the blade's own skin so the marking covers the black instead of z-fighting
 * with it. `Lateral.jpg` and `Morro.jpg` both show black blades with white ends.
 */
export function propellerTipsGeometry(dimensions: PropellerDimensions): BufferGeometry {
  return mergePositions(bladeHulls(dimensions, PROP_TIP_MARK_FROM, 1, 1.06));
}

/**
 * The blade hulls between two fractions of the blade's length, each already swept to
 * its place around the disc and left un-twisted for the caller, so the black blade
 * and its white tip cannot disagree about where the tip is.
 */
function bladeHulls(
  dimensions: PropellerDimensions,
  from: number,
  to: number,
  inflate: number,
): BufferGeometry[] {
  const { hubRadius, bladeLength, bladeChord, bladeThickness } = dimensions;
  const radiusAt = (fraction: number): number => hubRadius + bladeLength * fraction;
  const chordAt = (fraction: number): number =>
    bladeChord * (1 - (1 - PROP_BLADE_TIP_CHORD_RATIO) * fraction) * inflate;
  const thicknessAt = (fraction: number): number => bladeThickness * (1 - 0.4 * fraction) * inflate;

  const hulls: BufferGeometry[] = [];
  for (let blade = 0; blade < dimensions.blades; blade += 1) {
    const rootRadius = radiusAt(from);
    const tipRadius = radiusAt(to);
    const rootChord = chordAt(from);
    const tipChord = chordAt(to);
    const rootThickness = thicknessAt(from);
    const tipThickness = thicknessAt(to);
    const hull = hullGeometry([
      // Corners in `hullGeometry`'s order: root top/aft/bottom/forward, then the tip.
      new Vector3(rootThickness / 2, rootRadius, rootChord / 2),
      new Vector3(rootThickness / 2, rootRadius, -rootChord / 2),
      new Vector3(-rootThickness / 2, rootRadius, -rootChord / 2),
      new Vector3(-rootThickness / 2, rootRadius, rootChord / 2),
      new Vector3(tipThickness / 2, tipRadius, tipChord / 2),
      new Vector3(tipThickness / 2, tipRadius, -tipChord / 2),
      new Vector3(-tipThickness / 2, tipRadius, -tipChord / 2),
      new Vector3(-tipThickness / 2, tipRadius, tipChord / 2),
    ]);
    // Incidence first, about the blade's own radial (+y) axis, then the blade goes
    // around the disc — the order matters: sweeping first would tilt the twist.
    hull.rotateY(dimensions.incidenceRad);
    hull.rotateX((2 * Math.PI * blade) / dimensions.blades);
    hulls.push(hull);
  }
  return hulls;
}

/** The propeller disc: a thin circle in the plane the blades sweep. */
export function propellerDiscGeometry(dimensions: PropellerDimensions): BufferGeometry {
  const geometry = new CircleGeometry(dimensions.radius, 48);
  // A circle is built facing +z; the propeller disc faces forward, +x.
  geometry.rotateY(Math.PI / 2);
  geometry.computeBoundingBox();
  return geometry;
}
