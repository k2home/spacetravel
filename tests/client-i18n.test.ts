import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { guideTopics } from "../src/client/content/guide.js";
import { shipTypes } from "../src/client/views/shipClasses.js";
import { hasTranslation, translateMessage } from "../src/client/preferences/PreferencesProvider.js";

function collectClientSourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return collectClientSourceFiles(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

describe("client localization", () => {
  it("translates every introduction and codex topic into English", () => {
    for (const topic of guideTopics) {
      for (const value of [topic.title, topic.summary, ...topic.details]) {
        expect(translateMessage("en", value), value).not.toBe(value);
      }
    }
  });

  it("translates core authentication, world and accessibility labels", () => {
    const labels = [
      "Anmeldung",
      "Sitzungsstatus konnte nicht geladen werden.",
      "Sternenkarte öffnen",
      "Ereignisübersicht",
      "Systemansicht öffnen",
      "Planetenoberfläche",
      "Zum Inhalt springen",
      "Einstellungen",
      "Top-Down-Schemata",
      "Aufklärer",
      "Fregatte",
    ];
    for (const label of labels) {
      expect(translateMessage("en", label), label).not.toBe(label);
    }
  });

  it("provides an English translation for every literal client translation key", () => {
    const keys = new Set<string>();
    const pattern = /\bt\(\s*("(?:\\.|[^"\\])*")/gs;
    for (const path of collectClientSourceFiles("src/client")) {
      const source = readFileSync(path, "utf8");
      for (const match of source.matchAll(pattern)) {
        keys.add(JSON.parse(match[1]!) as string);
      }
    }

    const missing = [...keys].filter((key) => !hasTranslation("en", key));
    expect(missing).toEqual([]);
  });

  it("translates the names and advice of all ship classes", () => {
    for (const { name, description } of shipTypes) {
      expect(hasTranslation("en", name), name).toBe(true);
      expect(hasTranslation("en", description), description).toBe(true);
    }
  });

  it("translates procedural world and ship labels into English", () => {
    const labels = [
      "red-dwarf",
      "yellow",
      "blue",
      "giant",
      "neutron",
      "rocky",
      "gas-giant",
      "ice",
      "ocean",
      "orbital-site",
      "settlement",
      "anomaly",
      "wreck",
      "Fels",
      "Staub",
      "Krater",
      "Eis",
      "Schnee",
      "Wasser",
      "Sand",
      "Vegetation",
      "Wolken",
      "Aufklärer",
      "Kurier",
      "Fregatte",
    ];
    for (const label of labels) {
      expect(hasTranslation("en", label), label).toBe(true);
    }
  });

  it("keeps German source text unchanged in the German locale", () => {
    expect(translateMessage("de", "Planetenoberfläche")).toBe("Planetenoberfläche");
    expect(translateMessage("de", "Ereignisübersicht")).toBe("Ereignisübersicht");
  });
});
