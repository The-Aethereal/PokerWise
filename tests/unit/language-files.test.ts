import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "@babel/parser";
import { expect, it } from "vitest";

const LANGUAGES = "src/client/languages";
const read = (file: string) => JSON.parse(readFileSync(join(LANGUAGES, file), "utf8")) as Record<string, string>;
const english = read("en.json");
const blanks = (text: string) => [...text.matchAll(/\{\w+\}/g)].map(String).sort();
const files = (dir: string) => readdirSync(dir, { recursive: true, encoding: "utf8" }).map((f) => join(dir, f));

it.each(readdirSync(LANGUAGES))("%s has only known keys and the same blanks as English", (file) => {
  for (const [key, text] of Object.entries(read(file))) {
    expect(english, key).toHaveProperty([key]);
    expect(blanks(text), key).toEqual(blanks(english[key]!));
  }
});

it("links poker words only to entries that exist, in every language", () => {
  for (const file of readdirSync(LANGUAGES)) {
    for (const [key, text] of Object.entries(read(file))) {
      for (const [, term] of text.matchAll(/\[\[(\w+)/g)) expect(english, `${file} ${key}`).toHaveProperty([`term.${term}.name`]);
    }
  }
});

it.each(readdirSync(LANGUAGES))("%s is complete and has no currency symbols", (file) => {
  const texts = read(file);
  expect(Object.keys(english).filter((key) => !texts[key]?.trim())).toEqual([]);
  for (const [key, text] of Object.entries(texts)) expect(text, key).not.toMatch(/\p{Sc}/u);
});

it("uses no currency symbols or money words", () => {
  for (const [key, text] of Object.entries(english)) {
    expect(text, key).not.toMatch(/[\p{Sc}]|\b(money|cash|pay|paid|payment|rupees?|deposit|withdraw|settle|gambl\w*)\b/iu);
  }
});

/** Text a person would see or hear, written straight into a component. */
function writtenText(code: string): string[] {
  const found: string[] = [];
  const spoken = new Set(["aria-label", "title", "alt", "placeholder"]);
  const visit = (node: any): void => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) return node.forEach(visit);
    if (node.type === "JSXText" && /\p{L}/u.test(node.value)) found.push(node.value.trim());
    if (node.type === "JSXAttribute" && spoken.has(node.name.name) && node.value?.type === "StringLiteral") found.push(node.value.value);
    if (node.type === "JSXExpressionContainer" && node.expression.type === "StringLiteral" && /\p{L}/u.test(node.expression.value)) found.push(node.expression.value);
    for (const key in node) if (key !== "loc") visit(node[key]);
  };
  visit(parse(code, { sourceType: "module", plugins: ["typescript", "jsx"] }).program);
  return found.filter((text) => text !== "");
}

it("keeps interface text out of components", () => {
  expect(writtenText(`<p title="Hi">Hello {"you"}</p>`)).toEqual(expect.arrayContaining(["Hi", "Hello", "you"]));
  for (const file of files("src/client").filter((f) => f.endsWith(".tsx"))) {
    expect(writtenText(readFileSync(file, "utf8")), file).toEqual([]);
  }
});

it("defines colours only in the token file", () => {
  for (const file of files("src/client").filter((f) => /\.(css|tsx|ts)$/.test(f) && !f.endsWith("tokens.css") && !f.endsWith("icons.tsx"))) {
    expect(readFileSync(file, "utf8").match(/#[0-9a-f]{3,8}\b(?!["'])|(?<=["' ])#[0-9a-f]{6}\b|rgba?\(|hsl\(/gi), file).toBeNull();
  }
});

it("keeps the server's validation library out of the browser", () => {
  // It is large, and it tries to build code from text, which the security policy forbids.
  for (const file of files("src/client").filter((f) => /\.tsx?$/.test(f))) {
    expect(readFileSync(file, "utf8"), file).not.toMatch(/import (?!type)[^;]*shared\/(games|ledger-api)"/);
  }
});
