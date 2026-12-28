import { afterAll, expect, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

import { settledStep } from "./support/step";

GlobalRegistrator.register({ url: "https://hub.example.com/" });

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const { createRoot } = await import("react-dom/client");
const { NewMenu } = await import("@/components/new-menu");
const { PopupStyles } = await import("@/components/popup-styles");
const { Tip } = await import("@/components/tip");

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

const styles = () =>
  [...document.querySelectorAll("style")]
    .map(({ id, textContent }) => `${id} ${textContent}`)
    .join("\n");

test("a menu and a tip that open write no style the page does not have yet", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);

  document.body.append(host);
  await settledStep(() => {
    root.render(<PopupStyles />);
  });

  const before = styles();

  await settledStep(() => {
    root.render(
      <>
        <PopupStyles />
        <NewMenu offers={new Set(["new-machine"])} onJump={() => {}} />
        <Tip label="Search">
          <button data-tipped type="button">
            Search
          </button>
        </Tip>
      </>
    );
  });
  await settledStep(() => {
    host.querySelector<HTMLElement>("button[aria-haspopup]")?.click();
  });
  await settledStep(() => {
    host.querySelector<HTMLElement>("[data-tipped]")?.focus();
  });

  expect(document.querySelectorAll("[role=menuitem]")).not.toHaveLength(0);
  expect(styles()).toBe(before);

  await settledStep(() => {
    root.unmount();
  });
});
