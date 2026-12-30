import { describe, expect, it } from "vitest";
import { matchRoutes } from "react-router-dom";
import { appRoutes } from "../src/client/routing.js";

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
