import { expect, test } from "bun:test";

import { createPart } from "@/lib/part";

import { settle } from "./support/step";

test("a part is fetched once somebody needs it, and once for all who do", async () => {
  let fetched = 0;
  let told = 0;

  const tell = () => {
    told += 1;
  };

  const part = createPart(async () => {
    fetched += 1;

    return await Promise.resolve("the part");
  });

  expect(part.getState()).toEqual({ kind: "coming" });
  expect(fetched).toBe(0);

  part.subscribe(tell)();
  part.subscribe(tell);
  await settle(1);
  part.subscribe(tell);

  expect(part.getState()).toEqual({ kind: "there", part: "the part" });
  expect(part.getServerState()).toEqual({ kind: "coming" });
  expect({ fetched, told }).toEqual({ fetched: 1, told: 1 });

  await part.ask();

  expect(fetched).toBe(1);
});

test("a part that did not arrive says so, and comes when it is asked for again", async () => {
  const seen: string[] = [];
  let asked = 0;

  const part = createPart(async () => {
    asked += 1;
    await Promise.resolve();

    if (asked === 1) {
      throw new Error("gone");
    }

    return asked === 2 ? "here" : "too often";
  });

  part.subscribe(() => {
    seen.push(part.getState().kind);
  });
  await settle(1);

  const first = part.again();
  const second = part.again();

  await Promise.all([first, second]);
  await part.again();

  expect(seen).toEqual(["failed", "coming", "there"]);
  expect(part.getState()).toEqual({ kind: "there", part: "here" });
});

test("whoever asks for a part that is on its way waits for it too", async () => {
  const coming = Promise.withResolvers<string>();
  const part = createPart(async () => await coming.promise);
  const first = part.ask();
  let isDone = false;

  const second = (async () => {
    await part.ask();
    isDone = true;
  })();

  await settle(1);

  expect(isDone).toBe(false);

  coming.resolve("here");
  await Promise.all([first, second]);

  expect(part.getState()).toEqual({ kind: "there", part: "here" });
});
