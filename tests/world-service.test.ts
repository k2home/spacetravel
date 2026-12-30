import { describe, expect, it, vi } from "vitest";
import type { Sql } from "postgres";
import { GalaxyWorldService } from "../src/server/world/service.js";

describe("personal world progress", () => {
  it("returns account-specific discoveries", async () => {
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
    expect(unsafe).toHaveBeenCalledWith(expect.stringContaining("WHERE d.discoverer_id=$1"), [
      "account-1",
    ]);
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

describe("persistent notification feed", () => {
  it("returns unread counts and read flags from the account watermark", async () => {
    const unsafe = vi
      .fn()
      .mockResolvedValueOnce([{ last_seen_event_id: "10" }])
      .mockResolvedValueOnce([{ latest_event_id: "14", unread_count: "1" }])
      .mockResolvedValueOnce([
        {
          id: "14",
          aggregate_id: "sys_0123456789abcdef0123456789abcdef",
          occurred_at: "2026-12-30T12:00:00.000Z",
          first_discoverer: "true",
          player_name: "Pilot",
          system_name: "Sol",
          region_name: "Orion Arm",
          sector_x: 1,
          sector_y: -2,
          sector_z: 0,
          is_read: false,
        },
        {
          id: "10",
          aggregate_id: "sys_abcdef0123456789abcdef0123456789",
          occurred_at: "2026-12-29T12:00:00.000Z",
          first_discoverer: "false",
          player_name: null,
          system_name: "Alpha",
          region_name: "Perseus Arm",
          sector_x: 0,
          sector_y: 0,
          sector_z: 0,
          is_read: true,
        },
      ]);
    const service = new GalaxyWorldService(
      { unsafe } as unknown as Sql,
      "test-galaxy-seed-that-is-long-enough",
    );

    await expect(service.getNotificationFeed("account-1", 20)).resolves.toEqual({
      notifications: [
        {
          id: 14,
          type: "system.discovered",
          systemId: "sys_0123456789abcdef0123456789abcdef",
          systemName: "Sol",
          regionName: "Orion Arm",
          sector: { x: 1, y: -2, z: 0 },
          occurredAt: "2026-12-30T12:00:00.000Z",
          discovererName: "Pilot",
          firstDiscoverer: true,
          read: false,
        },
        {
          id: 10,
          type: "system.discovered",
          systemId: "sys_abcdef0123456789abcdef0123456789",
          systemName: "Alpha",
          regionName: "Perseus Arm",
          sector: { x: 0, y: 0, z: 0 },
          occurredAt: "2026-12-29T12:00:00.000Z",
          discovererName: null,
          firstDiscoverer: false,
          read: true,
        },
      ],
      unreadCount: 1,
      latestEventId: 14,
    });
    expect(unsafe).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining("account_notification_state"),
      ["account-1"],
    );
    expect(unsafe).toHaveBeenNthCalledWith(2, expect.stringContaining("COUNT(*) FILTER"), [
      10,
      "account-1",
    ]);
    expect(unsafe).toHaveBeenNthCalledWith(
      3,
      expect.stringContaining("ORDER BY e.occurred_at DESC"),
      [20, 10, "account-1"],
    );
  });

  it("clamps read watermarks to real event ids and persists monotonically", async () => {
    const unsafe = vi
      .fn()
      .mockResolvedValueOnce([{ latest_event_id: "42" }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ unread_count: "3" }]);
    const service = new GalaxyWorldService(
      { unsafe } as unknown as Sql,
      "test-galaxy-seed-that-is-long-enough",
    );

    await expect(service.markNotificationsRead("account-1", 999)).resolves.toBe(3);
    expect(unsafe).toHaveBeenNthCalledWith(2, expect.stringContaining("GREATEST"), [
      "account-1",
      42,
    ]);
  });

  it("rejects invalid notification limits and read positions without querying", async () => {
    const unsafe = vi.fn();
    const service = new GalaxyWorldService(
      { unsafe } as unknown as Sql,
      "test-galaxy-seed-that-is-long-enough",
    );
    await expect(service.getNotificationFeed("account-1", 0)).rejects.toThrow(
      /notification page size/i,
    );
    await expect(service.markNotificationsRead("account-1", -1)).rejects.toThrow(
      /notification read position/i,
    );
    expect(unsafe).not.toHaveBeenCalled();
  });
});
