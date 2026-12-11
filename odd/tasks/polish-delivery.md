# M10: Polish and delivery
Device-choice onboarding, accessibility pass, asset licensing, static build published on GitHub Pages.
Acceptance is a newcomer trial run by the owner.

## Specs
S1. "Onboarding (which device do I have?), accessibility pass (keyboard-only navigation, reduced motion, readable contrast), asset licensing audit, static build. Acceptance: a person who has never seen the project flies within 60 seconds of opening the link, without reading anything." (docs/plan.md M10)
S2. Owner decision (deployment, plan open decision 7.2): "GitHub Pages desde este repositorio" — "Sin coste y sin cuentas nuevas. Un workflow de GitHub Actions compila y publica al hacer merge a main".
S3. Owner decision (onboarding): "Una pantalla de elección de dispositivo" — "Tres botones grandes con iconos (teclado, mando, radio) y después vuela de inmediato."
S4. Technical decisions (parent) for S3: the screen opens on every page load (no device choice is stored, consistent with M9 S3); it is fully usable with the keyboard alone; "Teclado" closes it and the pilot is already flying the default configuration in free flight with the key legend visible; "Mando" and "Radio" open the existing calibration screen with the device class already chosen (console / radio); closing the screen without choosing behaves like "Teclado". The physics keeps its single animation frame (no second loop, no pause), as the calibration screen does.
S5. Accessibility (parent, from S1): a visible focus ring on every focusable control; text contrast at least 4.5:1 (WCAG AA) for HUD, menus and panels against their own backgrounds, pinned by a test that computes the ratio from the CSS tokens; `prefers-reduced-motion: reduce` disables every non-essential motion in the page (UI transitions, smooth scrolling, camera shake if any); every menu, lesson control and dialog is reachable and operable with the keyboard only, without breaking the flight keys.
S6. Owner decision (licence): "MIT para el código y CC-BY 4.0 para texturas" — "Permisivas. Cualquiera puede reutilizarlas citando la autoría."
S7. Asset audit (parent, from plan R8): "Original or CC0/CC-BY assets only; no hardware brand names in the UI". Every asset's provenance sidecar states its licence; no brand name reaches any UI string, pinned by a test.
S8. Owner decision (visibility): "Hacer público el repositorio" — "Pages gratis. El código, la carpeta odd/ y docs/ quedan visibles para todos. Lo cambias tú en Settings o me das permiso para hacerlo al final de M10." Making the repository public and enabling Pages are done last, only with the owner's explicit go at that moment.
S9. Owner decision (acceptance): "Tú buscas a esa persona" — "M10 incluye un protocolo corto para registrar el tiempo hasta el primer vuelo y qué falló."

## Tasks
T1 S2: Base path for GitHub Pages (`base: '/simulador-rc/'`, relative entry script in index.html), build checked for root-absolute URLs. Parent.
T2 S3, S4: Device-choice onboarding screen: DOM-free screen model + overlay in index.html + wiring in main.ts, calibration preselected for Mando/Radio. Worker.
T3 S6, S7: Licensing: LICENSE (MIT), CC-BY 4.0 in texture sidecars and the art generator, ADR superseding ADR 0005's licence deferral, brand names out of UI strings with a test. Worker.
T4 S5: Accessibility pass (focus ring, contrast test, reduced motion, keyboard-only operation). After T2 (both touch index.html). Route decided after T2.
T5 S2: GitHub Actions Pages workflow. HIGH RISK item 5 (delivery): its own commit. Parent.
T6 S1, S9: Docs: README (play link, deploy, licence), plan status and M10 line, GLOSSARY onboarding terms, newcomer trial protocol `docs/newcomer-trial.md`. Parent.
T7 S1-S9: Independent verification (gentle-ai-verify, risk item 5), owner browser trial, then with the owner's go: make the repository public, enable Pages, PR, first deploy; owner runs the newcomer trial.

## Log
L1: "Si, hazlo, y luego vemos M10" (after the M9 merge, PR #4 squashed as 8260d1e).
L2: Owner answers: deployment "GitHub Pages desde este repositorio"; onboarding "Una pantalla de elección de dispositivo"; newcomer trial "Tú buscas a esa persona".
L3: Exploration map: no onboarding today (free flight at start, legend hidden); calibration already has a device-class step (radio/console), session-only; one inline <style> in index.html, focus ring only inside #calibration, one reduced-motion rule; only six generated PNG textures with provenance sidecars deferring the licence "while nothing is published"; no LICENSE; vite.config has no base and index.html loads `/src/app/main.ts`; no .github; UI tests are Node view-model tests plus index.html text assertions (no jsdom). The repository is PRIVATE and Pages is not enabled.
L4: Owner answers: visibility "Hacer público el repositorio"; licence "MIT para el código y CC-BY 4.0 para texturas".
