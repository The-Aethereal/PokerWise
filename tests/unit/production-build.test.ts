import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

const MARKS = ["test-login", "Aarav", "test.iitr.ac.in"];

function workerCode(...flags: string[]): string {
  const out = mkdtempSync(join(tmpdir(), "pokerwise-"));
  try {
    mkdirSync("dist", { recursive: true });
    execFileSync("npx", ["wrangler", "deploy", "--dry-run", "--outdir", out, ...flags], { stdio: "pipe" });
    const code = readdirSync(out).filter((f) => f.endsWith(".js")).map((f) => readFileSync(join(out, f), "utf8")).join("\n");
    expect(code).toContain("/auth/google/callback"); // the build really holds the app
    return code;
  } finally {
    rmSync(out, { recursive: true });
  }
}

it("leaves the fake-player login out of the production build", () => {
  const code = workerCode();
  for (const mark of MARKS) expect(code).not.toContain(mark);
});

it("would notice the fake-player login if it were there", () => {
  const code = workerCode("--define", "__TEST_LOGIN__:true");
  for (const mark of MARKS) expect(code).toContain(mark);
});

it("keeps the first download small, and out of it every language but English", () => {
  const out = mkdtempSync(join(tmpdir(), "pokerwise-site-"));
  try {
    execFileSync("npx", ["vite", "build", "--outDir", out, "--logLevel", "error"], { stdio: "pipe", env: { ...process.env, NODE_ENV: "production" } });
    const page = readFileSync(join(out, "index.html"), "utf8");
    const first = [...page.matchAll(/(?:src|href)="\/(assets\/[^"]+\.js)"/g)].map(([, file]) => readFileSync(join(out, file!), "utf8")).join("\n");
    expect(first).toContain("Skip to content");
    for (const language of readdirSync("src/client/languages").filter((f) => f !== "en.json")) {
      const texts = JSON.parse(readFileSync(join("src/client/languages", language), "utf8")) as Record<string, string>;
      expect(first, language).not.toContain(texts["welcome.title"]);
      expect(first, language).toContain(texts.languageName);
    }
    expect(gzipSync(first).length).toBeLessThan(150_000);
  } finally {
    rmSync(out, { recursive: true });
  }
});
