import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { dashboardUrl, readRoadmap, renderDashboard, roadmapUrl } from "../scripts/dashboard.js";

describe("implementation dashboard", () => {
  it("shows the current state of the roadmap", async () => {
    const html = await readFile(dashboardUrl, "utf8");
    const roadmap = readRoadmap(await readFile(roadmapUrl, "utf8"));
    // Run `npm run dashboard` after every change of roadmap.md.
    expect(renderDashboard(html, roadmap) === html).toBe(true);
  });

  it("covers every section of the plan exactly once", async () => {
    const { phases, sections, packages, updated } = readRoadmap(await readFile(roadmapUrl, "utf8"));
    const range = Array.from({ length: 21 }, (_, index) => index + 2);
    const covered = phases.flatMap((phase) => phase.sections);
    expect(covered.sort((left, right) => left - right)).toEqual(range);
    expect(sections.map((section) => section.number)).toEqual(range);
    expect(phases.map((phase) => phase.number)).toEqual(phases.map((_, index) => index + 1));
    expect(packages.map((entry) => entry.number)).toEqual(packages.map((_, index) => index + 1));
    for (const entry of packages) {
      expect(entry.status).toMatch(/^(Umgesetzt( \(PR \d+\))?|In Arbeit|Als Nächstes|Geplant)$/);
      expect(entry.phase).toBeLessThanOrEqual(phases.length);
    }
    expect(updated).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("lists every suggestion once with a known state", async () => {
    const { suggestions } = readRoadmap(await readFile(roadmapUrl, "utf8"));
    expect(suggestions.length).toBeGreaterThan(0);
    expect(new Set(suggestions.map((entry) => entry.id)).size).toBe(suggestions.length);
    for (const entry of suggestions) {
      expect(entry.status).toMatch(
        /^(Entscheidung offen|Angenommen|In Arbeit|Umgesetzt \(PR \d+\)|Zurückgestellt|Abgelehnt)$/,
      );
    }
  });

  it("tells done, partial and open items apart and embeds text safely", () => {
    const roadmap = readRoadmap(
      [
        "## 2. Erster Teil",
        "- [x] Fertig",
        "  - [ ] **Überarbeiten:** Halb </script>",
        "- [ ] Offen",
        "- Nicht vorgesehen: Etwas",
        "## 24. Reihenfolge",
        "1. Anfang (Abschnitt 2).",
        "- [ ] Zählt nicht mit",
        "| 1 | Start | 1 | Geplant |",
      ].join("\n"),
    );
    expect(roadmap.sections).toHaveLength(1);
    expect(roadmap.sections[0]!.items.map((item) => item.status)).toEqual([
      "done",
      "partial",
      "open",
    ]);
    expect(roadmap.packages).toEqual([{ number: 1, title: "Start", phase: 1, status: "Geplant" }]);
    const html = '<script type="application/json" id="roadmap">{}</script>';
    const rendered = renderDashboard(html, roadmap);
    expect(rendered.match(/<\/script>/g)).toHaveLength(1);
    expect(renderDashboard(rendered, roadmap)).toBe(rendered);
  });
});
