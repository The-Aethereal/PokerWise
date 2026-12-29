import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-pool-workers";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      { test: { name: "unit", include: ["tests/unit/**/*.test.ts"], environment: "node", testTimeout: 30_000 } },
      {
        // Runs inside Cloudflare's own runtime with a real, temporary D1 database.
        plugins: [
          cloudflareTest(async () => ({
            wrangler: { configPath: "./wrangler.jsonc" },
            miniflare: { bindings: { TEST_MIGRATIONS: await readD1Migrations("migrations"), ADMIN_ID: "A" } },
          })),
        ],
        test: { name: "server", include: ["tests/server/**/*.test.ts"], testTimeout: 20_000 },
      },
    ],
  },
});
