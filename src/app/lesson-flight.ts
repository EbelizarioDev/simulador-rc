/**
 * How the viewer's flight enters and leaves a lesson attempt (M7 T3, S2).
 *
 * Entering always uses the default Ranger configuration — the selector is sent there, whatever
 * the pilot had practised with — in still air and from the lesson's own camera, then places the
 * aircraft: on the strip, or in the air at the definition's `start` (lessons 2–4), restarting the
 * telemetry recording there. The selector is locked for the attempt, and leaving restores the
 * pilot's choice, wind and view and puts the flight back on the strip with his previous settings.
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
  /** A getter: the viewer rebuilds its camera rig whenever the airframe changes. */
  cameras(): Pick<CameraRig, 'mode' | 'setMode'>;
  changed(): void;
}

export function lessonFlightHost({ flight, selector, aircraftId, setWind, cameras, changed }: LessonFlightDeps): LessonSessionHost {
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
      if (definition.start !== undefined) flight.startAt(definition.start);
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
