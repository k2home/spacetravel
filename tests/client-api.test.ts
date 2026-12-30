import { describe, expect, it, vi } from "vitest";
import { ApiError, apiRequest, isRetryableApiError } from "../src/client/api/http.js";

describe("client API transport", () => {
  it("sends cookies, JSON and the in-memory CSRF token", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    const result = await apiRequest<{ ok: boolean }>(
      "/api/account/profile",
      {
        method: "PATCH",
        body: { playerName: "Pilot" },
        csrfToken: "csrf-memory-token",
      },
      fetcher,
    );
    expect(result.ok).toBe(true);
    const init = fetcher.mock.calls[0]?.[1];
    expect(init?.credentials).toBe("same-origin");
    expect(init?.cache).toBe("no-store");
    expect(new Headers(init?.headers).get("X-CSRF-Token")).toBe("csrf-memory-token");
    expect(init?.body).toBe(JSON.stringify({ playerName: "Pilot" }));
  });

  it("supports PUT mutations through the shared API transport", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    await apiRequest(
      "/api/fleets/membership",
      { method: "PUT", body: { fleetId: "fleet-a", shipId: "ship-a", assigned: true } },
      fetcher,
    );
    expect(fetcher.mock.calls[0]?.[1]?.method).toBe("PUT");
  });

  it("converts structured server errors into ApiError", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(
          JSON.stringify({ error: { code: "SESSION_EXPIRED", message: "Session expired" } }),
          { status: 401, headers: { "content-type": "application/json" } },
        ),
      );
    await expect(apiRequest("/api/account/me", {}, fetcher)).rejects.toMatchObject({
      name: "ApiError",
      status: 401,
      code: "SESSION_EXPIRED",
      message: "Session expired",
    });
  });

  it("reports network failures without exposing request details", async () => {
    const fetcher = vi.fn<typeof fetch>().mockRejectedValue(new Error("socket details"));
    await expect(apiRequest("/api/account/me", {}, fetcher)).rejects.toBeInstanceOf(ApiError);
    await expect(apiRequest("/api/account/me", {}, fetcher)).rejects.toMatchObject({
      status: 0,
      code: "NETWORK_ERROR",
    });
  });

  it("offers retries only for transient transport and server failures", () => {
    expect(isRetryableApiError(new ApiError("Offline", 0, "NETWORK_ERROR"))).toBe(true);
    expect(isRetryableApiError(new ApiError("Timed out", 408))).toBe(true);
    expect(isRetryableApiError(new ApiError("Rate limited", 429))).toBe(true);
    expect(isRetryableApiError(new ApiError("Unavailable", 503))).toBe(true);
    expect(isRetryableApiError(new ApiError("Invalid input", 400))).toBe(false);
    expect(isRetryableApiError(new ApiError("Unauthorized", 401))).toBe(false);
    expect(isRetryableApiError(new Error("Unexpected failure"))).toBe(false);
  });

  it("does not convert an intentional abort into a network failure", async () => {
    const controller = new AbortController();
    const fetcher = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new DOMException("The operation was aborted.", "AbortError"));
    controller.abort();
    await expect(
      apiRequest("/api/world/events/recent?limit=30", { signal: controller.signal }, fetcher),
    ).rejects.toMatchObject({ name: "AbortError" });
  });
});
