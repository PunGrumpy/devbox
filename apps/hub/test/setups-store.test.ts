import { afterAll, describe, expect, test } from "bun:test";
import { setImmediate as answered } from "node:timers/promises";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

import type { OpOutcome } from "@/lib/ops";
import { createChanges } from "@/lib/setups-changes";
import { createSetupsStore } from "@/lib/setups-store";

import {
  setupOf,
  thing,
  waitOf,
} from "../../../packages/cli/test/support/setups";
import type {
  GiveAnswer,
  Setup,
  SetupChangesAnswer,
  SetupsAnswer,
} from "../../../packages/machine/src/setup";

GlobalRegistrator.register({ url: "https://hub.example.com/" });

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

const named = (name: string) => setupOf(["desk-1"], [], { name });

const WAS = named("Everyday");
const NOW = named("Work");

const refused = (message: string) =>
  ({ message, ok: false, signedOut: false }) as const;

const held = <Value>() => {
  const asks: ((answer: OpOutcome<Value>) => void)[] = [];

  return {
    ask: async () => {
      const { promise, resolve } = Promise.withResolvers<OpOutcome<Value>>();

      asks.push(resolve);

      return await promise;
    },
    asked: () => asks.length,
    say: async (at: number, answer: OpOutcome<Value>) => {
      asks[at]?.(answer);
      await answered();
    },
  };
};

const hub = () => {
  const lists = held<SetupsAnswer>();
  const edits = held<Setup>();
  const made = held<{ id: string }>();
  const given = held<GiveAnswer>();
  let signedOut = 0;
  let told = 0;

  const store = createSetupsStore(
    {
      cancel: made.ask,
      edit: edits.ask,
      give: given.ask,
      list: lists.ask,
      share: made.ask,
      stop: made.ask,
    },
    () => {
      signedOut += 1;
    }
  );

  const stop = store.subscribe(() => {
    told += 1;
  });

  return {
    edits,
    given,
    lists,
    made,
    stop,
    store,
    list: async (at: number, ...setups: readonly Setup[]) => {
      await lists.say(at, { ok: true, value: { setups } });
    },
    names: () => store.getState().rows?.map(({ name }) => name) ?? null,
    signedOut: () => signedOut,
    told: () => told,
  };
};

describe("the setups the hub keeps", () => {
  test("show a change as soon as the hub took it, and no older list puts it back", async () => {
    const { edits, list, lists, names, stop, store, told } = hub();

    await list(0, WAS);
    expect(names()).toEqual(["Everyday"]);
    expect(told()).toBe(1);

    const slow = store.refresh();
    const edited = store.edit(WAS.id, { name: "Work" });

    await edits.say(0, { ok: true, value: NOW });
    await edited;
    expect(names()).toEqual(["Work"]);

    await list(1, WAS);
    expect(names()).toEqual(["Work"]);

    await list(lists.asked() - 1, NOW);
    await slow;
    expect(names()).toEqual(["Work"]);

    const again = store.refresh();

    await list(lists.asked() - 1, named("By another owner"));
    await again;
    expect(names()).toEqual(["By another owner"]);
    stop();
  });

  test("stay as they are where the hub refuses a change, which says why", async () => {
    const { edits, list, names, stop, store } = hub();

    await list(0, WAS);
    const edited = store.edit(WAS.id, { name: "Work" });

    await edits.say(0, refused("This hub has a setup with that name already."));
    expect(await edited).toEqual(
      refused("This hub has a setup with that name already.")
    );
    expect(names()).toEqual(["Everyday"]);
    stop();
  });

  test("keep the last answer beside why the next is missing", async () => {
    const { list, lists, names, stop, store } = hub();

    await list(0, WAS);
    const again = store.refresh();

    await lists.say(1, refused("The hub is away."));
    await again;
    expect(names()).toEqual(["Everyday"]);
    expect(store.getState().why).toBe("The hub is away.");
    stop();
  });

  test("show what waits once the hub took a press, and no more of it once it is taken back", async () => {
    const { given, list, lists, made, stop, store } = hub();

    const waits = [waitOf("desk-1", [thing("tool", "go")])];

    const shown = () =>
      store.getState().rows?.flatMap((row) => row.waits.map(({ id }) => id));

    await list(0, WAS);

    const gave = store.give(WAS.id, {
      machines: ["desk-1"],
      restart: false,
      things: [{ id: "go", kind: "tool" }],
    });

    await given.say(0, {
      ok: true,
      value: {
        refused: [],
        started: [],
        waits: [{ machine: "desk-1", wait: "w1" }],
      },
    });
    await gave;
    expect(lists.asked()).toBe(2);
    await list(1, { ...WAS, waits });
    expect(shown()).toEqual(["w1"]);

    const took = store.cancel(WAS.id, "w1");

    await made.say(0, { ok: true, value: { id: "w1" } });
    await list(2, WAS);
    await took;
    expect(shown()).toEqual([]);
    stop();
  });

  test("ask for the list again where the hub has nothing to take back any more", async () => {
    const { list, lists, made, stop, store } = hub();

    await list(0, WAS);
    const took = store.cancel(WAS.id, "w1");

    await made.say(0, refused("Nothing with that id waits any more."));
    await list(1, WAS);
    expect(await took).toEqual(refused("Nothing with that id waits any more."));
    expect(lists.asked()).toBe(2);
    stop();
  });

  test("tell the page once a person is signed out", async () => {
    const { made, signedOut, stop, store } = hub();
    const stopped = store.stop(WAS.id);

    await made.say(0, { message: "", ok: false, signedOut: true });
    await stopped;
    expect(signedOut()).toBe(1);
    stop();
  });

  test("are gone from the page with whoever read them", async () => {
    const { edits, list, names, stop, store } = hub();

    await list(0, WAS);
    const edited = store.edit(WAS.id, {});

    await edits.say(0, { ok: true, value: NOW });
    await edited;
    stop();
    expect(names()).toBeNull();
  });
});

