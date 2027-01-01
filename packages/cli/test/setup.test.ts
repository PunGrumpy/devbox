import { describe, expect, test } from "bun:test";

import { ACCOUNT_DRIVERS } from "@devbox/machine/accounts.ts";
import {
  keptOnJoin,
  linked,
  linkOf,
  missingOn,
  OWN_TOOLS,
  standingsOf,
} from "@devbox/machine/setup.ts";
import type {
  AccountHere,
  MachineHere,
  Setup,
  SetupItem,
  SetupWait,
  Stand,
  ThingId,
} from "@devbox/machine/setup.ts";
import { TOOL_IDS } from "@devbox/machine/tool-list.ts";

import { seeded } from "./search/search.ts";
import type { Random } from "./search/search.ts";
import {
  account,
  folderOf,
  given,
  item,
  keep,
  machineHere,
  offline,
  setupOf,
  thing,
  unsaid,
} from "./support/setups.ts";

const HAS = { answer: "has", as: null, isOff: false } satisfies Stand;

const standsOn = (
  setup: Setup,
  machines: readonly MachineHere[],
  name = "mini"
) =>
  standingsOf(setup, machines)
    .filter(({ machine }) => machine === name)
    .flatMap(({ standings }) =>
      standings.map((each) => [each.thing.id, each.stand] as const)
    );

const answersOn = (...asked: Parameters<typeof standsOn>) =>
  standsOn(...asked).map(([id, stand]) => [id, stand?.answer ?? null]);

const run = (what: string, status: string) => ({
  runs: [
    { id: "1", status: "worked", what: "update" },
    { id: "2", status, what },
  ],
});

const WORK = "claudeAgent:claude_work";

const signedOut = (id: string) => ({ ...account(id), signedIn: false });

const takesAny = ({ chosen, ...rest }: MachineHere) =>
  ({
    ...rest,
    chosen: chosen === null ? null : { ...chosen, anyTool: true },
  }) satisfies MachineHere;

const REVIEW = "made-up/skills@review";

const BY_HAND = { broken: null, name: "review", source: null };

const withFolder = (
  folder: MachineHere["folder"],
  rest?: Parameters<typeof machineHere>[1]
) => ({ ...machineHere("mini", rest), folder }) satisfies MachineHere;

type Case = readonly [
  what: string,
  listed: SetupItem,
  machine: MachineHere,
  stand: Stand | null,
];

