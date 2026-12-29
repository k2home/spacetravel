import { describe, expect, it } from "vitest";

import { project } from "../src/index.js";

describe("Projektgrundlage", () => {
  it("stellt stabile Projektmetadaten bereit", () => {
    expect(project.name).toBe("SpaceTravel");
    expect(project.version).toMatch(/^\d+\.\d+\.\d+$/);
  });
});
