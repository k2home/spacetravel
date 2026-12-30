import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

interface JournalEntry {
  readonly idx: number;
  readonly when: number;
  readonly tag: string;
}

describe("migration journal", () => {
  const journal = JSON.parse(readFileSync("migrations/meta/_journal.json", "utf8")) as {
    readonly entries: readonly JournalEntry[];
  };

  it("registers every SQL migration, because unregistered files are skipped silently", () => {
    const files = readdirSync("migrations")
      .filter((file) => file.endsWith(".sql"))
      .map((file) => file.replace(/\.sql$/, ""))
      .sort();
    expect(journal.entries.map((entry) => entry.tag)).toEqual(files);
  });

  it("orders migrations by index and strictly increasing timestamp", () => {
    journal.entries.forEach((entry, position) => {
      expect(entry.idx).toBe(position);
      expect(entry.when).toBeGreaterThan(journal.entries[position - 1]?.when ?? 0);
    });
  });
});
