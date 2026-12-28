/**
 * Who may sign in. Runs only after the token's signature, audience, issuer and expiry are verified.
 * Both the email domain and Google's `hd` claim must point to IIT Roorkee.
 */
export type Eligibility = { ok: true } | { ok: false; reason: "not_iitr" | "hd_mismatch" | "unverified" };

const LABEL = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;
const BASE = ["iitr", "ac", "in"];

/** Splits a domain into labels, or returns null if it is not a plain domain name. */
function labels(domain: string): string[] | null {
  const parts = domain.toLowerCase().split(".");
  return parts.every((p) => LABEL.test(p)) ? parts : null;
}

function endsInIitr(parts: string[]): boolean {
  return BASE.every((label, i) => parts[parts.length - BASE.length + i] === label);
}

export function emailDomain(email: string): string | null {
  const pieces = email.split("@");
  if (pieces.length !== 2 || !pieces[0]) return null;
  return labels(pieces[1]!)?.join(".") ?? null;
}

/** A department address such as ee.iitr.ac.in. The bare iitr.ac.in is not one (brief, section 2). */
export function isDepartmentDomain(domain: string): boolean {
  const parts = labels(domain);
  return parts !== null && parts.length > BASE.length && endsInIitr(parts);
}

export function isIitrHostedDomain(hd: unknown): boolean {
  if (typeof hd !== "string") return false;
  const parts = labels(hd);
  return parts !== null && parts.length >= BASE.length && endsInIitr(parts);
}

export function checkEligibility(claims: Record<string, unknown>): Eligibility {
  const email = claims["email"];
  const domain = typeof email === "string" ? emailDomain(email) : null;
  if (!domain || !isDepartmentDomain(domain)) return { ok: false, reason: "not_iitr" };
  if (claims["email_verified"] !== true) return { ok: false, reason: "unverified" };
  if (!isIitrHostedDomain(claims["hd"])) return { ok: false, reason: "hd_mismatch" };
  return { ok: true };
}
