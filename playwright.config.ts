import { defineConfig, devices } from "@playwright/test";
process.loadEnvFile(".env.local");
const base = process.env.E2E_URL ?? "http://localhost:3000"; // point at a separate copy to keep test records out of your data
export default defineConfig({
  testDir: "e2e", timeout: 20000, fullyParallel: true, workers: 4, reporter: "line", outputDir: "test-results",
  use: { baseURL: base, channel: "chrome", trace: "retain-on-failure" },
  webServer: { command: "npm start", url: `${base}/login`, reuseExistingServer: true, stdout: "ignore" },
  projects: [{ name: "desktop", use: { ...devices["Desktop Chrome"], channel: "chrome" } }, { name: "phone", testMatch: /journeys/, use: { ...devices["Pixel 7"], channel: "chrome" } }],
});
