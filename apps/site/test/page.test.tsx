import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import path from "node:path";

import { renderToStaticMarkup } from "react-dom/server";

import Page from "@/app/page";
import {
  AGENTS,
  APPS,
  AREAS,
  BACKUP_COMMANDS,
  DEFINITION,
  DEPLOY_STEPS,
  INSTALL,
  JOIN,
  REPO,
  TOOLS,
} from "@/lib/content";

import { AGENTS as ALL_AGENTS } from "../../../packages/machine/src/agent-list";
import { TOOLS as ALL_TOOLS } from "../../../packages/machine/src/tool-list";
import { ROOT, anchorsOf, read } from "./docs";
import { openPage } from "./dom";

const readme = read("README.md");

openPage();

const page = new DOMParser().parseFromString(
  renderToStaticMarkup(<Page />),
  "text/html"
);

const text = page.body.textContent ?? "";

const cells = (row: string) => row.split("|").map((cell) => cell.trim());

const nameOf = (cell: string) =>
  cell.startsWith("[") ? (cell.slice(1).split("](")[0] ?? cell) : cell;

const tableRows = (file: string, header: string) => {
  const doc = read(file);
  const table = doc.slice(doc.indexOf(header)).split("\n\n")[0] ?? "";

  return table
    .split("\n")
    .slice(2)
    .map((row) => {
      const [, name = "", id = ""] = cells(row);

      return { id: id.replaceAll("`", ""), name: nameOf(name) };
    });
};

const WORDS_AND_THEIR_HUB_FILE = [
  ["New project", "components/new-menu.tsx"],
  ["New machine", "components/new-menu.tsx"],
  ["A server I have", "components/server-way.tsx"],
  ["From one file, or a hosted box.", "lib/new-machine.ts"],
  [
    "It needs Linux with systemd, sudo, curl, git and Docker.",
    "components/server-way.tsx",
  ],
  ["Its code works once, for ten minutes.", "components/server-way.tsx"],
  ["Make the command", "components/server-way.tsx"],
  ["Copy command", "components/server-way.tsx"],
  ["One use · works for", "components/server-way.tsx"],
  ["Builds with the Dockerfile at its root.", "components/repo-look.tsx"],
  ["What visitors get", "components/project.tsx"],
  ["No release is live.", "components/project.tsx"],
  ["Newest releases", "components/project-releases.tsx"],
  ["Deploying release", "lib/deploy.ts"],
  ["did not pass its check", "lib/deploy.ts"],
  ["Visitors get nothing yet. This is the first release.", "lib/projects.ts"],
  ["now. It is still being checked.", "lib/projects.ts"],
  ["Kept for a rollback", "lib/projects.ts"],
  ["Failed here", "components/steps.tsx"],
  ["Not reached", "components/steps.tsx"],
  ["cannot read its repo yet.", "lib/look.ts"],
  ["Add its deploy key to the repo", "lib/look.ts"],
  ["Add its key", "components/project-acts.tsx"],
  ["Needs you now", "lib/look.ts"],
  ["When you have a moment", "lib/look.ts"],
  ["Install system updates", "lib/record.ts"],
  ["Change agents, apps, tools and skills", "lib/record.ts"],
] as const;

const FILES = `${REPO}/blob/main/`;
const DOCS = `${FILES}docs/`;

const docsLinks = [...page.querySelectorAll("a")].flatMap((link) => {
  const href = link.getAttribute("href") ?? "";

  return href.startsWith(DOCS) ? [`docs/${href.slice(DOCS.length)}`] : [];
});

const headingLevels = [...page.querySelectorAll("h1, h2, h3, h4, h5, h6")].map(
  (heading) => Number(heading.tagName.slice(1))
);

