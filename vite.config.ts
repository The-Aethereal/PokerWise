import { execSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

function commit(): string {
  try {
    return execSync("git rev-parse HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return "";
  }
}

// Only the names go into every download. The texts of a language are fetched when someone chooses it.
const LANGUAGES = "src/client/languages/";
const languages = readdirSync(LANGUAGES).map((file) => ({
  code: file.slice(0, -".json".length),
  name: (JSON.parse(readFileSync(LANGUAGES + file, "utf8")) as { languageName: string }).languageName,
}));

// Vite builds the site. Wrangler builds the Worker (wrangler.jsonc).
export default defineConfig({
  plugins: [react()],
  define: { __COMMIT__: JSON.stringify(commit()), __LANGUAGES__: JSON.stringify(languages) },
  // The security policy allows files from this site only, so nothing may be inlined as data:.
  build: { assetsInlineLimit: 0 },
});