const CASES: readonly Case[] = [
  [
    "an agent that is there",
    item("agent", "codex"),
    machineHere("mini", { agents: ["codex"] }),
    HAS,
  ],
  [
    "an agent that is not",
    item("agent", "codex"),
    machineHere("mini"),
    { answer: "missing" },
  ],
  [
    "an agent that is chosen and not there",
    item("agent", "codex"),
    machineHere("mini", {
      agents: ["codex"],
      installed: { agents: [], tools: [] },
    }),
    { answer: "missing" },
  ],
  [
    "one that a run puts there now",
    item("agent", "codex"),
    machineHere("mini", {
      agents: ["codex"],
      installed: { agents: [], tools: [] },
      ...run("apply", "running"),
    }),
    { answer: "on-its-way" },
  ],
  [
    "one that a copy brings now",
    item("tool", "go"),
    machineHere("mini", run("copy", "running")),
    { answer: "on-its-way" },
  ],
  [
    "one that an update does not bring",
    item("tool", "go"),
    machineHere("mini", run("update", "running")),
    { answer: "missing" },
  ],
  [
    "a tool of mise's on a machine whose devbox is older",
    item("tool", "ripgrep"),
    machineHere("mini"),
    { answer: "cannot", why: "old-devbox" },
  ],
  [
    "a tool of mise's that a person put on such a machine",
    item("tool", "ripgrep"),
    machineHere("mini", { tools: ["ripgrep"] }),
    HAS,
  ],
  [
    "a tool of mise's on a machine that takes any",
    item("tool", "ripgrep"),
    takesAny(machineHere("mini")),
    { answer: "missing" },
  ],
  [
    "a tool where nobody judges tools",
    item("tool", "go"),
    machineHere("mini", {
      tools: ["go"],
      installed: { agents: [], tools: null },
    }),
    HAS,
  ],
  ["T3 Code that runs", item("app", "t3"), machineHere("mini"), HAS],
  [
    "Rex on a Mac",
    item("app", "rex"),
    machineHere("mini", { kind: "mac" }),
    { answer: "cannot", why: "no-mac-build" },
  ],
  [
    "Rex on Linux",
    item("app", "rex"),
    machineHere("mini"),
    { answer: "missing" },
  ],
  [
    "a skill that is in the folder, its repo in other capitals",
    item("skill", "Made-Up/skills@review"),
    withFolder(folderOf(["made-up/skills@review"])),
    HAS,
  ],
  [
    "a skill that was chosen and is not in the folder",
    item("skill", REVIEW),
    withFolder(folderOf([]), { skillRefs: [REVIEW] }),
    { answer: "missing" },
  ],
  [
    "a skill of a repo that was chosen whole and is not in the folder",
    item("skill", REVIEW),
    withFolder(folderOf(["made-up/skills@plan"]), {
      skillRefs: ["made-up/skills"],
    }),
    { answer: "missing" },
  ],
  [
    "a skill that nobody chose and somebody put in the folder",
    item("skill", REVIEW),
    withFolder(folderOf([REVIEW])),
    HAS,
  ],
  [
    "a skill in the folder where the last run failed",
    item("skill", REVIEW),
    withFolder(folderOf([REVIEW]), {
      skillRefs: [REVIEW],
      ...run("copy", "failed"),
    }),
    HAS,
  ],
  [
    "a chosen skill that a run puts there now",
    item("skill", REVIEW),
    withFolder(folderOf([]), {
      skillRefs: [REVIEW],
      ...run("apply", "running"),
    }),
    { answer: "on-its-way" },
  ],
  [
    "a skill in the folder where devbox is not set up",
    item("skill", REVIEW),
    { ...offline("mini"), folder: folderOf([REVIEW]) },
    HAS,
  ],
  [
    "a skill whose name one from another repo has",
    item("skill", REVIEW),
    withFolder(folderOf(["other/skills@review"])),
    { answer: "cannot", why: "another-skill" },
  ],
  [
    "a skill whose name one has that somebody put there by hand",
    item("skill", REVIEW),
    withFolder(folderOf([], { skills: [BY_HAND] })),
    { answer: "cannot", why: "another-skill" },
  ],
  [
    "a skill whose name is there where the machine knows no sources",
    item("skill", REVIEW),
    withFolder(folderOf([], { knowsSources: false, skills: [BY_HAND] })),
    null,
  ],
  [
    "a skill whose name is not there where the machine knows no sources",
    item("skill", "made-up/skills@plan"),
    withFolder(folderOf([], { knowsSources: false, skills: [BY_HAND] })),
    { answer: "missing" },
  ],
  [
    "a skill that no agent there can read",
    item("skill", REVIEW),
    withFolder(
      folderOf([], {
        skills: [{ ...BY_HAND, broken: "no-file", source: "made-up/skills" }],
      })
    ),
    { answer: "missing" },
  ],
  [
    "a skill that comes after the ones the list has room for",
    item("skill", REVIEW),
    withFolder(folderOf(["made-up/skills@plan"], { left: 2 })),
    null,
  ],
  [
    "a skill that would be among the ones the list has room for",
    item("skill", "made-up/skills@design"),
    withFolder(folderOf(["made-up/skills@plan"], { left: 2 })),
    { answer: "missing" },
  ],
  [
    "a skill that may be in a folder devbox cannot read",
    item("skill", REVIEW),
    withFolder(folderOf([], { unread: 1 })),
    null,
  ],
  [
    "a chosen skill where nobody knows the folder",
    item("skill", REVIEW),
    withFolder(null, { skillRefs: [REVIEW] }),
    null,
  ],
  [
    "a whole repo of which one skill is in the folder",
    item("skill", "made-up/skills"),
    withFolder(folderOf([REVIEW])),
    HAS,
  ],
  [
    "a whole repo that was chosen and has no skill in the folder",
    item("skill", "made-up/skills"),
    withFolder(folderOf(["other/skills@plan"]), {
      skillRefs: ["made-up/skills"],
    }),
    { answer: "missing" },
  ],
  [
    "a whole repo where the machine knows no sources",
    item("skill", "made-up/skills"),
    withFolder(folderOf([], { knowsSources: false, skills: [BY_HAND] })),
    null,
  ],
  [
    "a whole repo where the list has no room for every skill",
    item("skill", "made-up/skills"),
    withFolder(folderOf(["other/skills@plan"], { left: 1 })),
    null,
  ],
  [
    "an account that is signed in",
    item("account", WORK),
    machineHere("mini", { accounts: [account("claude_work")] }),
    HAS,
  ],
  [
    "an account nobody is signed in to",
    item("account", WORK),
    machineHere("mini", { accounts: [signedOut("claude_work")] }),
    { answer: "sign-in" },
  ],
  [
    "an account that is not there",
    item("account", WORK),
    machineHere("mini"),
    { answer: "missing" },
  ],
  [
    "an account that is turned off there",
    item("account", WORK),
    machineHere("mini", { copying: { off: ["claude_work"], unlisted: 0 } }),
    { ...HAS, isOff: true },
  ],
  [
    "an account past the ones a report has room for",
    item("account", WORK),
    machineHere("mini", {
      copying: { off: [], unlisted: 1, rest: [signedOut("claude_work")] },
    }),
    { answer: "sign-in" },
  ],
  [
    "an account that is not among the ones a report has room for, nor among the rest",
    item("account", WORK),
    machineHere("mini", {
      copying: { off: [], unlisted: 1, rest: [signedOut("claude_home")] },
    }),
    { answer: "missing" },
  ],
  [
    "an account that may be one of the rest the machine does not name",
    item("account", WORK),
    machineHere("mini", {
      copying: { off: [], unlisted: 2, rest: [signedOut("claude_home")] },
    }),
    null,
  ],
  [
    "an account that may be one the machine does not name",
    item("account", WORK),
    machineHere("mini", { copying: { off: [], unlisted: 3 } }),
    null,
  ],
  [
    "an account whose id another agent has there",
    item("account", WORK),
    machineHere("mini", {
      accounts: [{ ...account("claude_work"), driver: "codex" }],
    }),
    { answer: "cannot", why: "another-account" },
  ],
  [
    "an account where there is no T3 Code to keep it in",
    item("account", WORK),
    machineHere("mini", { t3: null }),
    { answer: "cannot", why: "no-t3" },
  ],
  [
    "an account where T3 Code is chosen and does not run yet",
    item("account", WORK),
    machineHere("mini", { apps: ["t3"], t3: null }),
    { answer: "missing" },
  ],
  [
    "an account where T3 Code runs and has not said which it has",
    item("account", WORK),
    unsaid(machineHere("mini")),
    null,
  ],
  [
    "an account where T3 Code is chosen and has not said which it has",
    item("account", WORK),
    unsaid(machineHere("mini", { apps: ["t3"], t3: null })),
    null,
  ],
  [
    "anything on a machine that is off",
    item("agent", "codex"),
    offline("mini"),
    null,
  ],
];

