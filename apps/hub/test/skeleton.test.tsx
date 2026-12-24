import { afterAll, afterEach, describe, expect, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { act } from "react";
import type { Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";

import { HubSkeleton } from "@/components/skeleton";

GlobalRegistrator.register({ url: "https://hub.example.com/" });

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const { createRoot } = await import("react-dom/client");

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

  test("its grey blocks are hidden from a screen reader, and nothing in it takes focus", () => {
    const html = renderToStaticMarkup(<HubSkeleton />);
    const blocks = html.split('class="skeleton').length - 1;

    expect(blocks).toBeGreaterThan(0);
    expect(html.split('aria-hidden="true" class="skeleton').length - 1).toBe(
      blocks
    );
    expect(html).not.toContain("<button");
    expect(html).not.toContain("<a ");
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

  test.each([
    ["overview", 6],
    ["services", 0],
    ["processes", 0],
    ["logs", 0],
    ["workspace", 0],
  ])("on a machine's %s tab, draws %i readings", async (tab, readings) => {
    const page = await opened(`#/machines/edge-7/${tab}`);

    expect(page.querySelectorAll(".grid-cols-3 > *")).toHaveLength(readings);
  });

  test.each([
    ["machines", 2],
    ["agents", 1],
    ["activity", 1],
  ])("over the %s list, draws %i controls", async (list, controls) => {
    const page = await opened(`#/${list}`);

    expect(page.querySelectorAll(".min-h-8 > .rounded-full")).toHaveLength(
      controls
    );
  });

  test.each([
    ["#/integrations", ".max-w-\\(--measure\\)"],
    ["#/integrations/cloudflare", ".max-w-\\(--measure\\)"],
    ["#/topology", ".topology-switch"],
  ])("lays %s out as the page does", async (address, column) => {
    const page = await opened(address);

    expect(page.querySelector(column)).not.toBeNull();
  });
});
