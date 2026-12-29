import { expect, mock, test } from "bun:test";

import { livePage } from "./support/live-page";
import { settledStep } from "./support/step";

const { show } = livePage(1280);

const CODE = "@/components/storage-code";

const main = () => document.querySelector("main");

test("Storage says so when its code did not come, and comes with Try again", async () => {
  await mock.module(CODE, () => {
    throw new Error("the hub went away");
  });

  await show("#/storage");
  await settledStep();

  expect(main()?.textContent).toContain("Storage did not load.");

  await mock.module(CODE, () => ({
    storagePage: () => () => <p>All of Storage</p>,
  }));
  await settledStep(() => {
    [...(main()?.querySelectorAll("button") ?? [])]
      .find(({ textContent }) => textContent === "Try again")
      ?.click();
  });
  await settledStep();

  expect(main()?.textContent).toContain("All of Storage");
  expect(main()?.textContent).not.toContain("Storage did not load.");
});