test.each([
  ["comes with the list", item("app", "t3"), [], { answer: "missing" }],
  [
    "was taken out of the list",
    item("app", "t3", "out"),
    [],
    { answer: "cannot", why: "no-t3" },
  ],
  [
    "is left out on the machine",
    item("app", "t3"),
    [keep("mini", item("app", "t3"), "not")],
    { answer: "cannot", why: "no-t3" },
  ],
] as const)(
  "an account on a machine without T3 Code, which %s",
  (_, t3, keeps, stand) => {
    const setup = setupOf(["mini"], [item("account", WORK), t3], { keeps });

    expect(standsOn(setup, [machineHere("mini", { t3: null })])).toContainEqual(
      [WORK, stand]
    );
  }
);

test("an account without a name goes by its id", () => {
  const nameless = { ...account("claude_work"), name: " " };

  expect(
    linkOf([machineHere("mini", { accounts: [nameless] })]).map(
      ({ thing: { id, name } }) => [id, name]
    )
  ).toContainEqual([WORK, "claude_work"]);
});

test("the tools that every devbox takes are the ones on its own list", () => {
  expect([...OWN_TOOLS].toSorted()).toEqual([...TOOL_IDS].toSorted());
});

describe("how a thing in the list stands on a machine", () => {
  test.each(CASES)("%s", (_, listed, machine, stand) => {
    expect(standsOn(setupOf(["mini"], [listed]), [machine])).toContainEqual([
      listed.id,
      stand,
    ]);
  });

  test("a machine the hub forgot says nothing", () => {
    expect(standsOn(setupOf(["mini"], [item("agent", "codex")]), [])).toEqual([
      ["codex", null],
    ]);
  });

  test("Rex on a Mac is not behind", () => {
    const setup = setupOf(["mini"], [item("app", "rex"), item("tool", "go")]);
    const [mini] = standingsOf(setup, [machineHere("mini", { kind: "mac" })]);

    expect(mini === undefined ? [] : missingOn(mini)).toEqual([
      item("tool", "go"),
    ]);
  });

  test("what waits is shown until the machine has it", () => {
    const wait: SetupWait = {
      id: "1",
      machine: "Mini",
      things: [{ kind: "agent", id: "codex" }],
      at: "2026-12-29T08:00:00.000Z",
      by: "made-up-owner",
      until: "2027-01-12T08:00:00.000Z",
      tries: 0,
      trouble: null,
      state: "waits",
    };

    const setup = setupOf(["mini"], [item("agent", "codex")], {
      waits: [wait],
    });

    expect(standsOn(setup, [offline("mini")])).toEqual([
      ["codex", { wait, answer: "waits" }],
    ]);

    expect(answersOn(setup, [machineHere("mini")])[0]).toEqual([
      "codex",
      "waits",
    ]);

    expect(
      answersOn(setup, [machineHere("mini", { agents: ["codex"] })])[0]
    ).toEqual(["codex", "has"]);
  });
});

