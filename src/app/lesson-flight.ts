/**
 * How the viewer's flight enters and leaves a lesson attempt (M7 T3, S2).
 *
 * Entering always uses the default Ranger configuration — the selector is sent there, whatever
 * the pilot had practised with — in still air and from the lesson's own camera, then places the
 * aircraft: on the strip, or in the air at the definition's `start` (lessons 2–4), restarting the
 * telemetry recording there. A start that declares a throttle also hands that position to the
 * keyboard's lever (`setThrottle`), because the pilot owns the throttle on every step and would close
 * it again on the first frame. The selector is locked for the attempt, and leaving restores the
 * pilot's choice, wind and view — the selector's own restart path puts the lever back to closed — and
 * puts the flight back on the strip with his previous settings.
 */
import { DEFAULT_SELECTOR_STATE, type SelectorPanel } from './selector';
import { configurationEntryOf } from './configuration';
import type { AppFlight } from './flight';
import type { LessonSessionHost } from './lesson-session';
import type { CameraMode, CameraRig } from '../render/cameras';

export interface LessonFlightDeps {
  readonly flight: AppFlight;
  readonly selector: Pick<SelectorPanel, 'choice' | 'choose' | 'setLocked'>;
  /** The model on screen as the registry knows it. */
  aircraftId(): string;
  setWind(on: boolean): void;
  /**
   * Put the keyboard's lever where the lesson's start puts it, before the first step reads it. The
   * pilot's own lever is what the flight is handed every step, so a start that declares a throttle has
   * to be a position the pilot holds too.
   */
  setThrottle(position: number): void;
  /** A getter: the viewer rebuilds its camera rig whenever the airframe changes. */
  cameras(): Pick<CameraRig, 'mode' | 'setMode'>;
  changed(): void;
}

export function lessonFlightHost({ flight, selector, aircraftId, setWind, setThrottle, cameras, changed }: LessonFlightDeps): LessonSessionHost {
  let restore: (() => void) | undefined;
  return {
    enter: ({ definition }) => {
      const choice = selector.choice;
      const windOn = flight.windOn;
      const mode = cameras().mode;
      restore = () => {
        selector.setLocked(false);
        setWind(windOn);
        selector.choose(choice);
        cameras().setMode(mode);
      };
      setWind(definition.requirements.windOn);
      // Reuse the selector's restart path for physics, controls, sound and mesh.
      selector.choose(DEFAULT_SELECTOR_STATE);
      if (definition.start !== undefined) {
        flight.startAt(definition.start);
        // The pilot hands the flight its controls on every step, so the lever it starts at is the pilot's too.
        setThrottle(definition.start.throttle ?? 0);
      }
      cameras().setMode(definition.requirements.cameraMode as CameraMode);
      selector.setLocked(true);
    },
    leave: () => {
      restore?.();
      restore = undefined;
    },
    read: () => ({
      sample: flight.telemetry.latest(),
      context: {
        aircraftId: aircraftId(),
        configurationId: configurationEntryOf(flight.aircraft)?.configuration.id ?? '',
        windOn: flight.windOn,
        cameraMode: cameras().mode,
        crashed: flight.crashed,
      },
    }),
    // The diagnosis reads the flight the attempt was actually flown: its own ring buffer and the
    // airframe that flew it, both taken before `leave` puts the pilot's own settings back.
    recording: () => ({ frames: flight.telemetry.frames(), aircraft: flight.aircraft }),
    changed,
  };
}
