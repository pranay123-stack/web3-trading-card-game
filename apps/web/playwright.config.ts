import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end configuration.
 *
 * The suite runs against a *real* stack: a local anvil chain with the contracts
 * deployed, the Fastify server, and a Next dev server started with the E2E flag
 * so the mock wallet connector is registered. Nothing is stubbed — the
 * signatures anvil produces are real EIP-191 signatures the server verifies
 * normally, and the transactions are real transactions.
 *
 * Serial by design: the tests share one chain and one database, and matchmaking
 * is global state.
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  timeout: 120_000,
  expect: { timeout: 20_000 },
  reporter: process.env.CI ? [['github'], ['list']] : [['list']],

  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://127.0.0.1:3210',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
    actionTimeout: 20_000,
  },

  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],

  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: 'pnpm exec next dev --port 3210',
        port: 3210,
        reuseExistingServer: !process.env.CI,
        timeout: 180_000,
        env: {
          NEXT_PUBLIC_E2E: 'true',
          NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL ?? 'http://127.0.0.1:4200',
          NEXT_PUBLIC_WS_URL: process.env.NEXT_PUBLIC_WS_URL ?? 'ws://127.0.0.1:4200',
          NEXT_PUBLIC_CHAIN_ID: '31337',
          NEXT_PUBLIC_RPC_URL: 'http://127.0.0.1:8545',
        },
      },
});
