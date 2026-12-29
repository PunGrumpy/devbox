import { afterAll, afterEach, describe, expect, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { act } from "react";
import type { Root } from "react-dom/client";
import { renderToStaticMarkup, renderToString } from "react-dom/server";

import { HubSkeleton } from "@/components/skeleton";
import { BACKUP_HEADS } from "@/lib/backups";
import { DOMAIN_HEADS } from "@/lib/domains";
import { PROJECT_HEADS } from "@/lib/projects";
import { opsSaid, SERVER_START, SUMMARY } from "@/lib/provision";
import { RELEASE_HEADS } from "@/lib/releases";

GlobalRegistrator.register({ url: "https://hub.example.com/" });

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const { createRoot, hydrateRoot } = await import("react-dom/client");

let root: Root | null = null;

afterEach(async () => {
  await act(async () => {
    root?.unmount();
    await Promise.resolve();
  });
  root = null;
  document.body.replaceChildren();
  localStorage.clear();
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

const opened = async (address = "#/") => {
  const host = document.createElement("div");

  window.location.hash = address;
  document.body.append(host);
  root = createRoot(host);

  await act(async () => {
    root?.render(<HubSkeleton />);
    await Promise.resolve();
  });

  return host;
};

describe("the page before the hub has answered", () => {
  test("is marked busy, and says in one sentence what it waits for", () => {
    const html = renderToStaticMarkup(<HubSkeleton />);

    expect(html).toContain('aria-busy="true"');
    expect(html).toContain(
      '<output class="sr-only">Asking the hub for its machines.</output>'
    );
  });

  test("reads out only that sentence, and nothing in it takes focus", async () => {
    const page = await opened("#/machines/edge-7/services");

    for (const part of page.querySelectorAll("[inert], [aria-hidden]")) {
      part.remove();
    }

    expect(page.textContent).toBe("Asking the hub for its machines.");
    expect(page.querySelector("a, button, input")).toBeNull();
  });

  test("leads to every page from its sidebar already", async () => {
    const page = await opened("#/machines");

    const links = [...page.querySelectorAll(".side a")];

    expect(links.map((link) => link.getAttribute("href"))).toContain(
      "#/projects"
    );
    expect(links.every((link) => link.getAttribute("tabindex") === "-1")).toBe(
      true
    );
  });

  test("leads back from Settings to the page it was opened from", async () => {
    const page = await opened("#/projects");

    await act(async () => {
      window.location.hash = "#/settings";
      window.dispatchEvent(new Event("hashchange"));
      await Promise.resolve();
    });

    const back = [...page.querySelectorAll(".side a")].find(
      ({ textContent }) => textContent === "Back"
    );

    expect(back?.getAttribute("href")).toBe("#/projects");
  });

  test("takes the keys that lead to a page", async () => {
    await opened("#/machines");

    await act(async () => {
      for (const key of ["g", "p"]) {
        document.dispatchEvent(new KeyboardEvent("keydown", { key }));
      }

      await Promise.resolve();
    });

    expect(window.location.hash).toBe("#/projects");
  });

  test.each(["shown", "folded"])(
    "wears the page's own frame with the sidebar %s, so the sheet stays where it is",
    async (side) => {
      localStorage.setItem("devbox.side", side);

      const page = await opened();

      expect(
        page.querySelector(`.shell[data-side="${side}"] > .side ~ .sheet`)
      ).not.toBeNull();
    }
  );

  test("claims no side in the HTML, which is made before the browser says which one was chosen", () => {
    localStorage.setItem("devbox.side", "folded");

    expect(renderToStaticMarkup(<HubSkeleton />)).not.toContain("data-side");
  });

  test("draws Settings' list new and not from the rows of the HTML's guess, so none of them moves", async () => {
    window.location.hash = "#/settings/people";

    const host = document.createElement("div");

    host.append(
      ...new DOMParser().parseFromString(
        renderToString(<HubSkeleton />),
        "text/html"
      ).body.childNodes
    );
    document.body.append(host);

    const drawn = new Set(host.querySelectorAll(".side > div:last-child *"));

    await act(async () => {
      root = hydrateRoot(host, <HubSkeleton />);
      await Promise.resolve();
    });

    const now = [...host.querySelectorAll(".side > div:last-child *")];

    expect(now.map(({ textContent }) => textContent)).toContain("People");
    expect(now.filter((element) => drawn.has(element))).toEqual([]);
  });

  test("marks the HTML as a guess at the address until the browser has read it", async () => {
    expect(renderToStaticMarkup(<HubSkeleton />)).toContain("data-guess");

    const page = await opened("#/machines");

    expect(page.querySelector("[data-guess]")).toBeNull();
  });

  test.each([
    [
      "#/machines",
      [
        "Machine",
        "State",
        "Platform",
        "Last 30 days",
        "CPU",
        "Memory",
        "Disk",
        "Apps",
        "Actions",
      ],
    ],
    ["#/activity", ["When", "What", "Who", "Machine", "Outcome"]],
    [
      "#/machines/edge-7/services",
      ["Service", "Status", "CPU", "Memory", "Uptime", "Ports", ""],
    ],
    ["#/projects", [...PROJECT_HEADS, "Actions"]],
    ["#/releases", [...RELEASE_HEADS]],
    ["#/domains", [...DOMAIN_HEADS, "Actions"]],
    ["#/backups", [...BACKUP_HEADS, "Actions"]],
  ])("heads the table at %s as the page does", async (address, heads) => {
    const page = await opened(address);

    expect(
      [...page.querySelectorAll("thead th")].map((head) => head.textContent)
    ).toEqual(heads);
  });

  test.each([
    ["#/machines?state=offline", "offline"],
    ["#/projects?state=look", "look"],
    ["#/releases?state=failed", "failed"],
    ["#/machines/edge-7/logs", "logs"],
    ["#/projects/edge-7/shop/logs", "logs"],
  ])("marks the tab %s is on", async (address, tab) => {
    const page = await opened(address);

    const marked = [...page.querySelectorAll<HTMLElement>("[data-tab]")].filter(
      (item) => item.querySelector(".bg-fg\\/8") !== null
    );

    expect(marked.map((item) => item.dataset.tab)).toEqual([tab]);
  });

  test.each([
    ["#/", "Fullest memory"],
    ["#/agents", "Needs you"],
    ["#/backups/setup", "Where they go"],
    ["#/marketplace", "Coding agents"],
    ["#/marketplace/agents", "Anthropic’s agent, with every account you have."],
    ["#/marketplace/installed", "Installed"],
    ["#/marketplace/slack", "Slack"],
    ["#/storage", "Goes"],
    ["#/topology", "Find on the map"],
    ["#/setups/new", "Which machines share it"],
    ["#/setups/4a1f0c9e27b3", "Overview"],
    ["#/machines/edge-7", "Usage"],
    ["#/new", opsSaid(SERVER_START.draft.ops)],
    ["#/new/provider", SUMMARY],
    ["#/projects/edge-7/shop", "What visitors get"],
    ["#/projects/edge-7/shop/settings", "Folders it keeps"],
    ["#/projects/new", "Repo"],
    ["#/settings", "Profile"],
    ["#/settings/people", "People"],
  ])(
    "says at %s what the page says whatever the hub answers",
    async (address, words) => {
      const page = await opened(address);

      expect(page.querySelector("main")?.textContent).toContain(words);
    }
  );

  test.each([
    "#/",
    "#/look",
    "#/machines",
    "#/activity",
    "#/projects",
    "#/topology",
    "#/setups",
    "#/setups/new",
    "#/setups/4a1f0c9e27b3",
    "#/setups/4a1f0c9e27b3/changes",
    "#/setups/4a1f0c9e27b3/files",
    "#/setups/4a1f0c9e27b3/files/use",
    "#/setups/4a1f0c9e27b3/sign-in",
    "#/setups/devbox/files",
    "#/setups/devbox/files/changes",
    "#/marketplace",
    "#/marketplace/installed",
    "#/marketplace/claude",
    "#/new",
    "#/settings",
    "#/machines/edge-7",
    "#/machines/edge-7/services",
    "#/projects/edge-7/shop",
  ])("keeps %s calm: a few bars, and none over a word", async (address) => {
    const page = await opened(address);
    const bars = [...page.querySelectorAll(".skeleton")];

    expect(bars.length).toBeGreaterThan(0);
    expect(bars.length).toBeLessThan(26);
    expect(bars.map((bar) => bar.textContent).join("")).toBe("");
  });
});
