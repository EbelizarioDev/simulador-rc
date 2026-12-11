# Publish under MIT for the code and CC-BY 4.0 for the textures

The repository is published under **two permissive licences, split by what the file is**: the
source code, the data files and the documentation are **MIT** (`LICENSE` at the repository root,
copyright EbelizarioDev, 2026), and the six generated airframe images under
`src/assets/airframe/` are **CC-BY 4.0**.

The reason is the owner's, and it is a product decision rather than a legal one: the project is
meant to be reused and forked — "permisivas, cualquiera puede reutilizarlas citando la autoría"
(S6 of `odd/tasks/polish-delivery.md`). MIT gives a teacher or a fork every freedom with no
paperwork beyond keeping the notice, and CC-BY 4.0 does the same for the images while keeping the
one thing a licence can still ask for: credit. A copyleft licence would have protected nothing the
project wants protected and would have blocked the reuse it exists to allow; a "no licence" default
is the position this ADR replaces, and it left a public repository where nobody could legally copy
anything.

**This supersedes part of ADR 0005.** That record deferred the licence question — "licences are
deferred while nothing is published, and must be settled before any public release" — because the
repository was private and the question had no consequence yet. M10 publishes it, so the deferral
has expired and the answer is the one above. Everything else 0005 decided (three.js, the procedural
pipeline, the narrow text-only exception for the airframe's images, the measurable appearance work)
stands unchanged.

## Considered Options

- **MIT for everything, images included (rejected)**: simplest, but it would let the airframe's
  textures be lifted with no credit at all, and the one thing the owner asked a licence to carry
  was the attribution line.
- **CC-BY 4.0 for everything (rejected)**: it puts an attribution requirement on code, which every
  fork and every copy must then satisfy; MIT is what makes `npm`-style reuse frictionless.
- **MIT code + CC-BY 4.0 textures (chosen)**: each licence does the job it is good at — MIT for
  the thing people run, CC-BY for the thing people see — and both are permissive, so a fork is
  always allowed.
- **A copyleft or non-commercial licence (rejected)**: neither protects anything this project
  needs protected, and both contradict S6's "cualquiera puede reutilizarlas".

## Consequences

- `LICENSE` holds the MIT text with the copyright line the git history's author gives, plus a
  short note that the airframe's textures are CC-BY 4.0 and the attribution line to cite.
- `package.json` declares `"license": "MIT"`, so a package manager reads the same answer the file
  does.
- Every `src/assets/airframe/*.png.provenance.md` sidecar states `licence: **CC-BY 4.0**` and the
  attribution line, and `tools/art/generate.ts` writes exactly that text, so a regenerated sidecar
  is byte-identical to the committed one (`tests/render/airframe.test.ts`).
- The ruling is per **file kind**, not per directory: a future non-image asset added under
  `src/assets/` is MIT unless a sidecar says otherwise, and no asset may ship without one.
- The licence names no aircraft manufacturer and grants no rights in anybody's hardware brand,
  which is the same line R8 draws for the UI (`tests/render/brand-names.test.ts`).
