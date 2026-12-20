import { defineConfig, devices } from '@playwright/test';

// End-to-end play test: the production build, served locally, driven through
// WebKit with an iPhone profile (the nearest automated stand-in for Safari on
// the owner's phone). Port 4174, because 4173 is the owner's own preview server.
const PORT = 4174;
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env;
const isCI = Boolean(env?.CI);
const prebuilt = env?.E2E_PREBUILT === '1';
const preview = `pnpm preview --port ${PORT} --strictPort --bypass-lock`;

export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: '**/*.spec.ts',
  // The game renders WebGL on the CPU in headless browsers; one at a time keeps it steady.
  fullyParallel: false,
  workers: 1,
  // On CI a test that fails is tried twice more: the shared runners are slow and a few
  // play tests race walking villagers or short-lived messages. A test that passes on
  // a retry is reported as flaky, so it still shows up to be made steady.
  retries: isCI ? 2 : 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: isCI ? [['list'], ['blob']] : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: `http://localhost:${PORT}/`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
  },
  projects: [
    // Held upright (or rotation lock on): the game turns its stage a quarter
    // (src/ui/stage.ts), so this plays the turned layout.
    {
      name: 'iphone-webkit',
      use: { ...devices['iPhone 17'], browserName: 'webkit' },
    },
    // Held sideways: the same game, not turned.
    {
      name: 'iphone-webkit-landscape',
      use: { ...devices['iPhone 17 landscape'], browserName: 'webkit' },
    },
  ],
  webServer: {
    // --bypass-lock: Vite allows one preview server per project folder, and on
    // the MacBook the owner's phone-test server may already be running on 4173.
    // On CI the build job produces dist/ once and sets E2E_PREBUILT=1 so each
    // shard serves it without rebuilding.
    command: prebuilt ? preview : `pnpm build && ${preview}`,
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: false,
    timeout: 180_000,
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
