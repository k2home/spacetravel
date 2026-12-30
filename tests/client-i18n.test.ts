import { describe, expect, it } from "vitest";
import { guideTopics } from "../src/client/content/guide.js";
import { translateMessage } from "../src/client/preferences/PreferencesProvider.js";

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

  it("keeps German source text unchanged in the German locale", () => {
    expect(translateMessage("de", "Planetenoberfläche")).toBe("Planetenoberfläche");
    expect(translateMessage("de", "Ereignisübersicht")).toBe("Ereignisübersicht");
  });
});
