import { describe, expect, test } from "bun:test";

import type { Copying } from "@/lib/copying";
import {
  broughtBy,
  canUpdate,
  lineOf,
  lineWords,
  manyNamed,
  restartWords,
} from "@/lib/setups-lines";
import type { SetupMachine } from "@/lib/setups-lists";
import { notesOn, viewOf } from "@/lib/setups-view";

import {
  folderOf,
  item,
  setupOf,
  unsaid,
  waitOf,
} from "../../../packages/cli/test/support/setups";
import { standingsOf } from "../../../packages/machine/src/setup";
import type { SetupItem, SetupWait } from "../../../packages/machine/src/setup";
import { account, setUp } from "./support/copying";

const WORK = {
  ...item("account", "claudeAgent:claudeAgent_work"),
  name: "Work",
};

const GO = item("tool", "go");
const REX = item("app", "rex");

const KEYS = new Set(["tool/go"]);

const OFF = {
  chosen: null,
  installed: null,
  notTold: "off",
  runs: null,
  state: "offline",
} satisfies Partial<SetupMachine>;

const saidOf = (
  machine: SetupMachine,
  things: readonly SetupItem[],
  copying: Copying | null = null,
  waits: readonly SetupWait[] = []
) => {
  const [standings] = standingsOf(setupOf(["mini"], things, { waits }), [
    machine,
  ]);

  if (standings === undefined) {
    throw new Error("nobody judged mini");
  }

  const line = lineOf({ copying, machine, standings });

  return [lineWords(line, "3d ago"), canUpdate(line)] as const;
};

const mini = (over: Partial<SetupMachine> = {}) =>
  setUp("mini", { apps: ["t3"] }, over);

const stopped = (waits: boolean, why: string | null) =>
  ({ keys: KEYS, phase: "stopped", run: "1", waits, why }) satisfies Copying;

describe("the line of a machine", () => {
  test.each([
    ["Has it all", false, [], {}, null],
    ["1 thing behind", true, [GO], {}, null],
    ["2 things behind", true, [GO, REX], {}, null],
    [
      "Getting 1 thing",
      false,
      [GO],
      {},
      { hasMore: false, keys: KEYS, phase: "asking" },
    ],
    [
      "Getting what it lacks",
      false,
      [GO],
      {},
      { hasMore: false, keys: new Set(), phase: "asking" },
    ],
    [
      "Took it. The hub hears what it has in a minute",
      false,
      [GO],
      {},
      { keys: KEYS, phase: "done", run: "1" },
    ],
    [
      "The disk is full.",
      true,
      [GO],
      {},
      { keys: KEYS, message: "The disk is full.", phase: "refused" },
    ],
    ["It stopped, and said nothing.", true, [GO], {}, stopped(false, null)],
    [
      "Waits to restart T3 Code. Agent sessions are open.",
      true,
      [REX],
      {},
      stopped(true, null),
    ],
    ["Has it all", false, [], {}, stopped(false, "Out of memory.")],
    ["Offline, seen 3d ago", false, [GO], OFF, null],
    [
      "Takes nothing from this hub. 1 behind",
      false,
      [GO],
      { spoke: "untrusted" },
      null,
    ],
    ["Setting itself up. 1 behind", false, [GO], { settingUp: true }, null],
    [
      "1 account to sign in",
      false,
      [WORK],
      { accounts: [account("claudeAgent_work", "Work", { signedIn: false })] },
      null,
    ],
  ] satisfies readonly (readonly [
    string,
    boolean,
    readonly SetupItem[],
    Partial<SetupMachine>,
    Copying | null,
  ])[])("says %p", (words, takesUpdate, things, over, copying) => {
    expect(saidOf(mini(over), things, copying)).toEqual([words, takesUpdate]);
  });

  test("says that a machine takes nothing before its devbox is newer", () => {
    const { copying: _, ...older } = mini();

    expect(saidOf(older, [GO])).toEqual([
      "Needs a newer devbox. 1 behind",
      false,
    ]);
  });

  test.each([
    ["Has not said all of what it has", [item("app", "t3"), WORK]],
    ["1 thing behind", [GO, WORK]],
    ["Has it all", [item("app", "t3")]],
  ] as const)(
    "says %p while T3 Code there has not said its accounts",
    (words, things) => {
      expect(saidOf(unsaid(mini()), things)[0]).toBe(words);
    }
  );

  test("says that a machine does not say what it has", () => {
    expect(
      saidOf(unsaid(mini({ ...OFF, state: "online", t3: null })), [GO])
    ).toEqual(["Does not say what it has", false]);
  });

  test("says that the hub lists the machine no more", () => {
    const line = lineOf({
      copying: null,
      machine: null,
      standings: { machine: "mini", standings: [] },
    });

    expect(lineWords(line, null)).toBe("Not on this hub any more");
  });
});

