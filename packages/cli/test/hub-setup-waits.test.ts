import { describe, expect, test } from "bun:test";

import type { ThingId } from "@devbox/machine/setup.ts";
import { Schema } from "effect";

import { DAY, givingHub, MINUTE, SETUP } from "./support/giving-hub.ts";
import { readJson } from "./support/json.ts";

const CODEX = { kind: "agent", id: "codex" } satisfies ThingId;
const GO = { kind: "tool", id: "go" } satisfies ThingId;
const JQ = { kind: "tool", id: "jq" } satisfies ThingId;

const WORK = {
  kind: "account",
  id: "claudeAgent:claude_work",
} satisfies ThingId;

const MINI = "mini";
const LAPTOP = "laptop";

type Hub = ReturnType<typeof givingHub>;

const sentTo = ({ copies }: Hub) =>
  copies.map(({ machine, restart, things }) => [
    machine,
    things.map(({ id }) => id),
    restart,
  ]);

const waitingAt = (hub: Hub) =>
  hub.rows().map(({ things, tries }) => [things.map(({ id }) => id), tries]);

const pressedWhileOff = async (
  things: readonly ThingId[] = [CODEX, GO],
  rest: Parameters<typeof givingHub>[2] = {}
) => {
  const hub = givingHub([MINI, LAPTOP], things, rest);
  hub.turnOff(MINI);
  await hub.press([MINI], things);
  hub.turnOn(MINI);

  return hub;
};

describe("a press for a machine that is off", () => {
  test("waits, and goes once the machine reports", async () => {
    const hub = await pressedWhileOff();

    expect(sentTo(hub)).toEqual([]);

    await hub.report(MINI);

    expect(sentTo(hub)).toEqual([[MINI, ["codex", "go"], false]]);
  });

  test("is over once the machine has it all", async () => {
    const hub = await pressedWhileOff();
    await hub.report(MINI);
    hub.finish(MINI);
    await hub.report(MINI);

    expect(waitingAt(hub)).toEqual([]);
    expect(sentTo(hub)).toHaveLength(1);
  });
});

describe("each of the five checks alone keeps a request back", () => {
  test("1. a row whose day came", async () => {
    const hub = await pressedWhileOff();
    await hub.pass(14 * DAY);
    await hub.report(MINI);

    expect(sentTo(hub)).toEqual([]);
    expect(waitingAt(hub)).toEqual([]);
  });

  test("1. a row one minute before its day still goes", async () => {
    const hub = await pressedWhileOff();
    await hub.pass(14 * DAY - MINUTE);
    await hub.report(MINI);

    expect(sentTo(hub)).toHaveLength(1);
  });

  test("1. a row somebody took back", async () => {
    const hub = await pressedWhileOff();
    const [row] = hub.rows();

    const { status } = await hub.ask({
      ask: "cancel-wait",
      id: SETUP,
      wait: row?.id ?? "",
    });

    await hub.report(MINI);

    expect(status).toBe(200);
    expect(sentTo(hub)).toEqual([]);
  });

  test("2. a row of somebody who is no owner any more", async () => {
    const hub = await pressedWhileOff();
    hub.role("4242", "member");
    await hub.report(MINI);

    expect(sentTo(hub)).toEqual([]);
    expect(hub.box(MINI).heard).toBe(0);

    hub.role("4242", "owner");
    await hub.report(MINI);

    expect(sentTo(hub)).toHaveLength(1);
  });

  test("3. a machine that left the setup", async () => {
    const hub = await pressedWhileOff();
    hub.edit({ leave: [MINI] });
    await hub.report(MINI);

    expect(hub.box(MINI).heard).toBe(0);
    expect(waitingAt(hub)).toEqual([]);
  });

  test("3. a machine that does not allow `workspace` any more", async () => {
    const hub = await pressedWhileOff();
    hub.box(MINI).isAllowed = false;
    await hub.report(MINI);

    expect(sentTo(hub)).toEqual([]);

    hub.box(MINI).isAllowed = true;
    await hub.report(MINI);

    expect(sentTo(hub)).toHaveLength(1);
  });

  test("3. a machine that does not trust this hub any more", async () => {
    const hub = await pressedWhileOff();
    hub.box(MINI).isTrusting = false;
    await hub.report(MINI);

    expect(sentTo(hub)).toEqual([]);
  });

  test("4. a thing somebody took out of the setup meanwhile", async () => {
    const hub = await pressedWhileOff();
    hub.edit({ drop: [GO] });
    await hub.report(MINI);

    expect(sentTo(hub)).toEqual([[MINI, ["codex"], false]]);
  });

  test("4. a thing the machine has by now", async () => {
    const hub = await pressedWhileOff();
    hub.box(MINI).has = [CODEX];
    await hub.report(MINI);

    expect(sentTo(hub)).toEqual([[MINI, ["go"], false]]);
  });

  test("4. a thing the machine does not say whether it has", async () => {
    const hub = await pressedWhileOff([WORK, GO], { t3: [MINI] });
    hub.box(MINI).saysAccounts = false;
    await hub.report(MINI);

    expect(sentTo(hub)).toEqual([[MINI, ["go"], false]]);

    hub.finish(MINI);
    hub.box(MINI).saysAccounts = true;
    await hub.report(MINI);

    expect(sentTo(hub).at(-1)).toEqual([MINI, [WORK.id], false]);
  });

  test("4. a thing that is not wanted on that machine", async () => {
    const hub = await pressedWhileOff();
    hub.edit({ keep: [{ ...GO, machine: MINI, want: "not" }] });
    await hub.report(MINI);

    expect(sentTo(hub)).toEqual([[MINI, ["codex"], false]]);
  });

  test("5. a machine that does something else", async () => {
    const hub = await pressedWhileOff();
    const box = hub.box(MINI);

    box.runs = [
      {
        id: "20261201T070000000Z-aaaaaa",
        what: "up",
        status: "running",
        startedAt: "2026-12-01T07:00:00.000Z",
        endedAt: null,
        tail: [],
      },
    ];
    await hub.report(MINI);

    expect(sentTo(hub)).toEqual([]);

    box.runs = [];
    await hub.report(MINI);

    expect(sentTo(hub)).toHaveLength(1);
  });
});

