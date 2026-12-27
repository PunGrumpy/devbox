import { afterAll, expect, spyOn, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

import { copyComing } from "@/lib/clipboard";

GlobalRegistrator.register({ url: "https://hub.example.com/" });

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

test("the clipboard is asked during the press, before the hub has answered", async () => {
  const { promise, resolve } = Promise.withResolvers<string>();
  const write = spyOn(navigator.clipboard, "write");
  const copying = copyComing(promise);

  expect(write).toHaveBeenCalledTimes(1);

  resolve("the link");

  expect(await copying).toBe(true);
  expect(await navigator.clipboard.readText()).toBe("the link");
});

test("nothing that comes is nothing copied", async () => {
  expect(await copyComing(Promise.resolve(null))).toBe(false);
});
