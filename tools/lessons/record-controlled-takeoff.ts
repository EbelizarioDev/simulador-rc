import { mkdirSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { FIXED_STEP_SECONDS } from '../../src/core/simulation';
import { RANGER_ID } from '../../src/data/aircraft/registry';
import { DEFAULT_CONFIGURATION_ID } from '../../src/data/config/index';

// The browser bundler resolves this directory import; the demo hook only adds .ts.
registerHooks({
  resolve(specifier, context, nextResolve) {
    return nextResolve(specifier === '../data/config' ? '../data/config/index.ts' : specifier, context);
  },
});
const { AppFlight } = await import('../../src/app/flight');

// Record the headless viewer's damage-aware simulation; do not synthesize or
// interpolate any samples. Keep the initial frame and every tenth 100 Hz frame.
const sampleEverySteps = 25;
const rotationSpeedMs = 10;
const elevator = 0.5;
const fixtureDirectory = new URL('../../tests/fixtures/lessons/', import.meta.url);
mkdirSync(fixtureDirectory, { recursive: true });
for (const [name, throttle] of [['passing', 1], ['failing', 0.22]] as const) {
  const flight = new AppFlight(false);
  const steps = 2000;
  const samples: string[] = [];
  function record() {
    const frame = flight.telemetry.latest();
    if (frame === undefined) throw new Error('Expected a recorded frame');
    const { time, position, velocity } = frame;
    samples.push(JSON.stringify({ time, position, velocity }, (_key, value: unknown) =>
      typeof value === 'number' ? Number(value.toFixed(6)) : value));
  }
  record();
  for (let step = 1; step <= steps; step += 1) {
    flight.controls = {
      throttle, aileron: 0, rudder: 0,
      elevator: Math.hypot(flight.state.velocity.x, flight.state.velocity.y, flight.state.velocity.z)
        >= rotationSpeedMs ? elevator : 0,
    };
    flight.stepOnce();
    if (step % sampleEverySteps === 0 || flight.crashed) record();
    if (flight.crashed) break;
  }
  const metadata = {
    provenance: {
      recorder: 'node --import ./tools/demo/hooks.mjs tools/lessons/record-controlled-takeoff.ts',
      simulation: 'AppFlight(false), strip reset, stepWithDamage via stepOnce',
      fixedStepSeconds: FIXED_STEP_SECONDS,
      sampleEverySteps,
      steps,
      throttle,
      rotationSpeedMs,
      elevator,
      aileron: 0,
      rudder: 0,
      decimals: 6,
    },
    context: {
      aircraftId: RANGER_ID, configurationId: DEFAULT_CONFIGURATION_ID,
      windOn: flight.windOn, cameraMode: 'pilot-station', crashed: flight.crashed,
    },
  };
  const header = JSON.stringify(metadata, null, 2).slice(0, -2);
  writeFileSync(new URL(`controlled-takeoff-${name}.json`, fixtureDirectory),
    `${header},\n  "samples": [\n    ${samples.join(',\n    ')}\n  ]\n}\n`);
}
