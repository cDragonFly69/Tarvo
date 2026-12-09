import { defineConfig } from '@stablyai/playwright-test'

// Uses existing Electron and Rust builds; does not install, build, or use the ordinary E2E global setup.
// From the checkout root: pnpm exec playwright test -c tests/playwright.rust-usage.config.ts
export default defineConfig({
  testDir: './e2e/desktop/electron-runtime',
  testMatch: 'rust-usage-log.e2e.ts',
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 }
})
