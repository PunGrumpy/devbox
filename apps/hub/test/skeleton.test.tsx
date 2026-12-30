import { afterAll, afterEach, describe, expect, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { act } from "react";
import type { Root } from "react-dom/client";
import { renderToStaticMarkup, renderToString } from "react-dom/server";

import { HubSkeleton } from "@/components/skeleton";

GlobalRegistrator.register({
  settings: {
    fetch: {
      interceptor: {
        beforeAsyncRequest: async ({ window }) =>
          await Promise.resolve(new window.Response("", { status: 404 })),
      },
    },
  },
  url: "https://hub.example.com/",
});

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
});
