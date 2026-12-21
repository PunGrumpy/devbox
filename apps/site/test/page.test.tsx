import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { renderToStaticMarkup } from "react-dom/server";

import Page from "@/app/page";
import {
  AGENTS,
  APPS,
  BACKUP_COMMANDS,
  DEFINITION,
  INSTALL,
  REPO,
  TOOLS,
} from "@/lib/content";

const readme = readFileSync(
  new URL("../../../README.md", import.meta.url),
  "utf-8"
);

GlobalRegistrator.register();

const page = new DOMParser().parseFromString(
  renderToStaticMarkup(<Page />),
  "text/html"
);

const text = page.body.textContent ?? "";

const slug = (heading: string) =>
  heading
    .toLowerCase()
    .replaceAll(/[^\p{Letter}\p{Number} -]/gu, "")
    .replaceAll(" ", "-");

const anchors = new Set(
  readme
    .split("\n")
    .filter((line) => line.startsWith("#"))
    .map((line) => slug(line.replace(/^#+ /u, "")))
);

const cells = (row: string) => row.split("|").map((cell) => cell.trim());

const nameOf = (cell: string) =>
  cell.startsWith("[") ? (cell.slice(1).split("](")[0] ?? cell) : cell;

const tableRows = (header: string) => {
  const start = readme.indexOf(header);
  const table = readme.slice(start).split("\n\n")[0] ?? "";

  return table
    .split("\n")
    .slice(2)
    .map((row) => {
      const [, name = "", id = ""] = cells(row);

      return { id: id.replaceAll("`", ""), name: nameOf(name) };
    });
};

const readmeLinks = [...page.querySelectorAll("a")].flatMap((link) => {
  const href = link.getAttribute("href") ?? "";

  return href.startsWith(`${REPO}#`) ? [href.slice(REPO.length + 1)] : [];
});

const headingLevels = [...page.querySelectorAll("h1, h2, h3, h4, h5, h6")].map(
  (heading) => Number(heading.tagName.slice(1))
);

describe("what the page says", () => {
  test("states the definition the README opens with", () => {
    expect(readme).toContain(DEFINITION);
  });

  test("shows only commands the README gives", () => {
    for (const command of [INSTALL, ...BACKUP_COMMANDS]) {
      expect(readme).toContain(command);
      expect(text).toContain(command);
    }
  });

  test("lists the agents, apps and tools in the README's tables", () => {
    expect(tableRows("| Agent | `--agents` id")).toEqual([...AGENTS]);
    expect(tableRows("| App | `--apps` id")).toEqual([...APPS]);
    expect(tableRows("| Tool      | `--tools` id")).toEqual(
      TOOLS.map(({ id, name }) => ({ id, name }))
    );
  });

  test("links only to README sections that exist", () => {
    const linked = readmeLinks.filter((anchor) => anchor !== "readme");

    expect(linked.length).toBeGreaterThan(0);

    for (const anchor of linked) {
      expect(anchors).toContain(anchor);
    }
  });

  test("names neither daemon program, nor a price", () => {
    expect(text).not.toMatch(/\bspoke\b|\bdevboxd\b|\$\d|pricing/iu);
  });

  test("names no provider beyond the two with start scripts", () => {
    expect(text).toContain("Upstash Box");
    expect(text).toContain("instabox");
    expect(text).not.toMatch(
      /\b(?:AWS|Hetzner|DigitalOcean|Linode|Vultr|GCP|Azure|Railway|Fly\.io)\b/u
    );
  });

  test("shows no IP address", () => {
    expect(text).not.toMatch(/\b\d{1,3}(?:\.\d{1,3}){3}\b/u);
  });
});

describe("how the page reads", () => {
  test("has one h1, and no heading skips a level", () => {
    const levels = headingLevels;

    expect(levels.filter((level) => level === 1)).toHaveLength(1);
    expect(levels[0]).toBe(1);

    for (const [index, level] of levels.entries()) {
      expect(level - (levels[index - 1] ?? 0)).toBeLessThanOrEqual(1);
    }
  });

  test("hides the hero's hub window from screen readers and says what it shows", () => {
    expect(
      page
        .querySelector<HTMLElement>("[data-phase]")
        ?.getAttribute("aria-hidden")
    ).toBe("true");
    expect(text).toContain("A picture of the hub.");
  });

  test("draws the hub window at its end state before script runs", () => {
    expect(page.querySelector<HTMLElement>("[data-phase]")?.dataset.phase).toBe(
      "finished"
    );
  });

  test("keeps a machine's state colours inside the pictures of the hub", () => {
    const dots = [...page.querySelectorAll('[class*="--state-"]')];

    expect(dots.length).toBeGreaterThan(0);

    for (const dot of dots) {
      expect(dot.closest("[data-mock]")).not.toBeNull();
    }
  });

  test("names the copy button and gives it a place to say what it did", () => {
    expect(
      page.querySelector('button[aria-label="Copy the install command"]')
    ).not.toBeNull();
    expect(page.querySelector('output[aria-live="polite"]')).not.toBeNull();
  });
});
