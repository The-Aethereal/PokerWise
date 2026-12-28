import { describe, expect, it } from "vitest";
import { cleanNickname } from "../../src/shared/nickname";
import { checkEligibility } from "../../src/server/eligibility";
import { isAdminEmail } from "../../src/server/accounts";

const good = { email: "invented.person@ee.iitr.ac.in", email_verified: true, hd: "iitr.ac.in" };

describe("who may sign in", () => {
  it.each([
    good,
    { ...good, hd: "ee.iitr.ac.in" },
    { ...good, email: "Invented.Person@CS.IITR.AC.IN", hd: "IITR.ac.in" },
    { ...good, email: "a@a-very-long-department-name-indeed.iitr.ac.in" },
    { ...good, email: "a@lab.cs.iitr.ac.in" },
  ])("accepts %o", (claims) => expect(checkEligibility(claims)).toEqual({ ok: true }));

  it.each([
    "invented.person@gmail.com",
    "invented.person@iitr.ac.in", // the brief asks for a department part
    "invented.person@eviliitr.ac.in",
    "invented.person@ee.iitr.ac.in.evil.com",
    "invented.person@iitr.ac.in.evil.com",
    "ee.iitr.ac.in@gmail.com",
    "a@ee.iitr.ac.in@gmail.com",
    "a@gmail.com@ee.iitr.ac.in",
    "a@.iitr.ac.in",
    "a@ee..iitr.ac.in",
    "a@ee.iitr.ac.in.",
    "a@ee.iitr.ac.in\n",
    "a@ee.ııtr.ac.in",
    "@ee.iitr.ac.in",
    "ee.iitr.ac.in",
    "",
    undefined,
    ["a@ee.iitr.ac.in"],
  ])("refuses the address %o", (email) => expect(checkEligibility({ ...good, email })).toEqual({ ok: false, reason: "not_iitr" }));

  it.each([undefined, null, "", "gmail.com", "eviliitr.ac.in", "iitr.ac.in.evil.com", "ac.in", true, ["iitr.ac.in"]])(
    "refuses the hd claim %o",
    (hd) => expect(checkEligibility({ ...good, hd })).toEqual({ ok: false, reason: "hd_mismatch" }),
  );

  it.each([false, "true", undefined, 1])("refuses email_verified = %o", (email_verified) =>
    expect(checkEligibility({ ...good, email_verified })).toEqual({ ok: false, reason: "unverified" }),
  );
});

describe("admin list", () => {
  it("matches whole addresses only, and nobody when unset", () => {
    expect(isAdminEmail("a@ee.iitr.ac.in", " x@cs.iitr.ac.in, A@ee.iitr.ac.in ")).toBe(true);
    expect(isAdminEmail("a@ee.iitr.ac.in", "aa@ee.iitr.ac.in")).toBe(false);
    expect(isAdminEmail("a@ee.iitr.ac.in", undefined)).toBe(false);
    expect(isAdminEmail("", ",")).toBe(false);
  });
});

describe("nicknames", () => {
  it.each([
    ["  Ace   High ", "Ace High"],
    ["", null],
    ["   ", null],
    ["क्षत्रिय", "क्षत्रिय"],
    ["👨‍👩‍👧‍👦", "👨‍👩‍👧‍👦"],
    ["क्षि".repeat(10), "क्षि".repeat(10)],
  ])("cleans %o", (input, value) => expect(cleanNickname(input)).toEqual({ ok: true, value }));

  it.each(["a\u202eb", "a\u200bb", "a\u0000", "a\nb", "\u200d", "\ufeffx"])("refuses hidden characters in %j", (input) =>
    expect(cleanNickname(input)).toEqual({ ok: false, problem: "bad_characters" }),
  );

  it("limits length, including stacked marks", () => {
    expect(cleanNickname("a".repeat(20)).ok).toBe(true);
    expect(cleanNickname("a".repeat(21))).toEqual({ ok: false, problem: "too_long" });
    expect(cleanNickname("a" + "\u0301".repeat(300))).toEqual({ ok: false, problem: "too_long" });
  });
});
