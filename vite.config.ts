import { execSync } from "node:child_process";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

function commit(): string {
  try {
    return execSync("git rev-parse HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return "";
  }
}

// Vite builds the site. Wrangler builds the Worker (wrangler.jsonc).
export default defineConfig({
  plugins: [react()],
  define: { __COMMIT__: JSON.stringify(commit()) },
  // The security policy allows files from this site only, so nothing may be inlined as data:.
  build: { assetsInlineLimit: 0 },
});