describe("what a person said of one machine", () => {
  const codex = item("agent", "codex");
  const there = machineHere("mini", { agents: ["codex"], t3: null });
  const lacks = machineHere("mini", { t3: null });

  test.each([
    ["not", "not-here", there, true],
    ["not", "not-here", lacks, false],
    ["has", "only-here", there, true],
    ["has", "only-here", lacks, false],
    ["not", "not-here", offline("mini"), null],
  ] as const)(
    "%s wins over the list as %s",
    (want, answer, machine, isThere) => {
      const said = keep("MINI", codex, want);
      const setup = setupOf(["mini"], [codex], { keeps: [said] });
      const [mini] = standingsOf(setup, [machine]);

      expect(mini?.standings).toEqual([
        { thing: codex, stand: { answer, isThere, keep: said } },
      ]);

      expect(mini === undefined ? null : missingOn(mini)).toEqual([]);
    }
  );

  test("only here is not found there again, and has its name", () => {
    const mine = account("claude_mine", undefined, "Mine");

    const said = keep(
      "mini",
      thing("account", "claudeAgent:claude_mine"),
      "has"
    );

    const setup = setupOf(["mini", "desk-1"], [], { keeps: [said] });

    const machines = [
      machineHere("mini", { accounts: [mine], t3: null }),
      machineHere("desk-1", { t3: null }),
    ];

    expect(standingsOf(setup, machines)).toEqual([
      {
        machine: "mini",
        standings: [
          {
            thing: thing("account", "claudeAgent:claude_mine", "Mine"),
            stand: { answer: "only-here", isThere: true, keep: said },
          },
        ],
      },
      { machine: "desk-1", standings: [] },
    ]);
  });
});

const found = (wasIn: boolean) => ({ wasIn, answer: "found" }) satisfies Stand;

describe("what was found on a machine", () => {
  test("is what the list lacks, and says when it was in the list once", () => {
    const setup = setupOf(
      ["mini"],
      [
        item("app", "t3"),
        item("tool", "go", "out"),
        item("skill", "made-up/skills"),
      ]
    );

    const mini = machineHere("mini", {
      agents: ["codex"],
      tools: ["go"],
      skillRefs: ["made-up/skills@review", "evil/skills@x"],
      accounts: [
        { ...account("claudeAgent"), name: "Claude" },
        { ...account("cursor-2"), driver: "cursor" },
        account("claude_work"),
      ],
    });

    expect(standsOn(setup, [mini])).toEqual([
      ["t3", HAS],
      ["made-up/skills", HAS],
      ["codex", found(false)],
      ["go", found(true)],
      ["evil/skills@x", found(false)],
      [WORK, found(false)],
    ]);
  });

  test("is every skill that a machine can fetch, whoever put it there", () => {
    const mini = withFolder(
      folderOf([], {
        skills: [
          { ...BY_HAND, name: "by-hand" },
          { ...BY_HAND, broken: "gone", name: "gone", source: "made-up/other" },
          { ...BY_HAND, name: "No Ref", source: "made-up/other" },
          { ...BY_HAND, name: "plan", source: "made-up/skills" },
          { ...BY_HAND, name: "tidy", source: "made-up/other" },
        ],
      }),
      { skillRefs: ["Made-Up/skills", "made-up/gone"], t3: null }
    );

    expect(standsOn(setupOf(["mini"], []), [mini])).toEqual([
      ["Made-Up/skills", found(false)],
      ["made-up/other@tidy", found(false)],
    ]);
  });

  test("is no agent it chose and does not have", () => {
    const mini = machineHere("mini", {
      t3: null,
      agents: ["codex"],
      installed: { agents: [], tools: [] },
    });

    expect(standsOn(setupOf(["mini"], []), [mini])).toEqual([]);
  });
});

