import { defineConfig } from "@playwright/test";

const PORT = 8799;

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  workers: 6,
  timeout: 30_000,
  use: { baseURL: `http://localhost:${PORT}`, browserName: "chromium" },
  webServer: {
    command: `bash scripts/test-server.sh ${PORT}`,
    url: `http://localhost:${PORT}/api/me`,
    timeout: 60_000,
    reuseExistingServer: false,
  },
});
