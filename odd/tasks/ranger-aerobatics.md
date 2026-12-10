# Ranger aerobatic calibration
Reproduce first; preserve measured low-rate throws. Owner comparison is qualitative, not a measured target radius.

## Specs
S1 «Lo probé con teclado» — verify actual keyboard commands in the live pilot path.
S2 «mi ranger real si cierra el loop desde vuelo nivelado, solamente incremento la potencia a la hora de hacer la subida. No es necesario tomar mucha velocidad y de hecho el loop es bastante más cerrado en la vida real»
S3 «Usualmente el mío puede dar un roll sin mucho problema, no es muy veloz pero no le cuesta hacerlo tampoco.»

## Tasks
T1 S1–S3: Keyboard full throttle `T` e199a89 (+4a754ac test follow-up); aileron 0.57, roll 3.01 s ba6ac12. Clean-tree suite 1136 passed / 3 skipped, sign-off 17, build OK. Loop closes with T+↓ (5.8 s, 18 m) but tightness vs real aircraft awaits owner trial.
T2 S1–S3: Independent verification, regressions and owner trial notes. Parent; pending.

## Log
L1: Lo probé con teclado, mi ranger real si cierra el loop desde vuelo nivelado, solamente incremento la potencia a la hora de hacer la subida. No es necesario tomar mucha velocidad y de hecho el loop es bastante más cerrado en la vida real
L2: Owner selected “Sí, reproducir y corregir”.

L3: Owner confirmed “Los mismos recorridos bajos” and “Gas a fondo y tiro a la vez”. Preserve normal throttle ramp; compare a simultaneous full-power keyboard command rather than altering elevator effectiveness based on an unmatched entry.
L4: Owner roll reference: «Unos 3 segundos» for a full roll at full aileron from level; «Baja bastante si no corrijo». Approximate count, not a measurement.

## Inverted flight amendment
S4. «si es capaz de volar invertido sin problema, incluso puede hacer un loop invertido» — owner details: «Bastante, pero se mantiene» (push needed to hold height inverted); loop «Desde invertido, empujando» (outside loop entered inverted at the bottom, climbing first); throttle «Depende de la maniobra».
T3 S4: Reproduce sustained inverted flight and the outside loop through the keyboard path; correct only evidence-backed causes after T1 lands. Worker; pending.
L5: Owner reported inverted capability and answered the three inverted-flight questions above.
L6: Inverted reproduction e28b4d4: binding limit is elevator authority (elevatorEffectiveness 0.5, textbook A11), not negative lift (CLmin −0.83 never reached). Inverted level needs 113 % of the low-rate push at cruise (≥0.565 to hold); outside loop closes at 0.70 (8.0 s, 28 m). Three owner observations converge on more pitch authority: tighter inside loop, inverted held with «Bastante» push (not full), outside loop closes. Earlier landing "regression" at 0.6 came from the landing scenario's fixed open-loop flare input (FLARE_ELEVATOR 0.85), not a re-solved pilot flare — to be checked before accepting or rejecting.
T4 S2,S4: Raise elevator authority to satisfy S2/S4; re-solve the landing flare instead of keeping a fixed input; reject if no flare keeps touchdown ≤1.0 m/s. Worker; pending.

L7: Elevator fit 0.70 committed b82549f. Independent verification: S1–S4 and T4 met; only the elevator value changed in src/; full scratch suite 1146 passed + probes, sign-off 17, typecheck clean. Sign-off 7.6 moved PASS→MISS (5.71→6.27 m/s vs 5.4–5.9, band unchanged). Fitted to owner qualitative observations, not measured. Advisory: add a side-by-side loop test (0.5 vs 0.7); takeoff ratio pins relaxed to "above band".
