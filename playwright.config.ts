// Browser parity and performance tests (PLAN.md Phase 5). The web server builds
// the game with `--mode e2e` (production build + the window.__ob test hook) into
// node_modules/.e2e-dist, so the real /dist/ never contains the hook.
//
// Projects:
//   parity  every Phase 4 scenario, every flip read back from the canvas (parallel)
//   live    the real page and loop, then the performance budget; it runs after
//           parity so that no other test loads the CPU while it measures.
// `npx playwright test --project live --no-deps` runs only the live tests.
import { defineConfig, devices } from '@playwright/test';

const PORT = 4183;
const OUT = 'node_modules/.e2e-dist';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 900_000,
  workers: 4,
  reporter: [['list']],
  use: {
    ...devices['Desktop Chrome'],
    channel: 'chrome', // the installed Google Chrome (no Playwright browser download)
    baseURL: `http://localhost:${PORT}/`,
    viewport: { width: 800, height: 640 },
  },
  projects: [
    { name: 'parity', testMatch: 'parity.spec.ts', fullyParallel: true },
    { name: 'live', testMatch: ['app.spec.ts', 'perf.spec.ts'], dependencies: ['parity'], workers: 1 },
  ],
  webServer: {
    command:
      `npx vite build --mode e2e --outDir ${OUT} --emptyOutDir --logLevel warn && ` +
      `npx vite preview --mode e2e --outDir ${OUT} --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
