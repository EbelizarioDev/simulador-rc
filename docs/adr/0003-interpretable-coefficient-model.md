# Interpretable coefficient flight model

Flight is computed by our own six-degrees-of-freedom rigid-body model whose aerodynamic
coefficients derive from the aircraft's geometry (wingspan, chord, airfoil approximation,
mass and inertia estimates) — lift rising linearly with angle of attack and stalling
progressively, parasite plus induced drag, and moments from estimated inertia. We do not
port a mature flight engine, and we do not tune a table until it feels right.

The reason is the product, not taste: the simulator has to explain the crash. A black-box
engine tells you that you fell; a coefficient model can say you stalled at 18 degrees of
angle of attack at 4 m/s with the elevator up. Realism has to be legible or it cannot
teach. The same property makes the other two decisions cheap: each configuration axis
(landing gear, powerplant, material) and each damage zone becomes a delta on those
coefficients instead of eight separately calibrated aircraft.

## Considered Options

- **Port JSBSim (or similar) to WASM**: far more accurate, but it needs aerodynamic data
  tables we do not have for a 1.2 m, 800 g trainer, and it exposes final state rather than
  causal state.
- **Hand-tuned tables until it feels right**: the classic route to a simulator that feels
  good and flies wrong, and it cannot justify a pass or a crash.
- **Own coefficient model (chosen)**: interpretable, calibratable against a real trainer,
  and parametric by construction.

## Consequences

We own the calibration work and its error. Accuracy is bounded by our coefficients, so
every claim the diagnosis makes must trace to a term in the model — no diagnosis may cite
a quantity the model does not compute. Every new aircraft, configuration axis or damage
zone must be expressible as a parameter delta, or it does not belong in v1.