const REVIEW = "acme-tools/agent-skills@review";
const PLAN = "acme-tools/agent-skills@plan";
const KIT = "studio-kit/skills";

const NOW = Date.parse("2026-12-02T10:00:00Z");

const skillLine = (
  refs: readonly string[],
  over: Partial<SetupMachine>,
  {
    copying = null,
    followed,
    others = [],
  }: {
    readonly copying?: Copying | null;
    readonly followed?: Copying;
    readonly others?: readonly SetupMachine[];
  } = {}
) => {
  const machine = mini(over);
  const machines = [machine, ...others];
  const names = machines.map(({ name }) => name);

  const setup = setupOf(
    names,
    refs.map((ref) => item("skill", ref))
  );

  const [standings] = standingsOf(setup, machines);

  if (standings === undefined) {
    throw new Error("nobody judged mini");
  }

  const line = lineOf({
    brought: broughtBy(followed, copying),
    notes: notesOn(viewOf(setup, machines), "mini"),
    now: NOW,
    copying,
    machine,
    standings,
  });

  return [lineWords(line, "3d ago"), canUpdate(line)] as const;
};

const withText = (refs: readonly string[], text: string) => {
  const folder = folderOf(refs);

  return {
    ...folder,
    skills: folder.skills.map((skill) => ({ ...skill, hashes: [text] })),
  };
};

const unsourced = (refs: readonly string[]) => {
  const folder = folderOf(refs, { knowsSources: false });

  return {
    ...folder,
    skills: folder.skills.map((skill) => ({ ...skill, source: null })),
  };
};

const ended = (run: string) =>
  ({
    at: null,
    keys: new Set<string>(),
    phase: "ended",
    run,
  }) satisfies Copying;

const OLDER = "2026-11-28T10:00:00Z";

const REFUSED = {
  keys: KEYS,
  message: "20 presses wait for it already.",
  phase: "refused",
} satisfies Copying;

const TROUBLE = "devbox could not fetch acme-tools/skills.";
const TRIED = { tries: 1, trouble: TROUBLE } as const;

