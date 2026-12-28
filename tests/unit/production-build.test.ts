import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

const MARKS = ["test-login", "Test Aarav", "test.iitr.ac.in"];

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
