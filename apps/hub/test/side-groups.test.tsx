import { afterAll, beforeAll, expect, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { act } from "react";

import { Nav } from "@/components/sidebar";

beforeAll(() => {
  GlobalRegistrator.register({ url: "https://hub.example.com/" });
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

const step = async (run: () => void) => {
  await act(async () => {
    run();
    await Promise.resolve();
  });
};

const shown = async () => {
  const { createRoot } = await import("react-dom/client");
  const host = document.createElement("div");

  document.body.replaceChildren(host);

  const root = createRoot(host);

  await step(() => {
    root.render(
      <Nav cloudflare={null} machines={[]} route={{ kind: "overview" }} />
    );
  });

  return root;
};

const linksNow = () =>
  [...document.querySelectorAll("nav a")].map((link) =>
    link.getAttribute("href")
  );

const press = async (title: string) => {
  const button = [...document.querySelectorAll("nav button")].find(
    ({ textContent }) => textContent === title
  );

  if (!(button instanceof HTMLButtonElement)) {
    throw new TypeError(`no ${title} group`);
  }

  await step(() => {
    button.click();
  });

  return button.getAttribute("aria-expanded");
};

test("a group in the sidebar folds, stays folded on the next visit, and opens again", async () => {
  const first = await shown();

  expect(linksNow()).toContain("#/topology");
  expect(await press("Machines")).toBe("false");
  expect(linksNow()).not.toContain("#/topology");
  expect(linksNow()).toContain("#/integrations");

  await step(() => {
    first.unmount();
  });

  const second = await shown();

  expect(linksNow()).not.toContain("#/topology");
  expect(await press("Machines")).toBe("true");
  expect(linksNow()).toContain("#/topology");

  await step(() => {
    second.unmount();
  });
});
