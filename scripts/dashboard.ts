import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

/** The dashboard shows only what the roadmap says. Nothing is maintained by hand. */
export const roadmapUrl = new URL("../roadmap.md", import.meta.url);
export const dashboardUrl = new URL("../docs/implementation-dashboard.html", import.meta.url);

export type ItemStatus = "done" | "partial" | "open";
export interface Section {
  readonly number: number;
  readonly title: string;
  readonly items: Array<{ readonly status: ItemStatus; readonly text: string }>;
}
export interface Phase {
  readonly number: number;
  readonly title: string;
  readonly sections: number[];
}
export interface WorkPackage {
  readonly number: number;
  readonly title: string;
  readonly phase: number;
  readonly status: string;
}
/** A suggestion waits for a decision before it becomes a work package. */
export interface Suggestion {
  readonly id: string;
  readonly area: string;
  readonly title: string;
  readonly status: string;
}
export interface Roadmap {
  readonly updated: string;
  readonly phases: Phase[];
  readonly sections: Section[];
  readonly packages: WorkPackage[];
  readonly suggestions: Suggestion[];
}

const partialLabel = "**Überarbeiten:**";

export function readRoadmap(markdown: string): Roadmap {
  const sections: Section[] = [];
  const phases: Phase[] = [];
  const packages: WorkPackage[] = [];
  const suggestions: Suggestion[] = [];
  let updated = "";
  let current: Section | undefined;
  for (const line of markdown.split(/\r?\n/)) {
    const heading = /^## (\d+)\. (.+)$/.exec(line);
    if (heading) {
      current = { number: Number(heading[1]), title: heading[2]!, items: [] };
      sections.push(current);
      continue;
    }
    const item = /^\s*- \[( |x)\] (.+)$/.exec(line);
    if (item && current) {
      const text = item[2]!;
      const status = item[1] === "x" ? "done" : text.includes(partialLabel) ? "partial" : "open";
      current.items.push({ status, text });
    }
    if (current?.number === 24) {
      const phase = /^(\d+)\. (.+) \(Abschnitte? (\d+)(?: (und|bis) (\d+))?\)\.$/.exec(line);
      if (phase) {
        const first = Number(phase[3]);
        const last = Number(phase[5] ?? first);
        const range = Array.from({ length: last - first + 1 }, (_, index) => first + index);
        phases.push({
          number: Number(phase[1]),
          title: phase[2]!,
          sections: phase[4] === "und" ? [first, last] : range,
        });
      }
      const row = /^\| (\d+) \| (.+?) \| (\d+) \| (.+?) \|$/.exec(line);
      if (row) {
        packages.push({
          number: Number(row[1]),
          title: row[2]!,
          phase: Number(row[3]),
          status: row[4]!,
        });
      }
    }
    if (current?.number === 28) {
      const row = /^\| ([A-Z]\d+) \| (.+?) \| (.+?) \| (.+?) \|$/.exec(line);
      if (row) suggestions.push({ id: row[1]!, area: row[2]!, title: row[3]!, status: row[4]! });
    }
    if (current?.number === 27) {
      updated ||= /^- \*\*(\d{4}-\d{2}-\d{2})/.exec(line)?.[1] ?? "";
    }
  }
  const counted = new Set(phases.flatMap((phase) => phase.sections));
  return {
    updated,
    phases,
    packages,
    suggestions,
    sections: sections.filter((section) => counted.has(section.number)),
  };
}

const dataBlock = /(<script type="application\/json" id="roadmap">)[\s\S]*?(<\/script>)/;

export function renderDashboard(html: string, roadmap: Roadmap): string {
  if (!dataBlock.test(html)) throw new Error("The dashboard has no data block.");
  const data = JSON.stringify(roadmap).replaceAll("<", "\\u003c");
  return html.replace(dataBlock, (_, start: string, end: string) => start + data + end);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const roadmap = readRoadmap(await readFile(roadmapUrl, "utf8"));
  const html = await readFile(dashboardUrl, "utf8");
  await writeFile(dashboardUrl, renderDashboard(html, roadmap));
}