const held = async () => {
  const hub = await pressedWhileOff();
  hub.box(MINI).does = "holds";
  void hub.report(MINI);
  await hub.breath();

  return hub;
};

describe("what changes between the machine's number and the request", () => {
  test("nothing changed, so it goes", async () => {
    const hub = await held();
    await hub.take(MINI);
    await hub.take(MINI);

    expect(sentTo(hub)).toHaveLength(1);
  });

  test.each([
    [
      "the person is no owner",
      (hub: Hub) => {
        hub.role("4242", "viewer");
      },
    ],
    [
      "the machine left",
      (hub: Hub) => {
        hub.edit({ leave: [MINI] });
      },
    ],
    [
      "a thing left the setup",
      (hub: Hub) => {
        hub.edit({ drop: [GO] });
      },
    ],
    [
      "a thing is not wanted there",
      (hub: Hub) => {
        hub.edit({ keep: [{ ...GO, machine: MINI, want: "not" }] });
      },
    ],
  ])("%s, so nothing is signed", async (_, change) => {
    const hub = await held();
    change(hub);
    await hub.take(MINI);
    await hub.take(MINI);

    expect(sentTo(hub)).toEqual([]);
  });

  test("somebody took it back, so nothing is signed", async () => {
    const hub = await held();
    const [row] = hub.rows();
    await hub.ask({ ask: "cancel-wait", id: SETUP, wait: row?.id ?? "" });
    await hub.take(MINI);
    await hub.take(MINI);

    expect(sentTo(hub)).toEqual([]);
    expect(hub.rows()).toEqual([]);
  });
});

describe("one request", () => {
  test("is all that two reports close together send", async () => {
    const hub = await pressedWhileOff();
    await Promise.all([hub.report(MINI), hub.report(MINI)]);
    await hub.report(MINI);

    expect(sentTo(hub)).toHaveLength(1);
  });

  test("is not sent again for a report that ends its run with an older list", async () => {
    const hub = await pressedWhileOff();
    await hub.report(MINI);
    hub.finish(MINI, { gets: [] });
    await hub.report(MINI);
    await hub.report(MINI);
    hub.box(MINI).has = [CODEX, GO];
    await hub.report(MINI);

    expect(sentTo(hub)).toHaveLength(1);
    expect(hub.rows()).toEqual([]);
  });

  test("is not sent again by a hub that starts again before the answer", async () => {
    const hub = await pressedWhileOff();
    hub.box(MINI).does = "hides its answer";
    void hub.report(MINI);
    await hub.breath();
    hub.restart();
    hub.box(MINI).does = "answers";
    await hub.report(MINI);

    expect(sentTo(hub)).toHaveLength(1);

    hub.finish(MINI, { gets: [CODEX] });
    await hub.report(MINI);
    await hub.pass(3 * MINUTE);
    await hub.report(MINI);
    await hub.pass(MINUTE);
    await hub.report(MINI);

    expect(sentTo(hub)).toEqual([
      [MINI, ["codex", "go"], false],
      [MINI, ["go"], false],
    ]);
  });

  test("goes again, once, after a hub stopped before it was signed", async () => {
    const hub = await pressedWhileOff();
    hub.box(MINI).does = "holds";
    void hub.report(MINI);
    await hub.breath();
    hub.restart();
    hub.box(MINI).does = "answers";
    await hub.report(MINI);

    expect(sentTo(hub)).toEqual([]);

    await hub.pass(3 * MINUTE);
    await hub.report(MINI);
    await hub.pass(MINUTE);
    await hub.report(MINI);

    expect(sentTo(hub)).toHaveLength(1);
  });

  test("is kept in no table, with nothing of its signature", async () => {
    const hub = await pressedWhileOff();
    const before = hub.stored();
    await hub.report(MINI);
    const during = hub.stored();
    hub.finish(MINI);
    await hub.report(MINI);

    const [copy] = hub.copies;

    const { nonce } = readJson(
      Schema.Struct({ nonce: Schema.String }),
      copy?.body ?? ""
    );

    for (const stored of [before, during, hub.stored()]) {
      expect(stored).not.toContain(copy?.signature);
      expect(stored).not.toContain(nonce);
      expect(stored).not.toContain("nonce");
    }
  });
});

