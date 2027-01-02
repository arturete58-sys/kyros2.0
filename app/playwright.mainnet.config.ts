import { defineConfig, devices } from '@playwright/test';

// The mainnet build with a made-up configuration (e2e-mainnet/config.ts) and a made-up network: no request
// reaches Stellar and nothing is ever sent. Build it first: VITE_KYROS_NETWORK=mainnet npm run build -- --outDir dist-mainnet
// Another port and build, to run several days at the same time.
const port = process.env.KYROS_E2E_PORT ?? '4174', dist = process.env.KYROS_E2E_DIST ?? 'dist-mainnet';
export default defineConfig({
  testDir: 'e2e-mainnet',
  timeout: 120_000,
  expect: { timeout: 20_000 },
  reporter: process.env.CI ? [['github'], ['list']] : [['list']],
  use: {
    baseURL: `http://localhost:${port}/kyros2.0/`,
    ...devices['Pixel 7'],
    locale: 'es-ES',
    launchOptions: process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {},
    // Every request must go through the routes below, so none is answered from the app's own cache.
    serviceWorkers: 'block',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: `npx vite preview --outDir ${dist} --port ${port} --strictPort`,
    url: `http://localhost:${port}/kyros2.0/`,
    reuseExistingServer: !process.env.CI,
  },
});
