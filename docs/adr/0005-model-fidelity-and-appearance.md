# Keep three.js and make appearance measurable

The aircraft model stays in this repository's procedural pipeline and on three.js in the browser; a
native engine (Unreal Engine 5, or any DCC-first pipeline) is rejected for now, because the model's
value is that it is generated from the aircraft's own dimensions and measured against the owner's
drawings, and an engine migration would cost both. The visual ceiling came not from the renderer but
from the "text only" rule in `scene-terrain.md` (S8), so that rule is narrowed: the airframe may carry
versioned image assets with provenance and licence, while the airfield stays code-generated.

Surfacing is generated in code first — smooth normals by angle, bevels, subdivision, UVs and
code-authored maps — and Blender is a per-piece escape hatch, not the source of truth: a piece that
loses the measuring instrument has to earn its place.

## Consequences

- "Looks wrong" becomes a number: adjacent-face-normal angle, UV coverage and texel density, silhouette
  IoU and shaded goldens, with a software rasteriser in `tools/` so that no GPU and no new dependency
  are needed. **Edge distance against the drawings is not built**: the reference images are not
  versioned, so the metric would only ever run on the owner's machine, and a metric that cannot run in
  the repository is not a metric.
- S8 of `scene-terrain.md` must be amended, and the architecture test that enforces it relaxed for the
  airframe only.
- Licences are deferred while nothing is published, and must be settled before any public release.
- **Superseded in part by `0006-publication-licence.md`**: the licences are settled — MIT for the
  code and CC-BY 4.0 for the airframe's textures — and that deferral is history.
