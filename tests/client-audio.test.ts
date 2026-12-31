import { describe, expect, it } from "vitest";
import { chords, effectFor, gainFor, sceneFor } from "../src/client/audio/model.js";
import { apiRequest, onCommand } from "../src/client/api/http.js";

describe("game audio", () => {
  it("gives every place its own atmosphere", () => {
    expect(["/", "/ships", "/planet", "/market", "/galaxy", "/crew/plan"].map(sceneFor)).toEqual([
      "ship",
      "ship",
      "planet",
      "station",
      "space",
      "ship",
    ]);
    expect(sceneFor("/planetary")).toBe("ship");
  });

  it("matches the most specific command first", () => {
    expect(effectFor("/api/navigation/start")).toBe("launch");
    expect(effectFor("/api/navigation/refuel")).toBe("confirm");
    expect(effectFor("/api/shipyard/ships/repair")).toBe("build");
    expect(effectFor("/api/shipyard/ships")).toBe("trade");
    expect(effectFor("/api/notifications/read")).toBeNull();
    expect(effectFor("/api/anything")).toBe("confirm");
  });

  it("keeps volumes within bounds and chords audible", () => {
    expect([gainFor(-5), gainFor(50), gainFor(200)]).toEqual([0, 0.25, 1]);
    expect(chords.flat().every((note) => note > 40 && note < 1_000)).toBe(true);
  });

  it("reports commands with their result, but no reading", async () => {
    const heard: Array<[string, boolean]> = [];
    const stop = onCommand((path, accepted) => heard.push([path, accepted]));
    const answer = (status: number) => async () => new Response("{}", { status });
    await apiRequest("/a", {}, answer(200));
    await apiRequest("/b", { method: "POST" }, answer(200));
    await expect(apiRequest("/c", { method: "POST" }, answer(409))).rejects.toThrow();
    stop();
    await apiRequest("/d", { method: "POST" }, answer(200));
    expect(heard).toEqual([
      ["/b", true],
      ["/c", false],
    ]);
  });
});
