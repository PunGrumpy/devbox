import { describe, expect, test } from "bun:test";

import type { Machine } from "@/lib/machines";
import {
  askAgainMs,
  requestLists,
  revsOf,
  withFolder,
  withFolders,
} from "@/lib/setups-lists";
import type { HeldList, HeldLists, NotTold } from "@/lib/setups-lists";

import { machine } from "./support/machine";

const REV = "0a1b2c3d4e5f";
const OLD_REV = "ffffffffffff";
const READ_AT = "2026-12-02T09:58:00Z";

const summary = (over: Partial<NonNullable<Machine["skills"]>> = {}) => ({
  broken: 0,
  count: 1,
  repos: 1,
  rev: REV,
  unlisted: 0,
  unread: 0,
  unseen: {},
  unsourced: 0,
  ...over,
});

const FOLDER = {
  knowsSources: true,
  left: 0,
  skills: [
    {
      broken: null,
      hashes: ["a"],
      name: "review",
      source: "acme-tools/agent-skills",
    },
  ],
};

const held = (over: Partial<HeldList> = {}) =>
  ({
    folder: FOLDER,
    readAt: READ_AT,
    rev: REV,
    state: "current",
    ...over,
  }) satisfies HeldList;

const NO_LIST = { folder: null, readAt: null, rev: null };

describe("the skills folder of a machine", () => {
  test("is what the list says while the list has the rev the machine says", () => {
    expect(
      withFolder(machine("mini", { skills: summary({ unread: 2 }) }), held())
    ).toMatchObject({
      folder: { ...FOLDER, unread: 2 },
      last: null,
      notTold: null,
    });
  });

  test.each([
    ["old-devbox", {}, held()],
    ["untrusted", { spoke: "untrusted" }, held()],
    ["reading", { skills: summary() }, held({ rev: OLD_REV })],
    [
      "reading",
      { skills: summary() },
      held({ rev: OLD_REV, state: "changing" }),
    ],
    ["reading", { skills: summary() }, held({ ...NO_LIST, state: "asking" })],
    ["reading", { skills: summary() }, undefined],
    [
      "trouble",
      { skills: summary() },
      held({ ...NO_LIST, state: "no-answer" }),
    ],
    [
      "trouble",
      { skills: summary() },
      held({ ...NO_LIST, state: "unreadable" }),
    ],
    [
      "not-allowed",
      { skills: summary() },
      held({ ...NO_LIST, state: "not-allowed" }),
    ],
    ["off", { skills: summary(), state: "offline" }, held()],
  ] satisfies readonly (readonly [
    NotTold,
    Partial<Machine>,
    HeldList | undefined,
  ])[])("is not known, because %s", (notTold, over, list) => {
    expect(withFolder(machine("mini", over), list)).toMatchObject({
      folder: null,
      notTold,
    });
  });

  test("of a machine that is off is the last one the hub read, with its date", () => {
    const off = machine("mini", { state: "offline" });

    expect(withFolder(off, held({ rev: OLD_REV })).last).toEqual({
      folder: { ...FOLDER, unread: 0 },
      readAt: READ_AT,
    });
    expect(withFolder(off, held(NO_LIST)).last).toBeNull();
  });

  test("is on its way before the first answer, and missing after one that failed", () => {
    const all = [machine("mini", { skills: summary() })];

    const why = (isFailed: boolean) =>
      withFolders(all, null, isFailed).map(({ notTold }) => notTold);

    expect([why(false), why(true)]).toEqual([["coming"], ["failed"]]);
  });
});

const sentList = (source: string | null) => ({
  knowsSources: true,
  left: 0,
  readAt: READ_AT,
  rev: REV,
  skills: [{ broken: null, hashes: ["a"], name: "review", source }],
});

interface Said {
  readonly list?: ReturnType<typeof sentList>;
  readonly machine?: string;
  readonly others?: readonly {
    readonly list: null;
    readonly machine: string;
    readonly state: string;
  }[];
  readonly state?: string;
}

const answer = (body: Said, status = 200) => {
  const asked: string[] = [];

  return {
    asked,
    request: async (path: string) => {
      await Promise.resolve();
      asked.push(path);

      return Response.json(body, { status });
    },
  };
};

const listsBy = async (asking: ReturnType<typeof requestLists>) => {
  const got = await asking;

  if (!got.ok) {
    throw new Error(got.message);
  }

  return got.value satisfies HeldLists;
};

describe("the lists of every machine", () => {
  test("come by one request, to the machine with the fewest skills", async () => {
    const { asked, request } = answer({
      list: sentList("Acme-Tools/agent-skills"),
      machine: "Mini",
      others: [{ list: null, machine: "desk-1", state: "untold" }],
      state: "current",
    });

    const lists = await listsBy(
      requestLists(
        [
          machine("desk-1", { skills: summary({ count: 163 }) }),
          machine("Mini", { skills: summary({ count: 4 }) }),
        ],
        request
      )
    );

    expect(asked).toEqual(["/api/machines/Mini/skills"]);
    expect([...lists.keys()]).toEqual(["mini", "desk-1"]);
    expect(lists.get("desk-1")).toMatchObject({
      folder: null,
      state: "untold",
    });
  });

  test("say nothing of a source that no machine could fetch from", async () => {
    const { request } = answer({
      list: sentList("https://git.example.com/skills.git"),
      machine: "mini",
      others: [],
      state: "current",
    });

    const lists = await listsBy(requestLists([machine("mini")], request));

    expect(lists.get("mini")?.folder?.skills).toMatchObject([
      { name: "review", source: null },
    ]);
  });

  test("ask nobody where the hub has no machine", async () => {
    const { asked, request } = answer({});

    expect(await requestLists([], request)).toEqual({
      ok: true,
      value: new Map(),
    });
    expect(asked).toEqual([]);
  });

  test("do not come from a hub that answers something else", async () => {
    const { request } = answer({ machine: "mini" });

    expect(await requestLists([machine("mini")], request)).toMatchObject({
      ok: false,
    });
  });
});

describe("how soon the page asks again", () => {
  const mini = machine("mini", { skills: summary() });

  test.each([
    ["not at all where every list is there", held(), null],
    [
      "soon while the hub reads a list",
      held({ ...NO_LIST, state: "asking" }),
      3000,
    ],
    [
      "later where the hub had no answer",
      held({ ...NO_LIST, state: "no-answer" }),
      60_000,
    ],
    [
      "later where the hub holds another list than the machine says",
      held({ rev: OLD_REV }),
      60_000,
    ],
  ] satisfies readonly (readonly [string, HeldList, number | null])[])(
    "is %s",
    (_, list, ms) => {
      const lists = new Map([["mini", list]]);

      expect(askAgainMs(withFolders([mini], lists), lists)).toBe(ms);
    }
  );

  test("is at once when a machine says another rev, comes or goes off", () => {
    const now = revsOf([mini]);

    expect(revsOf([machine("mini", { skills: summary() })])).toBe(now);
    expect(
      revsOf([machine("mini", { skills: summary({ rev: OLD_REV }) })])
    ).not.toBe(now);
    expect(revsOf([{ ...mini, state: "offline" }])).not.toBe(now);
  });
});