const change = (id: number) => ({
  at: "2026-12-29T08:00:00.000Z",
  by: "octocat",
  id: `${id}`,
  machines: [],
  what: { name: `${id}` },
});

const log = () => {
  let newest = 10;
  let message: string | null = null;

  const answer = (before: string | null) => {
    const top = before === null ? newest : Number(before) - 1;
    const from = Math.max(top - 3, 1);

    const changes = Array.from(
      { length: Math.max(top - from + 1, 0) },
      (_, i) => change(top - i)
    );

    return {
      before: from > 1 ? `${from}` : null,
      changes,
    } satisfies SetupChangesAnswer;
  };

  const store = createChanges(WAS.id, async (_, before) => {
    await Promise.resolve();

    return message === null
      ? { ok: true, value: answer(before) }
      : refused(message);
  });

  return {
    ids: () => store.getState().rows?.map(({ id }) => Number(id)) ?? null,
    more: (count: number) => {
      newest += count;
    },
    says: (words: string | null) => {
      message = words;
    },
    store,
  };
};

const down = (from: number, to: number) =>
  Array.from({ length: from - to + 1 }, (_, i) => from - i);

describe("the changes of a setup", () => {
  test("come a page at a time until none is left", async () => {
    const { ids, store } = log();

    await store.refresh();
    expect(ids()).toEqual(down(10, 7));
    await store.more();
    expect(ids()).toEqual(down(10, 3));
    await store.more();
    expect(ids()).toEqual(down(10, 1));
    expect(store.getState().before).toBeNull();
    await store.more();
    expect(ids()).toEqual(down(10, 1));
  });

  test("get the newest over the ones a person read, with none twice and none left out", async () => {
    const { ids, more, store } = log();

    await store.refresh();
    await store.more();
    more(2);
    await store.refresh();
    expect(ids()).toEqual(down(12, 3));

    more(9);
    await store.refresh();
    expect(ids()).toEqual(down(21, 18));
  });

  test("are asked for again when the hub says the setup anew, and only then", async () => {
    const { ids, more, store } = log();

    store.follow(WAS);
    await answered();
    more(1);
    store.follow(WAS);
    await answered();
    expect(ids()).toEqual(down(10, 7));

    store.follow(NOW);
    await answered();
    expect(ids()).toEqual(down(11, 7));
  });

  test("stay beside why the hub said no more", async () => {
    const { ids, says, store } = log();

    await store.refresh();
    says("The hub is away.");
    await store.more();
    expect(ids()).toEqual(down(10, 7));
    expect(store.getState()).toMatchObject({
      isAsking: false,
      why: "The hub is away.",
    });

    says(null);
    await store.more();
    expect(ids()).toEqual(down(10, 3));
    expect(store.getState().why).toBeNull();
  });
});
