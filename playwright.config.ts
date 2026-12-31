import { defineConfig, devices } from "@playwright/test";

// End-to-end tests: a browser plays through practice games, on a computer-sized and a phone-sized
// screen. They use their own development server on port 3100, so they don't disturb one on the
// usual port.
export default defineConfig({
  testDir: "packages/web/e2e",
  timeout: 300_000,
  use: { baseURL: "http://localhost:3100" },
  projects: [
    { name: "computer", use: { ...devices["Desktop Chrome"] } },
    { name: "phone", use: { ...devices["Desktop Chrome"], viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  ],
  webServer: {
    command: "npm run dev -w @pinochle/web -- --port 3100 --strictPort --bypass-lock",
    url: "http://localhost:3100",
    reuseExistingServer: false,
  },
});
