import { describe, expect, it } from "vitest";
import { guideTopics } from "../src/client/content/guide.js";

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

  it("provides a summary, detailed guidance and an in-app destination for every topic", () => {
    for (const topic of guideTopics) {
      expect(topic.title.length).toBeGreaterThan(0);
      expect(topic.summary.length).toBeGreaterThan(0);
      expect(topic.details.length).toBeGreaterThan(0);
      expect(topic.route.startsWith("/")).toBe(true);
    }
  });
});
