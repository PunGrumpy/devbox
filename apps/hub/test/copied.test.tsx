import { afterAll, beforeAll, expect, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { act } from "react";

import { CopyLink } from "@/components/copy";

beforeAll(() => {
  GlobalRegistrator.register({ url: "http://hub.example.com/" });
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

const labelAfterPress = async (state: "denied" | "granted") => {
  const { createRoot } = await import("react-dom/client");
  const host = document.createElement("div");

  const clipboardWrite: PermissionDescriptor = { name: "notifications" };

  Object.assign(clipboardWrite, { name: "clipboard-write" });

  const permission = await navigator.permissions.query(clipboardWrite);

  Object.assign(permission, { state });
  Object.assign(document, { execCommand: () => state === "granted" });
  document.body.replaceChildren(host);

  const root = createRoot(host);

  await act(async () => {
    root.render(<CopyLink text="edge-7" />);
    await Promise.resolve();
  });

  await act(async () => {
    host.querySelector("button")?.click();
    await Promise.resolve();
  });

  const label = host.querySelector("button")?.getAttribute("aria-label");

  await act(async () => {
    root.unmount();
    await Promise.resolve();
  });

  return label;
};

test("a copy says Copied", async () => {
  expect(await labelAfterPress("granted")).toBe("Copied");
  expect(await navigator.clipboard.readText()).toBe("edge-7");
});

test("a copy the browser refused does not say Copied", async () => {
  expect(await labelAfterPress("denied")).toBe("Copy edge-7");
});
