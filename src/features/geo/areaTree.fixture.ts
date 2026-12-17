// Tests only: puts areas in the area tree as the geo Master Data lists would (each code under its parent). The app never
// derives a parent from a code; these fixtures use ET codes whose parent is their prefix, as the sample data does.
import { addAreaRows, resetAreaNames } from "@/features/masterData";

type Level = "region" | "zone" | "woreda" | "kebele";
const levelOf = (code: string): Level => (code.length === 4 ? "region" : code.length === 6 ? "zone" : code.length === 8 ? "woreda" : "kebele");
const parentOf = (code: string, level: Level): string => (level === "region" ? "ET" : code.slice(0, level === "kebele" ? 8 : code.length - 2));

/** Resets the tree, then adds these ET codes (and the areas above them) as read from their parents' lists. */
export function seedAreaTree(codes: string[]): void {
  resetAreaNames();
  const all = new Set<string>();
  for (const code of codes) for (const len of [4, 6, 8, code.length]) if (code.length >= len) all.add(code.slice(0, len));
  for (const code of [...all].sort((a, b) => a.length - b.length)) {
    const level = levelOf(code);
    const parent = parentOf(code, level);
    addAreaRows(level, parent, [{ code, name: `Name ${code}`, parent }]);
  }
}
