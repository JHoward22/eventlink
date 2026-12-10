import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// EventLink is a standalone copy of Covert Tickets. It must never point at the
// Covert shared Supabase project or link back to Covert OS / Lovable hosting.
const root = path.resolve(__dirname, "../..");
const FORBIDDEN = [
  // The Covert shared Supabase project ref, split so this file never matches itself.
  ["dmutcdvq", "cmchoqqvaftg"].join(""),
  ["lovable", ".dev"].join(""),
  ["lovable", ".app"].join(""),
];
const SCANNED = ["src", "supabase", "public", "vite.config.ts", "package.json", ".env.example"];
const SKIP_DIRS = new Set(["node_modules", ".temp", ".branches"]);
const TEXT = /\.(ts|tsx|js|mjs|json|toml|sql|md|html|css|webmanifest|example)$/;

function files(entry: string): string[] {
  const full = path.join(root, entry);
  if (!statSync(full, { throwIfNoEntry: false })) return [];
  if (statSync(full).isFile()) return [full];
  return readdirSync(full, { withFileTypes: true }).flatMap((d) =>
    d.isDirectory()
      ? SKIP_DIRS.has(d.name)
        ? []
        : files(path.join(entry, d.name))
      : TEXT.test(d.name)
        ? [path.join(full, d.name)]
        : [],
  );
}

describe("EventLink stays standalone", () => {
  it("never references the Covert shared database or Lovable hosting", () => {
    const hits: string[] = [];
    for (const file of SCANNED.flatMap(files)) {
      const text = readFileSync(file, "utf8");
      for (const needle of FORBIDDEN) {
        if (text.includes(needle)) hits.push(`${path.relative(root, file)}: ${needle}`);
      }
    }
    expect(hits).toEqual([]);
  }, 60_000);
});