const both = (desk: readonly AccountHere[], mini: readonly AccountHere[]) =>
  [
    machineHere("desk-1", { accounts: desk, t3: null }),
    machineHere("mini", { accounts: mini, t3: null }),
  ] as const;

describe("which accounts are the same", () => {
  const setup = setupOf(["desk-1", "mini"], [item("account", WORK)]);

  test("one id with two numbers is two, and neither goes to the other", () => {
    const machines = both(
      [account("claude_work", 1)],
      [account("claude_work", 2)]
    );

    expect(standsOn(setup, machines, "desk-1")).toEqual([[WORK, HAS]]);
    expect(standsOn(setup, machines)).toEqual([
      [WORK, { answer: "cannot", why: "another-account" }],
    ]);
    expect(standingsOf(setup, machines).flatMap(missingOn)).toEqual([]);

    const rows = linkOf(machines);

    expect(rows.map(({ on, to, why }) => ({ on, to, why }))).toEqual([
      {
        on: [{ machine: "desk-1", id: WORK }],
        to: "there",
        why: "another-account",
      },
      {
        on: [{ machine: "mini", id: WORK }],
        to: "there",
        why: "another-account",
      },
    ]);
    expect(linked(rows)).toEqual({
      things: [],
      keeps: [
        { kind: "account", id: WORK, machine: "desk-1", want: "has" },
        { kind: "account", id: WORK, machine: "mini", want: "has" },
      ],
    });
  });

  test("one number under two ids is one, and is not added twice", () => {
    const machines = both(
      [account("claude_work", 1)],
      [account("claude_job", 1)]
    );

    expect(standsOn(setup, machines)).toEqual([
      [WORK, { ...HAS, as: "claude_job" }],
    ]);
    expect(linkOf(machines)).toEqual([
      {
        thing: thing("account", WORK, "claude_work"),
        on: [
          { machine: "desk-1", id: WORK },
          { machine: "mini", id: "claudeAgent:claude_job" },
        ],
        to: "all",
        why: null,
      },
    ]);
  });

  test("the other login on the id the list has is not signed in to by mistake", () => {
    const machines = both(
      [account("claude_work", 1)],
      [signedOut("claude_work"), account("claude_job", 1)]
    );

    expect(standsOn(setup, machines)).toEqual([
      [WORK, { ...HAS, as: "claude_job" }],
    ]);
  });

  test("the machines that agree decide which one the setup means", () => {
    const three = setupOf(["desk-1", "mini", "laptop"], setup.things);

    const machines = [
      ...both([account("claude_work", 1)], [account("claude_work", 2)]),
      machineHere("laptop", {
        accounts: [account("claude_work", 2)],
        t3: null,
      }),
    ];

    expect(answersOn(three, machines, "desk-1")).toEqual([[WORK, "cannot"]]);
    expect(answersOn(three, machines, "mini")).toEqual([[WORK, "has"]]);

    const kept = {
      ...three,
      keeps: [keep("mini", thing("account", WORK), "has")],
    };

    expect(answersOn(kept, machines, "desk-1")).toEqual([[WORK, "has"]]);
  });

  test("with no number the name decides, but for one T3 Code proposed", () => {
    const named = both([account("claude_work")], [account("claude_work", 4)]);

    expect(linkOf(named).map(({ to, why }) => [to, why])).toEqual([
      ["all", null],
    ]);

    const second = account("claude_2", undefined, "Claude 2");
    const machines = both([second], [second]);
    const rows = linkOf(machines);
    const ref = { kind: "account", id: "claudeAgent:claude_2" } as const;

    expect(rows.map(({ to, why }) => [to, why])).toEqual([
      ["there", "same-name"],
    ]);

    expect(linked(rows).keeps.map(({ machine }) => machine)).toEqual([
      "desk-1",
      "mini",
    ]);

    const joined = setupOf(["desk-1"], [item(ref.kind, ref.id)]);
    const [desk, mini] = machines;

    expect(keptOnJoin(joined, mini, machines)).toEqual([
      { ...ref, machine: "mini", want: "has" },
    ]);
    expect(keptOnJoin(joined, machineHere("mini"), [desk])).toEqual([]);

    const same = { ...second, sameAs: 3 };
    const [known, too] = both([same], [same]);

    expect(linkOf([known, too]).map(({ to }) => to)).toEqual(["all"]);
    expect(keptOnJoin(joined, too, [known, too])).toEqual([]);
  });

  test("the drivers a setup shares are the ones a machine takes", () => {
    const mini = machineHere("mini", {
      t3: null,
      accounts: [...ACCOUNT_DRIVERS, "cursor", "opencode"].map((driver) => ({
        ...account(`${driver}-2`),
        driver,
      })),
    });

    expect(standsOn(setupOf(["mini"], []), [mini]).map(([id]) => id)).toEqual(
      ACCOUNT_DRIVERS.map((driver) => `${driver}:${driver}-2`)
    );
  });
});

