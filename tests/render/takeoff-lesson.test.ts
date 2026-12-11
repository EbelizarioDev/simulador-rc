import { describe, expect, it, vi } from 'vitest';
import { Vector3 } from 'three';
import { LessonSession } from '../../src/app/lesson-session';
import { AppFlight } from '../../src/app/flight';
import { defaultAircraft } from '../../src/data/aircraft/registry';
import type { LessonSample } from '../../src/lessons/lesson';
import { CameraRig, CAMERA_MODES } from '../../src/render/cameras';
import { buildAirframe, disposeAirframe } from '../../src/render/airframe';
import { nedToThree } from '../../src/render/frame';
import { initialState } from '../../src/core/simulation';
import { vec3 } from '../../src/core/frames';
import passing from '../fixtures/lessons/controlled-takeoff-passing.json';
import failing from '../fixtures/lessons/controlled-takeoff-failing.json';

function setup() {
  let context = { ...passing.context };
  let sample = passing.samples[0];
  const enter = vi.fn(() => { sample = passing.samples[0]; context = { ...passing.context }; });
  const leave = vi.fn();
  // The recorded fixture keeps only the fields lesson 1 grades; frames are cast, never rewritten.
  const lesson = new LessonSession({ enter, leave, read: () => ({ context, sample: sample as unknown as LessonSample }), changed: vi.fn() });
  const feed = (frames: typeof passing.samples) => {
    for (const next of frames) {
      sample = next;
      lesson.observe();
      lesson.observe(); // Fixed steps sometimes see the same latest telemetry frame.
    }
  };
  return { lesson, enter, leave, feed, change: (next: Partial<typeof context>) => { Object.assign(context, next); } };
}