describe("the line of a machine that something waits for", () => {
  test.each<
    readonly [
      string,
      boolean,
      readonly Partial<SetupWait>[],
      Partial<SetupMachine>,
      Copying | null,
    ]
  >([
    ["1 thing waits", false, [{}], {}, null],
    ["2 things wait", false, [{}, {}], {}, null],
    ["1 thing behind. 1 wait", true, [{}], {}, null],
    ["Offline, seen 3d ago. 2 wait", false, [{}, {}], OFF, null],
    ["Offline, seen 3d ago. 1 wait", false, [{}], OFF, null],
    [
      `Offline, seen 3d ago. 1 wait. ${REFUSED.message}`,
      false,
      [{}],
      OFF,
      REFUSED,
    ],
    ["2 things on the way", false, [{ state: "going" }, {}], {}, null],
    [`${TROUBLE} The hub tries once more.`, false, [TRIED, {}], {}, null],
    [TROUBLE, true, [{ ...TRIED, state: "stopped", tries: 2 }], {}, null],
    [
      "It stopped, and said nothing.",
      true,
      [{ state: "stopped", tries: 2 }],
      {},
      null,
    ],
    [
      "Waits for a yes to restart T3 Code",
      true,
      [{ state: "needs-restart" }],
      {},
      null,
    ],
    ["2 things behind", true, [{ state: "no-owner" }], {}, null],
    ["Setting itself up. 2 behind", false, [{}], { settingUp: true }, null],
  ])("says %p", (words, takesUpdate, waits, over, copying) => {
    const isAll = words.startsWith("1 thing waits");
    const things = isAll ? [GO] : [GO, REX];

    const rows = waits.map((wait, nth) =>
      waitOf("mini", [things[nth] ?? GO], { id: `w${nth}`, ...wait })
    );

    expect(saidOf(mini(over), things, copying, rows)).toEqual([
      words,
      takesUpdate,
    ]);
  });

  test("says what waits for it, and no more what its last list lacks", () => {
    const review = item("skill", "acme-tools/skills@review");

    const away = mini({
      ...OFF,
      last: { folder: folderOf([]), readAt: "2026-12-25T08:00:00.000Z" },
    });

    expect(saidOf(away, [GO, review])[0]).toContain("Its list from");
    expect(saidOf(away, [GO, review], null, [waitOf("mini", [GO])])[0]).toBe(
      "Offline, seen 3d ago. 1 wait"
    );
  });
});