test("two skills of one name stay where they are, since no machine can have both", () => {
  const rows = linkOf([
    machineHere("desk-1", { skillRefs: ["made-up/skills@review"], t3: null }),
    machineHere("mini", {
      skillRefs: ["other/skills@review", "other/skills@plan"],
      t3: null,
    }),
  ]);

  expect(rows.map(({ thing: { id }, to, why }) => [id, to, why])).toEqual([
    ["made-up/skills@review", "there", "another-skill"],
    ["other/skills@plan", "all", null],
    ["other/skills@review", "there", "another-skill"],
  ]);
});

const NAMES = ["desk-1", "laptop", "mini"] as const;
const AGENTS = ["claude", "codex", "grok"] as const;
const REFS = ["a/one", "a/one@x", "b/two@y", "A/One@z"] as const;
const IDS = ["claude_a", "Claude_A", "claude_b", "claude_2"] as const;

const some = <T>(random: Random, from: readonly T[]) =>
  from.filter(() => random.chance(0.5));

const anyAccount = (random: Random, id: string) => {
  const isIn = random.chance(0.7);
  const isCodex = random.chance(0.2);

  const made: AccountHere = {
    ...account(
      id,
      isIn && !isCodex && random.chance(0.6) ? random.int(4) : undefined,
      id === "claude_2" ? "Claude 2" : id
    ),
    driver: isCodex ? "codex" : "claudeAgent",
    signedIn: isIn,
  };

  return made;
};

const anyFolder = (random: Random) =>
  random.chance(0.2)
    ? null
    : folderOf([], {
        knowsSources: random.chance(0.8),
        left: random.chance(0.2) ? 1 : 0,
        skills: ["x", "y", "z"].flatMap((name) =>
          random.chance(0.5)
            ? [
                {
                  name,
                  broken: random.chance(0.2) ? "gone" : null,
                  source: random.pick([null, "a/one", "b/two", "c/three"]),
                },
              ]
            : []
        ),
      });

const anyMachine = (random: Random, name: string) => {
  const has = machineHere(name, {
    kind: random.pick(["mac", "computer"]),
    t3: random.chance(0.8) ? {} : null,
    agents: some(random, AGENTS),
    apps: some(random, ["t3", "rex", "herdr"]),
    tools: some(random, ["go", "rust"]),
    skillRefs: some(random, REFS),
  });

  const machine = random.chance(0.4)
    ? { ...has, folder: anyFolder(random) }
    : has;

  const accounts = some(random, IDS)
    .filter((id) => id !== "Claude_A" || random.chance(0.3))
    .slice(random.int(2))
    .map((id) => anyAccount(random, id));

  return random.pick<MachineHere>([
    offline(name),
    machine,
    ...Array.from({ length: 5 }, () => ({ ...machine, accounts })),
  ]);
};

