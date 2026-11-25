import { defineConfig } from 'vitest/config';

/**
 * Config for `npm run sign-off`, the §7 verification table in
 * `docs/calibration/ranger-v2-1220.md`.
 *
 * The report is a vitest entry and not a plain script because `node` cannot
 * import `src/**` directly: the sources use extensionless imports. This config
 * includes only `tools/sign-off/report.test.ts`, so the normal suite
 * (`vitest.config.ts`, `tests/**`) never picks the report up and `npm test`
 * keeps reporting exactly the tests it reported before.
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tools/sign-off/report.test.ts'],
  },
});
