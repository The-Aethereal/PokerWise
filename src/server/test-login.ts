import type { Identity } from "./accounts";

/** Invented players for local tests. This file is left out of production builds; tests/unit/production-build.test.ts proves it. */
const NAMES = ["Aarav", "Bela", "Chirag", "Diya", "Eshan", "Farah", "Gaurav", "Hema", "Imran", "Jaya", "Kabir", "Leela", "Mohan", "Nisha", "Omkar", "Priya", "Qasim", "Ritu", "Sahil", "Tara", "Uday", "Vani", "Wasim", "Yash", "Zoya", "Anil", "Bina", "Charu", "Dev", "Esha", "Firoz", "Gita", "Harsh", "Isha", "Jatin", "Kavya", "Lalit", "Meera", "Nitin", "Ojas", "Pooja", "Ann", "Ben", "Cai", "Dara", "Eli", "Finn", "Gus", "Hana", "Ivo", "Jo", "Kit", "Lea"];

export function testPlayer(index: number): Identity | null {
  const name = NAMES[index - 1] ?? (index > NAMES.length && index < 100 ? `Player ${index}` : undefined);
  return name ? { id: `test-player-${index}`, sub: `pokerwise-test-login-${index}`, email: `player${index}@test.iitr.ac.in`, name: `Test ${name}` } : null;
}