describe('controlled takeoff in the viewer', () => {
  it('briefs the exact goal and thresholds, then grades both phases of a whole flight and records the pass', () => {
    const { lesson, enter, leave, feed } = setup();
    expect(lesson.lines).toEqual([
      'Empezar en la pista, mantener la dirección durante la carrera y establecer un ascenso. El informe separará la carrera del ascenso.',
      'Despega hacia el norte con el Ranger de serie, sin viento y desde el puesto de piloto. Umbrales provisionales.',
      'Carrera en pista: salida a 0,08–0,18 m de altura y ≤ 0,5 m/s; tramo −30 a 150 m; avance ≥ 5 m; desvío ≤ 3 m y rumbo de trayectoria ≤ 15° desde 1 m/s. Despegue: subida de 0,5 m.',
      'Ascenso establecido: ≥ 3 m de altura y ≥ 1 m/s de subida durante ≥ 1 s.',
      'Sesión: sin aprobado.',
    ]);
    expect(lesson.sessionPassed).toBe(false);
    lesson.start();
    expect(lesson.active).toBe(true);
    lesson.start();
    expect(enter).toHaveBeenCalledTimes(1);
    feed(passing.samples.slice(1)); // 8 s: the diagnostic ring only keeps the final 5 s.
    expect(lesson.sessionPassed).toBe(false);
    lesson.finish();
    expect(lesson.active).toBe(false);
    expect(lesson.sessionPassed).toBe(true);
    expect(leave).toHaveBeenCalledTimes(1);
    expect(lesson.lines).toEqual([
      'Aprobado.',
      'Carrera en pista: superada · salida en pista: sí · dentro del tramo: sí · avance 22,16 m · desvío máx. 0,00 m · error de trayectoria máx. 0,00° · despegue a 2,80 s.',
      'Ascenso establecido: superado · altura máx. 18,37 m · ascenso sostenido 4,40 s.',
      'Sesión: aprobado.',
    ]);
    lesson.brief();
    lesson.start();
    feed(failing.samples.slice(1));
    lesson.finish();
    expect(lesson.lines[0]).toBe('No aprobado.');
    expect(lesson.sessionPassed).toBe(true);
  });

  it('keeps the runway evidence after the live telemetry recorder has overwritten it', () => {
    const flight = new AppFlight(true);
    const lesson = new LessonSession({
      enter: () => { flight.setWind(false); flight.reset(); },
      leave: () => flight.setWind(true),
      read: () => ({
        sample: flight.telemetry.latest(),
        context: { ...passing.context, windOn: flight.windOn, crashed: flight.crashed },
      }),
      changed: vi.fn(),
    });
    lesson.start();
    const { steps, rotationSpeedMs, throttle, elevator } = passing.provenance;
    for (let step = 0; step < steps; step += 1) {
      const { x, y, z } = flight.state.velocity;
      flight.controls = { throttle, elevator: Math.hypot(x, y, z) >= rotationSpeedMs ? elevator : 0, aileron: 0, rudder: 0 };
      flight.stepOnce();
      lesson.observe();
    }
    expect(flight.telemetry.frames()[0]!.time).toBeGreaterThan(3);
    lesson.finish();
    expect(lesson.lines[0]).toBe('Aprobado.');
    expect(lesson.lines[1]).toContain('Carrera en pista: superada');
    expect(lesson.lines[2]).toContain('Ascenso establecido: superado');
    expect(lesson.sessionPassed).toBe(true);
    expect(flight.windOn).toBe(true);
  });

  it('does not record a failed or aborted attempt, and still shows measured phase evidence', () => {
    const { lesson, leave, feed } = setup();
    lesson.start();
    feed(failing.samples.slice(1));
    lesson.finish();
    expect(lesson.lines).toEqual([
      'No aprobado.',
      'Carrera en pista: superada · salida en pista: sí · dentro del tramo: sí · avance 39,57 m · desvío máx. 0,00 m · error de trayectoria máx. 0,00° · sin despegue.',
      'Ascenso establecido: no superado · altura máx. 0,13 m · ascenso sostenido 0,00 s.',
      'Sesión: sin aprobado.',
    ]);
    lesson.brief();
    lesson.start();
    feed(passing.samples.slice(1));
    lesson.abort();
    lesson.finish();
    expect(lesson.lines[0]).toBe('Intento cancelado.');
    expect(lesson.lines[1]).toContain('avance 22,16 m');
    expect(lesson.sessionPassed).toBe(false);
    expect(leave).toHaveBeenCalledTimes(2);
  });

  it.each([
    [{ windOn: true }, 'Intento invalidado: cambiaron las condiciones.'],
    [{ cameraMode: 'side' }, 'Intento invalidado: cambiaron las condiciones.'],
    [{ aircraftId: 'another-aircraft' }, 'Intento invalidado: cambiaron las condiciones.'],
    [{ configurationId: 'another-configuration' }, 'Intento invalidado: cambiaron las condiciones.'],
    [{ crashed: true }, 'No aprobado: impacto crítico.'],
  ])('ends immediately on invalid conditions or crash (%j)', (change, message) => {
    const { lesson, leave, feed, change: set } = setup();
    lesson.start();
    feed(passing.samples.slice(1));
    set(change);
    lesson.observe();
    set(passing.context);
    lesson.finish();
    expect(lesson.active).toBe(false);
    expect(lesson.lines[0]).toBe(message);
    expect(lesson.sessionPassed).toBe(false);
    expect(leave).toHaveBeenCalledTimes(1);
  });

  it('invalidates a rewind even if valid samples come after it', () => {
    const { lesson, leave, feed } = setup();
    lesson.start();
    feed(passing.samples.slice(1));
    feed([{ ...passing.samples[0]! }]);
    feed(passing.samples.slice(1));
    lesson.finish();
    expect(lesson.active).toBe(false);
    expect(lesson.lines[0]).toBe('Intento invalidado: telemetría incompleta o discontinua.');
    expect(lesson.sessionPassed).toBe(false);
    expect(leave).toHaveBeenCalledTimes(1);
  });

  it('uses an eye-height fixed pilot station tracking the model without adding it to the free-flight camera cycle', () => {
    const model = buildAirframe(defaultAircraft().aircraft);
    const rig = new CameraRig(16 / 9, model.dimensions);
    disposeAirframe(model);
    expect(CAMERA_MODES).toEqual(['chase', 'cockpit', 'side', 'free']);
    for (const mode of CAMERA_MODES) {
      expect(rig.mode).toBe(mode);
      rig.cycle();
    }
    expect(rig.mode).toBe('chase');
    rig.setMode('pilot-station');
    expect(rig.mode).toBe('pilot-station');
    rig.update(new AppFlight().state, 0.1);
    const eye = rig.camera.position.clone();
    expect(eye.y).toBe(1.65);
    expect(Math.abs(eye.z)).toBeGreaterThan(4);
    const climb = initialState({ position: vec3(38, 1, -6) });
    rig.orbitDrag(200, 200);
    rig.update(climb, 0.1);
    expect(rig.camera.position.toArray()).toEqual(eye.toArray());
    const target = nedToThree(climb.position).sub(eye);
    expect(new Vector3(0, 0, -1).applyQuaternion(rig.camera.quaternion).dot(target.clone().normalize())).toBeCloseTo(1);
    expect(rig.listenerDistanceTo(climb)).toBeCloseTo(target.length());
    expect(rig.cycle()).toBe('chase');
  });
});
