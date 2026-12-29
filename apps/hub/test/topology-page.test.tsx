import { describe, expect, mock, test } from "bun:test";

import { livePage } from "./support/live-page";
import { settledStep } from "./support/step";

const { show } = livePage(1280);

const MAP = "@/components/topology";

const main = () => document.querySelector("main");

const press = async (words: string) => {
  const button = [
    ...document.querySelectorAll<HTMLButtonElement>("main button"),
  ].find(({ textContent }) => textContent.includes(words));

  await settledStep(() => {
    button?.click();
  });
};

describe("the page of the map comes on its own", () => {
  test("so it says so when it did not come, and comes with Try again", async () => {
    await mock.module(MAP, () => {
      throw new Error("the hub went away");
    });

    await show("#/topology");
    await settledStep();

    expect(main()?.textContent).toContain(
      "The map did not load. It comes from the hub, so check that you can reach it."
    );

    await mock.module(MAP, () => ({ Topology: () => <p>All of the map</p> }));
    await press("Try again");

    expect(main()?.textContent).toContain("All of the map");
    expect(main()?.textContent).not.toContain("The map did not load");
  });
});
