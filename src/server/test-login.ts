import type { Identity } from "./accounts";

/** Invented players for local tests. This file is left out of production builds; tests/unit/production-build.test.ts proves it. */
const NAMES = ["Test Aarav", "Test Bela", "Test Chirag", "Test Diya", "Test Eshan", "Test Farah"];

export function testPlayer(index: number): Identity | null {
  const name = NAMES[index - 1];
  return name ? { sub: `pokerwise-test-login-${index}`, email: `player${index}@test.iitr.ac.in`, name } : null;
}