const anyThing = (random: Random) =>
  random.pick<ThingId>([
    { kind: "agent", id: random.pick(AGENTS) },
    { kind: "app", id: random.pick(["t3", "rex", "herdr"]) },
    { kind: "tool", id: random.pick(["go", "rust"]) },
    { kind: "skill", id: random.pick(REFS) },
    { kind: "account", id: `claudeAgent:${random.pick(IDS)}` },
  ]);

const uniqueBy = <T>(all: readonly T[], keyOf: (each: T) => string) => [
  ...new Map(all.map((each) => [keyOf(each).toLowerCase(), each])).values(),
];

const anySetup = (random: Random) =>
  setupOf(
    NAMES,
    uniqueBy(
      Array.from({ length: random.int(9) }, () => {
        const { id, kind } = anyThing(random);

        return item(kind, id, random.chance(0.8) ? "in" : "out");
      }),
      ({ id, kind }) => `${kind}/${id}`
    ),
    {
      keeps: uniqueBy(
        Array.from({ length: random.int(4) }, () =>
          keep(
            random.pick(NAMES),
            anyThing(random),
            random.pick(["has", "not"])
          )
        ),
        ({ id, kind, machine }) => `${machine}/${kind}/${id}`
      ),
    }
  );

const LONG = Array.from({ length: 500 }, (_, nth) => `skill-${nth}`);

const MOST_LOOKS = 20;

test("a longer folder takes each skill no more looks", () => {
  const names = ["desk-1", "laptop", "mini"];
  let looks = 0;

  const seen = <Value extends object>(value: Value, key: keyof Value) =>
    Object.defineProperty({ ...value }, key, {
      get: () => {
        looks += 1;

        return value[key];
      },
    });

  const machines = names.map((name) =>
    machineHere(name, {
      folder: folderOf([], {
        skills: LONG.map((each) =>
          seen({ broken: null, name: each, source: "made-up/skills" }, "name")
        ),
      }),
      t3: null,
    })
  );

  const setup = setupOf(names, [], {
    keeps: LONG.map((each) =>
      seen(
        keep("desk-1", { id: `made-up/skills@${each}`, kind: "skill" }, "has"),
        "id"
      )
    ),
  });

  expect(linkOf(machines)).toHaveLength(LONG.length);
  expect(standingsOf(setup, machines)).toHaveLength(names.length);
  expect(looks / LONG.length / names.length).toBeLessThan(MOST_LOOKS);
});

const ROUNDS = 2000;

describe("whatever the machines have", () => {
  test("the same press twice gives nothing the second time, and never what is kept", () => {
    for (let seed = 0; seed < ROUNDS; seed += 1) {
      const random = seeded(seed);
      const machines = NAMES.map((name) => anyMachine(random, name));
      const setup = anySetup(random);

      const presses = new Map(
        standingsOf(setup, machines).map((each) => [
          each.machine,
          missingOn(each),
        ])
      );

      const after = machines.map((machine) =>
        machine.chosen === null
          ? machine
          : given(machine, presses.get(machine.name) ?? [])
      );

      const kept = setup.keeps.flatMap(({ id, kind, machine }) =>
        (presses.get(machine) ?? []).filter(
          (each) => each.kind === kind && each.id === id
        )
      );

      expect({
        seed,
        kept,
        left: standingsOf(setup, after).flatMap(missingOn),
      }).toEqual({ seed, kept: [], left: [] });
    }
  });

  test("linking takes nothing off, and holds each thing once", () => {
    for (let seed = 0; seed < ROUNDS; seed += 1) {
      const random = seeded(seed);
      const machines = NAMES.map((name) => anyMachine(random, name));
      const { keeps, things } = linked(linkOf(machines));

      const setup = setupOf(
        NAMES,
        things.map((each) => ({ ...item(each.kind, each.id), ...each })),
        { keeps: keeps.map((each) => keep(each.machine, each, "has")) }
      );

      const wrong = standingsOf(setup, machines).flatMap(
        ({ machine, standings }) =>
          standings.flatMap(({ stand, thing: { id } }) =>
            stand?.answer === "found" || stand?.answer === "not-here"
              ? [`${machine} ${id} ${stand.answer}`]
              : []
          )
      );

      const bare = things.flatMap(({ id, kind }) =>
        kind === "account" ? [id.split(":")[1]?.toLowerCase()] : []
      );

      expect({ seed, wrong, ids: bare.length }).toEqual({
        seed,
        wrong: [],
        ids: new Set(bare).size,
      });
    }
  });
});