describe("the skills in the line of a machine", () => {
  test.each([
    ["Has it all", false, { folder: folderOf([REVIEW, PLAN]) }],
    ["1 thing behind", true, { folder: folderOf([REVIEW]) }],
    ["2 things behind", true, { folder: folderOf([]) }],
    [
      "Has it all",
      false,
      {
        folder: folderOf([], {
          skills: [
            { broken: null, name: "garden", source: null },
            ...folderOf([PLAN, REVIEW]).skills,
          ],
        }),
      },
    ],
    [
      "Has another review",
      false,
      {
        folder: folderOf([], {
          skills: [
            ...folderOf([PLAN]).skills,
            { broken: null, name: "review", source: null },
          ],
        }),
      },
    ],
    [
      "2 things behind",
      true,
      {
        folder: folderOf([], {
          skills: folderOf([PLAN, REVIEW]).skills.map((skill) => ({
            ...skill,
            broken: "no-file",
          })),
        }),
      },
    ],
    [
      "It cannot say where its skills are from",
      false,
      { folder: unsourced([REVIEW, PLAN]) },
    ],
    [
      "Some of its folders cannot be read",
      false,
      { folder: folderOf([PLAN], { unread: 1 }) },
    ],
    [
      "It has more skills than its list holds",
      false,
      { folder: folderOf([PLAN], { left: 4 }) },
    ],
    [
      "The hub is reading its skills",
      false,
      { folder: null, notTold: "reading" },
    ],
    [
      "Its devbox is too old to say its skills",
      false,
      { folder: null, notTold: "old-devbox" },
    ],
    [
      "The hub could not read its skills, and tries again",
      false,
      { folder: null, notTold: "trouble" },
    ],
    [
      "Its devboxd does not let the hub read its skills",
      false,
      { folder: null, notTold: "not-allowed" },
    ],
    ["Offline, seen 3d ago", false, OFF],
    [
      "Offline, seen 3d ago. Its list from 4d ago has every skill",
      false,
      {
        ...OFF,
        last: { folder: folderOf([REVIEW, PLAN]), readAt: OLDER },
      },
    ],
    [
      "Offline, seen 3d ago. Its list from 4d ago lacks 1 skill",
      false,
      { ...OFF, last: { folder: folderOf([PLAN]), readAt: OLDER } },
    ],
    [
      "Offline, seen 3d ago. Its list from 4d ago does not hold all of them",
      false,
      {
        ...OFF,
        last: { folder: folderOf([PLAN], { left: 2 }), readAt: OLDER },
      },
    ],
    [
      "Offline, seen 3d ago. Its list from 4d ago does not say where its skills are from",
      false,
      {
        ...OFF,
        last: { folder: unsourced([REVIEW, PLAN]), readAt: OLDER },
      },
    ],
  ] satisfies readonly (readonly [string, boolean, Partial<SetupMachine>])[])(
    "say %p",
    (words, takesUpdate, over) => {
      expect(skillLine([REVIEW, PLAN], over)).toEqual([words, takesUpdate]);
    }
  );

  test("count what is behind beside why there may be more", () => {
    const over = {
      apps: [],
      chosen: { agents: [], apps: ["rex"], skills: [], tools: [] },
      folder: null,
      notTold: "reading",
    } satisfies Partial<SetupMachine>;

    const [standings] = standingsOf(
      setupOf(["mini"], [REX, item("skill", REVIEW)]),
      [mini(over)]
    );

    if (standings === undefined) {
      throw new Error("nobody judged mini");
    }

    expect(
      lineWords(lineOf({ copying: null, machine: mini(over), standings }), null)
    ).toBe("1 thing behind. The hub is reading its skills");
  });

  test("have another text on one machine of three, which still has it all", () => {
    const others = ["desk-1", "laptop"].map((name) =>
      setUp(name, {}, { folder: withText([REVIEW], "a") })
    );

    expect(
      skillLine([REVIEW], { folder: withText([REVIEW], "b") }, { others })
    ).toEqual(["Has it all. 1 skill has another text", false]);
    expect(
      skillLine([REVIEW], { folder: withText([REVIEW], "a") }, { others })
    ).toEqual(["Has it all", false]);
  });

  test("are fewer of a whole repo than on another machine", () => {
    const others = [
      setUp(
        "desk-1",
        {},
        {
          folder: folderOf([`${KIT}@motion`, `${KIT}@tidy`, `${KIT}@type`]),
        }
      ),
    ];

    expect(
      skillLine([KIT], { folder: folderOf([`${KIT}@tidy`]) }, { others })
    ).toEqual([`Lacks 2 skills of ${KIT} that others have`, false]);
    expect(skillLine([KIT], { folder: folderOf([`${KIT}@tidy`]) })).toEqual([
      "Has it all",
      false,
    ]);
  });

  test("did not come by an update that ended well", () => {
    const followed = {
      keys: new Set([`skill/${REVIEW}`]),
      phase: "done",
      run: "1",
    } satisfies Copying;

    const over = { folder: folderOf([]) };

    expect(
      skillLine([REVIEW], over, { copying: ended("1"), followed })
    ).toEqual(["The update ended, and review did not come by it", true]);
    expect(
      skillLine([REVIEW], over, {
        copying: ended("2"),
        followed,
      })
    ).toEqual(["1 thing behind", true]);
  });
});

describe("a question before T3 Code restarts", () => {
  test("names what restarts it and where", () => {
    expect(
      restartWords([
        { machine: "laptop", restarts: ["Rex"] },
        { machine: "desk-1", restarts: [] },
        { machine: "mini", restarts: ["Rex", "Codex"] },
      ])
    ).toBe(
      "Installing Rex and Codex restarts T3 Code on laptop and mini, which ends the agent sessions open in it."
    );
  });

  test("is not asked where nothing restarts", () => {
    expect(restartWords([{ machine: "desk-1", restarts: [] }])).toBeNull();
  });
});

test.each([
  [[], ""],
  [["a"], "a"],
  [["a", "b"], "a and b"],
  [["a", "b", "c", "d"], "a, b, c and d"],
  [["a", "b", "c", "d", "e"], "a, b, c and 2 more"],
])("the names %p read as %p", (names, words) => {
  expect(manyNamed(names)).toBe(words);
});
