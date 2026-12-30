import { describe, expect, it } from "vitest";
import { filterGuideTopics, guideTopics } from "../src/client/content/guide.js";

describe("tutorial and codex content", () => {
  it("covers the nine approved introduction topics", () => {
    expect(guideTopics).toHaveLength(9);
    expect(guideTopics.map((topic) => topic.id)).toEqual([
      "ships",
      "navigation",
      "resources",
      "trade",
      "missions",
      "crew",
      "bases",
      "automation",
      "security",
    ]);
  });

  it("filters localized topics and returns all topics for an empty query", () => {
    expect(
      filterGuideTopics("reise", (value) => value, "de-DE").map((topic) => topic.id),
    ).toContain("navigation");
    expect(
      filterGuideTopics(
        "travel",
        (value) => value.replace("Reisen und Sternenkarte", "Travel and star map"),
        "en-US",
      ).map((topic) => topic.id),
    ).toContain("navigation");
    expect(filterGuideTopics("not-a-topic", (value) => value, "en-US")).toEqual([]);
    expect(filterGuideTopics("  ", (value) => value, "de-DE")).toHaveLength(9);
  });

  it("provides a summary, detailed guidance and an in-app destination for every topic", () => {
    for (const topic of guideTopics) {
      expect(topic.title.length).toBeGreaterThan(0);
      expect(topic.summary.length).toBeGreaterThan(0);
      expect(topic.details.length).toBeGreaterThan(0);
      expect(topic.route.startsWith("/")).toBe(true);
    }
  });
});