describe("a restart of T3 Code", () => {
  test("is never asked for by a row that waited, which says so", async () => {
    const hub = await pressedWhileOff([CODEX, GO], { t3: [MINI] });
    await hub.report(MINI);
    hub.finish(MINI);
    await hub.report(MINI);
    await hub.pass(MINUTE);
    await hub.report(MINI);

    expect(sentTo(hub)).toEqual([[MINI, ["go"], false]]);
    expect(hub.rows()).toMatchObject([
      { needsRestart: "rule", things: [CODEX] },
    ]);
  });

  test("is not asked for by a press that agreed while the machine was off", async () => {
    const hub = givingHub([MINI], [CODEX], { t3: [MINI] });
    hub.turnOff(MINI);
    await hub.press([MINI], [CODEX], { restart: true });
    hub.turnOn(MINI);
    await hub.report(MINI);

    expect(sentTo(hub)).toEqual([]);
  });

  test("goes with the press itself, for a machine that is on", async () => {
    const hub = givingHub([MINI], [CODEX], { t3: [MINI] });
    await hub.report(MINI);
    await hub.press([MINI], [CODEX], { restart: true });

    expect(sentTo(hub)).toEqual([[MINI, ["codex"], true]]);
  });
});

describe("a machine that stays without it", () => {
  const TAIL = [
    "Error: no release of go fits this machine",
    "  > run `devbox doctor`",
  ];

  const tryOnce = async (hub: Hub) => {
    await hub.report(MINI);
    hub.finish(MINI, { gets: [], tail: TAIL });
    await hub.report(MINI);
    await hub.pass(MINUTE);
    await hub.report(MINI);
  };

  test("is asked twice, and then the row says the machine's words", async () => {
    const hub = await pressedWhileOff([GO]);
    await tryOnce(hub);
    await tryOnce(hub);
    await tryOnce(hub);

    expect(sentTo(hub)).toHaveLength(2);

    expect(await hub.shown()).toMatchObject([
      {
        state: "stopped",
        tries: 2,
        trouble: "No release of go fits this machine.",
      },
    ]);
  });

  test("is asked for what is left where some of it came", async () => {
    const hub = await pressedWhileOff([GO, JQ]);
    await hub.report(MINI);
    hub.finish(MINI, { gets: [JQ], tail: TAIL });
    await hub.report(MINI);
    await hub.pass(MINUTE);
    await hub.report(MINI);

    expect(sentTo(hub)).toEqual([
      [MINI, ["go", "jq"], false],
      [MINI, ["go"], false],
    ]);
  });

  test("is told on the first try, with nothing sent, when it refuses", async () => {
    const hub = await pressedWhileOff([GO]);
    hub.box(MINI).does = "refuses";
    await hub.report(MINI);
    await hub.report(MINI);
    await hub.report(MINI);

    expect(sentTo(hub)).toHaveLength(2);
    expect(hub.rows()).toMatchObject([{ tries: 2 }]);
  });
});

test("the record has the press, and what the machine got with how long it waited", async () => {
  const hub = await pressedWhileOff([GO]);
  await hub.pass(90 * MINUTE);
  await hub.report(MINI);
  hub.finish(MINI);
  await hub.report(MINI);

  expect(hub.recorded()).toMatchObject([
    {
      action: "given",
      machine: MINI,
      by: { login: "user-4242" },
      about: {
        setup: "Everyday",
        things: "go",
        waited: String(90 * MINUTE),
      },
    },
    {
      action: "give",
      machine: null,
      by: { login: "user-4242" },
      about: { setup: "Everyday", machines: MINI, things: "go" },
    },
  ]);
});
