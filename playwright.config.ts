import { defineConfig } from "@playwright/test";

const server = (port: number) => ({
  command: `bash scripts/test-server.sh ${port}`,
  url: `http://localhost:${port}/api/me`,
  timeout: 60_000,
  reuseExistingServer: false,
});
const at = (port: number) => ({ baseURL: `http://localhost:${port}`, browserName: "chromium" as const, actionTimeout: 8_000, screenshot: "only-on-failure" as const });

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  workers: 5, // several tests open six browsers each
  timeout: 30_000,
  projects: [
    { name: "app", testIgnore: "ledger.spec.ts", use: at(8799) },
    // Closing a semester needs a club with no other games running, so these tests get a site of their own.
    { name: "ledger", testMatch: "ledger.spec.ts", use: at(8800) },
  ],
  webServer: [server(8799), server(8800)],
});
