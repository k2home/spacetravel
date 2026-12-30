import { describe, expect, it, vi } from "vitest";
import type { Sql } from "postgres";
import { GalaxyWorldService } from "../src/server/world/service.js";

describe("personal world progress", () => {
  it("returns only discoveries belonging to the requested account", async () => {
    const unsafe = vi.fn().mockResolvedValue([
      {
        system_id: "sys_0123456789abcdef0123456789abcdef",
        discovered_at: "2026-12-30T12:00:00.000Z",
        first_discoverer: true,
        player_name: "Pilot",
      },
    ]);
    const service = new GalaxyWorldService(
      { unsafe } as unknown as Sql,
      "test-galaxy-seed-that-is-long-enough",
    );

    await expect(service.getPlayerDiscoveries("account-1")).resolves.toEqual([
      {
        systemId: "sys_0123456789abcdef0123456789abcdef",
        discoveredAt: "2026-12-30T12:00:00.000Z",
        discovererName: "Pilot",
        firstDiscoverer: true,
      },
    ]);
    expect(unsafe).toHaveBeenCalledWith(
      expect.stringContaining("WHERE d.discoverer_id=$1"),
      ["account-1"],
    );
  });

  it("rejects an invalid account identity", async () => {
    const unsafe = vi.fn();
    const service = new GalaxyWorldService(
      { unsafe } as unknown as Sql,
      "test-galaxy-seed-that-is-long-enough",
    );
    await expect(service.getPlayerDiscoveries("")).rejects.toThrow(/discoverer identity/i);
    expect(unsafe).not.toHaveBeenCalled();
  });
});
