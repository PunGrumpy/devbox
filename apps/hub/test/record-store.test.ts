import { afterAll, describe, expect, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

import type { Change } from "@/lib/record";
import { createRecordStore } from "@/lib/record-store";

import { change } from "./support/record";

GlobalRegistrator.register({ url: "https://hub.example.com/" });

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

const REST_MS = 60_000;

const rowsFrom = (newest: number, count: number) =>
  Array.from({ length: count }, (_, index) => change(newest - index));

const page = (rows: readonly Change[], next: number | null) =>
  Response.json({ next, rows });

const answering = (answers: Readonly<Record<string, () => Response>>) => {
  const asked: string[] = [];
  const held = new Map(Object.entries(answers));

  return {
    asked,
    answer: (path: string, reply: () => Response) => {
      held.set(path, reply);
    },
    request: async (path: string) => {
      asked.push(path);
      await Promise.resolve();

      return held.get(path)?.() ?? Response.error();
    },
  };
};

const broken = () =>
  Response.json(
    { error: "The hub could not read its record." },
    { status: 503 }
  );

let changes = 0;

const heard = () => {
  changes += 1;
};

const NEWEST = "/api/record";

const idsIn = (rows: readonly Change[] | null) =>
  rows === null ? null : rows.map(({ id }) => id);

const opened = async (hub: ReturnType<typeof answering>) => {
  let signedOut = 0;

  const store = createRecordStore(hub.request, {
    onSignedOut: () => {
      signedOut += 1;
    },
    restMs: REST_MS,
  });

  const stop = store.subscribe(heard);
  await store.refresh();

  return { signedOut: () => signedOut, stop, store };
};

describe("the hub's record", () => {
  test("asks for nothing while nobody looks at it", async () => {
    const hub = answering({ [NEWEST]: () => page([], null) });

    await createRecordStore(hub.request).refresh();

    expect(hub.asked).toEqual([]);
  });

  test("reads the rows before the last one it has, until there are none", async () => {
    const hub = answering({
      [`${NEWEST}?before=8`]: () => page(rowsFrom(7, 2), null),
      [NEWEST]: () => page(rowsFrom(10, 3), 8),
    });

    const { stop, store } = await opened(hub);

    await store.more();

    expect(idsIn(store.getState().rows)).toEqual([10, 9, 8, 7, 6]);
    expect(store.getState().next).toBeNull();
    expect(changes).toBeGreaterThan(0);

    const before = hub.asked.length;
    await store.more();
    expect(hub.asked).toHaveLength(before);
    stop();
  });

  test("puts new rows over the older ones it read, and takes how a change ended since", async () => {
    const hub = answering({
      [`${NEWEST}?before=8`]: () => page(rowsFrom(7, 3), 5),
      [NEWEST]: () =>
        page([change(10, { outcome: "unknown" }), change(9), change(8)], 8),
    });

    const { stop, store } = await opened(hub);

    await store.more();
    hub.answer(NEWEST, () => page(rowsFrom(11, 3), 9));
    await store.refresh();

    const { next, rows } = store.getState();

    expect(idsIn(rows)).toEqual([11, 10, 9, 8, 7, 6, 5]);
    expect(rows?.[1]?.outcome).toBe("done");
    expect(next).toBe(5);
    stop();
  });

  test("starts over when more came than one page holds, so no row is missing between two", async () => {
    const hub = answering({
      [`${NEWEST}?before=8`]: () => page(rowsFrom(7, 3), 5),
      [NEWEST]: () => page(rowsFrom(10, 3), 8),
    });

    const { stop, store } = await opened(hub);

    await store.more();
    hub.answer(NEWEST, () => page(rowsFrom(20, 3), 18));
    await store.refresh();

    expect(idsIn(store.getState().rows)).toEqual([20, 19, 18]);
    expect(store.getState().next).toBe(18);
    stop();
  });

  test("keeps what it read when the hub fails, with the hub's own words", async () => {
    const hub = answering({ [NEWEST]: () => page(rowsFrom(10, 3), 8) });
    const { stop, store } = await opened(hub);

    hub.answer(NEWEST, broken);
    hub.answer(`${NEWEST}?before=8`, broken);
    await store.refresh();
    await store.more();

    const { older, rows, why } = store.getState();

    expect(idsIn(rows)).toEqual([10, 9, 8]);
    expect(why).toBe("The hub could not read its record.");
    expect(older).toEqual({
      kind: "failed",
      why: "The hub could not read its record.",
    });
    stop();
  });

  test("keeps its rows while nobody looks, so Back finds the page as long as it was", async () => {
    const hub = answering({
      [`${NEWEST}?before=8`]: () => page(rowsFrom(7, 2), null),
      [NEWEST]: () => page(rowsFrom(10, 3), 8),
    });

    const { stop, store } = await opened(hub);

    await store.more();
    stop();

    expect(idsIn(store.getState().rows)).toEqual([10, 9, 8, 7, 6]);

    hub.answer(NEWEST, () => page(rowsFrom(11, 3), 9));
    const leave = store.subscribe(heard);

    await store.refresh();
    expect(idsIn(store.getState().rows)).toEqual([11, 10, 9, 8, 7, 6]);
    leave();
  });

  test("forgets the rows and says so when the sign-in ended", async () => {
    const hub = answering({ [NEWEST]: () => page(rowsFrom(10, 3), 8) });
    const { signedOut, stop, store } = await opened(hub);

    hub.answer(NEWEST, () =>
      Response.json({ error: "Sign in with GitHub." }, { status: 401 })
    );
    await store.refresh();

    expect(signedOut()).toBe(1);
    expect(store.getState().rows).toBeNull();
    stop();
  });
});
