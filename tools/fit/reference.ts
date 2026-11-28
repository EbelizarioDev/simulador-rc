/**
 * `tools/fit/pa18-reference.json`, typed.
 *
 * The JSON is the committed extraction: curves in metres, the two views' own pixels-per-metre and
 * the provenance that says what it was measured off, how the rest of the drawing was excluded and
 * what it cannot capture. It is imported rather than read, so the same file works in the test, in
 * `tsc` and in anything else that loads the tool, and so a curve that loses a field is a type error
 * instead of a `undefined` in a comparison.
 */

import raw from './pa18-reference.json' with { type: 'json' };

/** One station of a side-view curve: metres aft of the nose, metres up from the thrust line. */
export interface SideStation {
  readonly x: number;
  readonly y: number;
}

/** One station of a planform: metres out from the centreline, and the edge's station aft of the nose. */
export interface PlanformStation {
  readonly z: number;
  readonly leadingX: number;
  readonly trailingX: number;
}

/** One station of the hull's plan outline: metres aft of the nose, half width out from the axis. */
export interface PlanWidthStation {
  readonly x: number;
  readonly halfWidth: number;
}

export interface ReferenceCalibration {
  readonly pxPerMetre: number;
  readonly from: {
    readonly dimension: string;
    readonly metres: number;
    readonly pixels: number;
  };
  readonly note: string;
  readonly [extra: string]: unknown;
}

export interface Pa18Reference {
  readonly provenance: {
    readonly measuredFrom: string;
    readonly source: {
      readonly file: string;
      readonly widthPx: number;
      readonly heightPx: number;
      readonly thresholdLuma: number;
      readonly inGit: boolean;
      readonly note: string;
    };
    readonly carriedOnto: { readonly span: number; readonly length: number };
    readonly units: {
      readonly x: string;
      readonly y: string;
      readonly z: string;
      readonly curves: string;
      readonly stationStepMm: number;
      readonly planformStepMm: number;
      readonly hullStepMm: number;
    };
    readonly calibration: {
      readonly side: {
        readonly pxPerMetre: number;
        readonly from: { readonly dimension: string; readonly metres: number; readonly pixels: number };
        readonly nosePx: number;
        readonly tailPx: number;
        readonly thrustLineY: number;
        readonly note: string;
      };
      readonly top: {
        readonly pxPerMetre: number;
        readonly from: { readonly dimension: string; readonly metres: number; readonly pixels: number };
        readonly centrelinePx: number;
        readonly noseRow: number;
        readonly note: string;
      };
      readonly disagreement: number;
      readonly secondSideView: {
        readonly xRangePx: readonly number[];
        readonly mirrorAxisPx: number;
        readonly verticalOffsetPx: number;
        readonly thrustLineY: number;
        readonly topLineAgreementPx: number;
        readonly note: string;
      };
      readonly topViewLength: { readonly pixels: number; readonly metres: number };
      readonly note: string;
    };
    /**
     * How the hull's plan width was read: the one curve whose extraction is a *choice*, because the
     * top view draws the hull through the wing and the stabiliser.
     */
    readonly hullRead: {
      readonly view: string;
      readonly windowPx: number;
      readonly centrePx: number;
      readonly thinPx: number;
      readonly tolerancePx: number;
      readonly historyRows: number;
      readonly seed: {
        readonly row: number;
        readonly aboveCentrelinePx: number;
        readonly rowsAgreeing: number;
        readonly note: string;
      };
      readonly rowsRead: number;
      readonly assumption: string;
    };
    readonly exclusions: readonly string[];
    readonly limits: readonly string[];
    readonly verifiedBy: string;
  };
  readonly curves: {
    readonly sideTopLine: readonly SideStation[];
    readonly sideBellyLine: readonly SideStation[];
    readonly finTopLine: readonly SideStation[];
    readonly wingPlanform: readonly PlanformStation[];
    readonly tailplanePlanform: readonly PlanformStation[];
    /**
     * The fuselage's plan-view half width, row by row: the widest clean central body line.
     *
     * A **spanwise** measurement (the axis the top view is calibrated on), read at that view's own
     * stations — so its values carry no scale error and its stations carry the view's 3.3 %.
     */
    readonly fuselagePlanWidth: readonly PlanWidthStation[];
  };
}

export const pa18Reference: Pa18Reference = raw;
