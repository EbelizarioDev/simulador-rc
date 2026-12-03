# ranger-roughness.png

- generator: `tools/art/generate.ts`
- pixels: `src/render/airframe.ts` (`airframeTextureRasters`, roughness kind)
- size: 1024 x 1024, 8-bit RGB
- commit: a2a5460bd4ff5e615e1fe33c8bb869993236bdfa
- sha256: cf9eec1822c26a7d5c0bdeead9e967d6521b488a7fc066a0f418667da9a22401
- reproducible: yes — the same profile and generator produce these exact bytes
- third-party: **none**. No photograph, drawing, scan, font file or third-party texture is
  embedded. The livery scheme, the registration and the panel lines are declared in
  `src/render/geometry.ts` and painted by the repository, and the 5x7 glyphs are the table in
  `src/render/airframe.ts`.
- licence: the simulator-rc repository's own; no separate licence is granted (S5 of
  `odd/tasks/realism-pass.md`: licences are deferred while nothing is published and must be
  settled before any public release).
