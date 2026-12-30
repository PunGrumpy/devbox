import { expect, test } from "bun:test";

import { WORLDS } from "@/lib/factory-look";

import {
  find,
  holdCode,
  isWorldOpen,
  show,
  until,
} from "./support/factory-page";
import { settledStep } from "./support/step";

const { factoryLook } = await import("@/lib/factory-look");

const line = () => find(".factory-place > output");

test("each world says that it comes from the first moment of its code to its first picture, in one line that stays put", async () => {
  await show();
  await until(isWorldOpen);
  expect(line()).toBeNull();

  const others = WORLDS.filter((world) => world !== factoryLook.get().world);

  await Array.fromAsync(others, async (world) => {
    const letGo = holdCode();
    const lines = new Set<Element | null>();

    await settledStep(() => {
      factoryLook.choose({ ...factoryLook.get(), world });
    });
    lines.add(line());
    expect(line()?.textContent).toBe("Setting up…");
    expect(find("canvas")).toBeNull();
    letGo();
    await until(() => {
      if (find("canvas") !== null && !isWorldOpen()) {
        lines.add(line());
      }

      return isWorldOpen();
    });
    expect(lines.size).toBe(1);
    expect(line()).toBeNull();
  });
});