describe("what the page says", () => {
  test("states the definition the README opens with", () => {
    expect(readme).toContain(DEFINITION);
  });

  test("shows only commands the README or the docs give", () => {
    expect(readme).toContain(INSTALL);
    expect(text).toContain(INSTALL);

    for (const { command } of BACKUP_COMMANDS) {
      expect(read("docs/backup.md")).toContain(command);
      expect(text).toContain(command);
    }
  });

  test("joins the hero's server with the command the docs give", () => {
    const given = read("docs/daemon.md")
      .split(/\\\n/u)
      .map((line) => line.trim())
      .join(" ");

    expect(text).toContain(JOIN);

    for (const piece of JOIN.replace("edge-9", "edge-7").split("…")) {
      expect(given).toContain(piece.trim());
    }
  });

  test("shows a deploy in the steps the docs give, in their order", () => {
    const steps = [
      ...read("docs/projects.md").matchAll(/^\d\. \*\*(?<name>\w+)\.\*\*/gmu),
    ].map((match) => match.groups?.name);

    expect(steps).toEqual(DEPLOY_STEPS.map(({ name }) => name));

    const drawn = [...page.querySelectorAll("#projects ol li")].map(
      ({ textContent }) => textContent
    );

    expect(drawn).toHaveLength(DEPLOY_STEPS.length);

    for (const [index, { does, name }] of DEPLOY_STEPS.entries()) {
      expect(drawn[index]).toStartWith(name);
      expect(drawn[index]).toEndWith(does);
    }
  });

  test("names only tools the hub gives an agent that deploys", () => {
    const tools = [...page.querySelectorAll("#projects p")].flatMap(
      ({ textContent }) => /^[a-z]+(?:_[a-z]+)+$/u.exec(textContent ?? "") ?? []
    );

    expect(tools).toContain("deploy_project");

    for (const tool of tools) {
      expect(read("docs/hub.md")).toContain(`\`${tool}\``);
    }
  });

  test("shows an agent changing only what the hub lets one change", () => {
    const byAgent = [...page.querySelectorAll("#look p")].flatMap((said) =>
      said.lastElementChild?.textContent.startsWith("Codex on ") === true
        ? [said.previousElementSibling?.firstElementChild?.textContent ?? ""]
        : []
    );

    expect(byAgent.length).toBeGreaterThan(0);
    expect(byAgent.filter((what) => !what.startsWith("Deploy "))).toEqual([]);
  });

  test("promises none of what the docs say a project cannot do yet", () => {
    const projects = page.querySelector("#projects")?.textContent ?? "";

    expect(read("docs/projects.md")).toContain(
      "**Private images, and Compose files.**"
    );
    expect(projects).toContain("or a public image");
    expect(projects).not.toMatch(/\bprivate images?\b|\bcompose\b/iu);
  });

  test("lists the agents, apps and tools in the docs' tables", () => {
    expect(tableRows("docs/agents.md", "| Agent | `--agents` id")).toEqual([
      ...AGENTS,
    ]);
    expect(tableRows("docs/apps.md", "| App | `--apps` id")).toEqual([...APPS]);
    expect(tableRows("docs/agents.md", "| Tool      | `--tools` id")).toEqual(
      TOOLS.map(({ id, name }) => ({ id, name }))
    );
  });

  test("links only to docs sections that exist", () => {
    expect(docsLinks.length).toBeGreaterThan(0);

    for (const link of docsLinks) {
      const [file = "", anchor] = link.split("#");

      expect(anchorsOf(file)).toContain(anchor ?? anchorsOf(file)[0] ?? "");
    }
  });

  test("says a machine for agents can be a Mac, and leads to what one lacks", () => {
    const start = page.querySelector("#start");

    expect(start?.textContent).toContain("Run it on Linux or a Mac");
    expect(docsLinks).toContain("docs/machine.md#what-a-mac-does-not-have");
  });

  test("links only to files the repo has", () => {
    const files = [...page.querySelectorAll(`a[href^="${FILES}"]`)].map(
      (link) =>
        (link.getAttribute("href") ?? "").slice(FILES.length).split("#")[0] ??
        ""
    );

    expect(files).toContain("LICENSE");
    expect(files.some((file) => file.startsWith("scripts/"))).toBe(true);
    expect(files.filter((file) => !existsSync(path.join(ROOT, file)))).toEqual(
      []
    );
  });

  test("links only to parts of the page that exist", () => {
    const parts = [...page.querySelectorAll('a[href^="#"]')].map(
      (link) => link.getAttribute("href")?.slice(1) ?? ""
    );

    expect(parts).toContain("start");
    expect(
      parts.filter((id) => page.querySelector(`[id="${id}"]`) === null)
    ).toEqual([]);
  });

  test("names what the command names, since a machine gets nothing else", () => {
    const named = INSTALL.split(/[\s,]/u);

    const names = [...ALL_AGENTS, ...ALL_TOOLS].flatMap(({ id, name }) =>
      named.includes(id) ? [name] : []
    );

    expect(names).not.toEqual([]);
    expect(page.querySelector("#start")?.textContent).toContain(
      `You get what the command names, here ${names.join(" and ")}.`
    );
  });

  test("updates a machine with the command that keeps how it was set up", () => {
    expect(read("docs/machine.md")).toMatch(/^devbox update$/mu);
    expect(page.querySelector("#start")?.textContent).toContain(
      "Run devbox update to update."
    );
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

  test("hides the hero's picture from screen readers and says what it shows", () => {
    expect(
      page.querySelector("[data-stage]")?.getAttribute("aria-hidden")
    ).toBe("true");
    expect(
      page.querySelector("[data-picture] + .sr-only")?.textContent
    ).toMatch(
      /\bhub\b.*\bNew machine\b.*\bcommand\b.*\bNew project\b.*\blive\b/su
    );
  });

  test("draws the hub's sidebar as the hub has it", () => {
    const nav = read("apps/hub/lib/nav.ts");

    const labels = [
      ...nav
        .slice(nav.indexOf("export const AREA_GROUPS"))
        .replace(/\n\];.*/su, "")
        .matchAll(/\b(?:label|title): (?:"(?<name>[^"]+)"|null)/gu),
    ].flatMap((match) => match.groups?.name ?? []);

    expect<string[]>(
      AREAS.flatMap(({ areas, title }) => [
        ...(title === null ? [] : [title]),
        ...areas.map(({ label }) => label),
      ]).toSorted()
    ).toEqual(labels.toSorted());
  });

  test.each([...WORDS_AND_THEIR_HUB_FILE])(
    "says %p as the hub does",
    (words, file) => {
      expect(
        [...page.querySelectorAll("[data-mock]")].some((mock) =>
          mock.textContent.includes(words)
        )
      ).toBe(true);
      expect(read(`apps/hub/${file}`).replaceAll(/\s+/gu, " ")).toContain(
        words
      );
    }
  );

  test("draws only characters its fonts hold", () => {
    expect(text.match(/[^\n -~·’…]/gu)).toBeNull();
  });

  test("draws the hero's end, a live project, before script runs", () => {
    const seen = page
      .importNode(page.documentElement, true)
      .querySelector("[data-stage]");

    for (const part of seen?.querySelectorAll("[data-beats]") ?? []) {
      if (!part.matches("[data-on]")) {
        part.remove();
      }
    }

    expect(seen?.textContent).toContain("Release 1");
    expect(seen?.textContent).toContain("shop.example.com");
    expect(seen?.textContent).toContain(JOIN);
    expect(seen?.textContent).not.toContain("Deploying");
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
