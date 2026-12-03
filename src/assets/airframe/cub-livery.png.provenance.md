# cub-livery.png

- generator: `tools/art/generate.ts`
- pixels: `src/render/airframe.ts` (`airframeTextureRasters`, livery kind)
- size: 2048 x 2048, 8-bit RGB
- commit: a2a5460bd4ff5e615e1fe33c8bb869993236bdfa
- sha256: fe3eb41da7bcc0dcae2881a8288683d9272aa716ba2c7893ad25e5de349546dd
- reproducible: yes — the same profile and generator produce these exact bytes
- third-party: **none**. No photograph, drawing, scan, font file or third-party texture is
  embedded. The livery scheme, the registration and the panel lines are declared in
  `src/render/geometry.ts` and painted by the repository, and the 5x7 glyphs are the table in
  `src/render/airframe.ts`.
- licence: the simulator-rc repository's own; no separate licence is granted (S5 of
  `odd/tasks/realism-pass.md`: licences are deferred while nothing is published and must be
  settled before any public release).
