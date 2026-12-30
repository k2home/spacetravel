import { describe, expect, it } from "vitest";
import { matchRoutes } from "react-router-dom";
import { appRoutes } from "../src/client/routing.js";
import { getSafeReturnTo } from "../src/client/auth/returnTo.js";

describe("browser client routes", () => {
  it.each([
    "/",
    "/galaxy",
    "/ships",
    "/inventory",
    "/market",
    "/missions",
    "/crew",
    "/stations",
    "/account",
    "/login",
    "/invite/accept",
    "/password/forgot",
    "/password/reset",
    "/settings",
    "/tutorial",
    "/codex",
    "/tasks",
    "/events",
    "/system",
    "/planet",
  ])("matches the %s route", (pathname) => {
    expect(matchRoutes(appRoutes, pathname)).not.toBeNull();
  });
  it("provides a not-found route for unknown paths", () => {
    const matches = matchRoutes(appRoutes, "/not-a-real-place");
    expect(matches).not.toBeNull();
    expect(matches?.at(-1)?.route.path).toBe("*");
  });
});


describe("safe post-login navigation", () => {
  it("restores an internal path including query and hash", () => {
    expect(getSafeReturnTo({ from: "/ships?tab=equipment#modules" })).toBe(
      "/ships?tab=equipment#modules",
    );
  });

  it.each([
    null,
    {},
    { from: "" },
    { from: "https://example.com" },
    { from: "//example.com/path" },
    { from: "javascript:alert(1)" },
  ])("rejects an unsafe or missing return target: %j", (state) => {
    expect(getSafeReturnTo(state)).toBeNull();
  });
});
