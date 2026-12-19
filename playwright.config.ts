import { defineConfig, devices } from '@playwright/test';

// End-to-end play test: the production build, served locally, driven through
// WebKit with an iPhone profile (the nearest automated stand-in for Safari on
// the owner's phone). Port 4174, because 4173 is the owner's own preview server.
const PORT = 4174;

export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: '**/*.spec.ts',
  // The game renders WebGL on the CPU in headless browsers; one at a time keeps it steady.
  fullyParallel: false,
  workers: 1,
  // A flaky test is worse than none: a failure must show, not be retried away.
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: `http://localhost:${PORT}/`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
  },
  projects: [
    {
      name: 'iphone-webkit',
      use: { ...devices['iPhone 17'], browserName: 'webkit' },
    },
  ],
  webServer: {
    command: `pnpm build && pnpm preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: false,
    timeout: 180_000,
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
