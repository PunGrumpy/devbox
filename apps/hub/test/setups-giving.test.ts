import { describe, expect, test } from "bun:test";

import type { CopyAsk } from "@/lib/copy-ask";
import { isCopying } from "@/lib/copying";
import type { CopyAsked, Copying } from "@/lib/copying";
import { asksFor, restartsBy } from "@/lib/setups-give";
import { createGiving } from "@/lib/setups-giving";
import { thingKey } from "@/lib/setups-view";
import { refsOf } from "@/lib/skills";

import { seeded } from "../../../packages/cli/test/search/search";
import { thing } from "../../../packages/cli/test/support/setups";
import { edge, setUp } from "./support/copying";

const GO = thing("tool", "go");
const REX = thing("app", "rex");
const CODEX = thing("agent", "codex");
const SKILL = thing("skill", "acme/skills@review");

const WORK = {
  ...thing("account", "claudeAgent:claudeAgent_work", "Work"),
  about: "#7c3aed",
};

describe("the requests that bring things", () => {
  test("name each by the list it goes in, and an account by its id there", () => {
    expect(asksFor([GO, REX, CODEX, SKILL, WORK], false)).toEqual([
      {
        accounts: [
          {
            color: "#7c3aed",
            driver: "claudeAgent",
            id: "claudeAgent_work",
            name: "Work",
          },
        ],
        agents: ["codex"],
        apps: ["rex"],
        restart: false,
        skills: [...refsOf(["acme/skills@review"])],
        tools: ["go"],
      },
    ]);
  });

  test("are none for what this page cannot copy", () => {
    expect(
      asksFor(
        [
          thing("tool", "not-a-tool"),
          thing("skill", "not-a-ref"),
          thing("account", "cursor:cursor_1"),
          thing("account", "claudeAgent:claude"),
        ],
        false
      )
    ).toEqual([]);
  });

  test("say what restarts T3 Code where it runs, and nothing where it does not", () => {
    const { chosen } = edge();

    const without = edge({
      chosen: chosen === null ? null : { ...chosen, agents: [] },
      installed: { agents: [], tools: [] },
    });

    expect(restartsBy([CODEX, GO], without)).toEqual(["Codex"]);
    expect(restartsBy([CODEX, GO], edge())).toEqual([]);
    expect(restartsBy([CODEX], setUp("mini"))).toEqual([]);
  });
});

const machine = () => {
  const started: CopyAsked<CopyAsk>[] = [];
  const copyings = new Map<string, Copying>();
  const listeners = new Set<() => void>();

  const tell = (to: string, copying: Copying) => {
    copyings.set(to, copying);

    for (const listener of listeners) {
      listener();
    }
  };

  const { give } = createGiving({
    getCopyings: () => copyings,
    start: (asked) => {
      if (isCopying(copyings.get(asked.to))) {
        throw new Error("the machine is at a copy already");
      }

      started.push(asked);
      tell(asked.to, {
        hasMore: false,
        keys: new Set(asked.keys),
        phase: "asking",
      });
    },
    subscribe: (listener) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
  });

  return {
    give,
    started,
    end: (to: string, isWell: boolean) => {
      const keys = new Set<string>();

      tell(
        to,
        isWell
          ? { keys, phase: "done", run: "1" }
          : { keys, phase: "stopped", run: "1", waits: false, why: null }
      );
    },
    listens: () => listeners.size,
  };
};

describe("what a person presses for", () => {
  test("goes at once, and what follows waits for the first to end and goes in one", () => {
    const { end, give, listens, started } = machine();

    give({ machine: "mini", restart: false, things: [GO] });
    give({ machine: "mini", restart: false, things: [REX, WORK] });
    give({ machine: "mini", restart: true, things: [REX, SKILL] });
    give({ machine: "laptop", restart: false, things: [GO] });
    expect(started.map(({ keys, to }) => [to, keys])).toEqual([
      ["mini", [thingKey(GO)]],
      ["laptop", [thingKey(GO)]],
    ]);

    end("mini", true);
    expect(started[2]?.keys).toEqual([REX, WORK, SKILL].map(thingKey));
    expect(started[2]?.asks.map(({ restart }) => restart)).toEqual([true]);

    end("mini", true);
    expect(started).toHaveLength(3);
    expect(listens()).toBe(0);
  });

  test("does not follow one that did not end well", () => {
    const { end, give, listens, started } = machine();

    give({ machine: "mini", restart: false, things: [GO] });
    give({ machine: "mini", restart: false, things: [REX] });
    end("mini", false);

    expect(started).toHaveLength(1);
    expect(listens()).toBe(0);
  });

  test.each(Array.from({ length: 60 }, (_, seed) => seed))(
    "reaches its machine once, in the order asked, with seed %d",
    (seed) => {
      const random = seeded(seed);
      const { end, give, started } = machine();
      const all = [GO, REX, CODEX, SKILL, WORK] as const;
      const asked = new Set<string>();

      for (let turn = 0; turn < 12; turn += 1) {
        if (random.int(3) === 0) {
          end("mini", true);
        } else {
          const what = random.pick(all);

          if (!asked.has(thingKey(what))) {
            asked.add(thingKey(what));
            give({ machine: "mini", restart: false, things: [what] });
          }
        }
      }

      end("mini", true);
      end("mini", true);

      expect(started.flatMap(({ keys }) => keys)).toEqual([...asked]);
    }
  );
});
