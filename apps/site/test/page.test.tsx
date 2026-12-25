import { describe, expect, jest, test } from "bun:test";
import { setImmediate as settled } from "node:timers/promises";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { act } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import Page from "@/app/page";
import { CopyCommand } from "@/components/copy";
import { APPLY, LINES } from "@/lib/blueprint";
import {
  AGENTS,
  APPS,
  BACKUP_COMMANDS,
  DEFINITION,
  DEPLOY_STEPS,
  INSTALL,
  REPO,
  TOOLS,
} from "@/lib/content";

import { anchorsOf, read } from "./docs";

const readme = read("README.md");

GlobalRegistrator.register({ url: "https://devbox.example.com/" });

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const { createRoot } = await import("react-dom/client");

const step = async (run: () => void) => {
  await act(async () => {
    run();
    await settled();
  });
};

const press = () => {
  document.querySelector("button")?.click();
};

const onScreen = () =>
  document.querySelector("output:not(.sr-only)")?.textContent ?? "";

const setClipboard = async (state: "denied" | "granted") => {
  const permission: PermissionDescriptor = { name: "notifications" };

  Object.assign(permission, { name: "clipboard-write" });
  Object.assign(await navigator.permissions.query(permission), { state });
};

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

const DOCS = `${REPO}/blob/main/docs/`;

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

    for (const command of BACKUP_COMMANDS) {
      expect(read("docs/backup.md")).toContain(command);
      expect(text).toContain(command);
    }
  });

  test("makes the hero's machine from the blueprint and command the docs give", () => {
    const provision = read("docs/provision.md");

    expect(provision).toContain(APPLY);
    expect(text).toContain(APPLY);

    for (const { pieces } of LINES) {
      const [, value = null] = pieces.filter(([, tone]) => tone !== "mark");

      expect(provision).toContain(value?.[0] ?? "{");
    }
  });

  test("shows a deploy in the steps the docs give, in their order", () => {
    const steps = [
      ...read("docs/projects.md").matchAll(/^\d\. \*\*(?<name>\w+)\.\*\*/gmu),
    ].map((match) => match.groups?.name);

    expect(steps).toEqual(DEPLOY_STEPS.map(({ name }) => name));

    for (const { does, name } of DEPLOY_STEPS) {
      expect(text).toContain(`${name}${does}`);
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

  test("promises none of what the docs say a project cannot do yet", () => {
    const projects = page.querySelector("#projects")?.textContent ?? "";

    expect(read("docs/projects.md")).toContain("**Private repos and images");
    expect(projects).toContain("public repo with a Dockerfile");
    expect(projects).not.toMatch(
      /\bprivate\b|\bcompose\b|\bvolumes?\b|\bbackups?\b|\buptime\b|\bon (?:every|each) push\b/iu
    );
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

  test("draws the hub with the words the hub uses, and none it dropped", () => {
    const words = [
      ...page.querySelectorAll("[data-mock] :is(p, span, dt)"),
    ].map(({ textContent }) => textContent);

    for (const word of ["Machines", "Memory", "Disk", "Online", "Done"]) {
      expect(words).toContain(word);
    }

    expect(words).not.toContain("Setup");
    expect(words).not.toContain("Finished");
  });

  test("says in words how the hero's file becomes a machine on the hub", () => {
    expect(page.querySelector("[data-mock] + .sr-only")?.textContent).toMatch(
      /\bblueprint\b.*\bdevbox provision apply\b.*\bjoins\b.*\bhub\b/su
    );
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

test("a copy the browser refused stays on screen until the next press", async () => {
  jest.useFakeTimers();

  const root = createRoot(document.body);

  await step(() => {
    root.render(<CopyCommand command={INSTALL} />);
  });

  expect(onScreen()).toBe("");

  await setClipboard("denied");
  await step(press);

  expect(onScreen()).toContain("Could not copy");

  await step(() => {
    jest.advanceTimersByTime(60_000);
  });

  expect(onScreen()).toContain("Could not copy");

  await setClipboard("granted");
  await step(press);

  expect(onScreen()).toBe("");
  expect(document.querySelector("output")?.textContent).toBe(
    "Copied the install command"
  );

  await step(() => {
    root.unmount();
  });
  jest.useRealTimers();
});
