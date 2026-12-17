import { defineConfig, devices } from '@playwright/test';

// Tests end-to-end de la app: corren en Chromium con Firebase y Gemini simulados (sin red).
// Primera vez en un equipo nuevo: npx playwright install chromium
export default defineConfig({
  testDir: './tests/e2e',
  // Compila la app (modo test) en dist-test/ antes de ejecutar los tests
  globalSetup: './tests/e2e/global-setup.js',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // En CI: anotaciones en el PR + informe HTML que el workflow sube como artefacto si algo falla
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    trace: 'off',
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_PATH
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH }
      : {}
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }]
});
