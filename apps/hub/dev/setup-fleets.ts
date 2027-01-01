import type { Thing, ThingId } from "../../../packages/machine/src/setup";
import { behind, lacking, machine, T3OS, toolsOf } from "./copies";
import type { Lists } from "./copies";
import type { Dataset } from "./datasets";
import type { FakeMachine } from "./fake-hub";
import type { FakeWait } from "./setup-waits";
import type { FakeAccount } from "./t3-work";

const COLORS = ["#2563eb", "#16a34a", "#db2777", "#d97706", "#7c3aed"];

type Driver = "claudeAgent" | "codex";

const slug = (name: string) =>
  name
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/gu, "_")
    .replaceAll(/^_|_$/gu, "");

let people = 0;

const account = (
  driver: Driver,
  name: string,
  id = `${driver}_${slug(name)}`
) => {
  people += 1;

  return {
    driver,
    id,
    name,
    checkedAt: null,
    color: COLORS[people % COLORS.length],
    home: "account",
    limits: [],
    plan: null,
    sameAs: people,
    signedIn: true,
  } satisfies FakeAccount;
};

type Account = ReturnType<typeof account>;

const signedOut = ({ sameAs: _sameAs, ...known }: Account) =>
  ({ ...known, signedIn: false }) satisfies FakeAccount;

const claude = (name: string) => account("claudeAgent", name);

const WORK = claude("Work");
const PERSONAL = claude("Personal");
const SPARE = claude("Spare");

const SHARED = [
  WORK,
  PERSONAL,
  ...["Team A", "Team B", "Nights", "Docs"].map(claude),
  SPARE,
  ...["Trial", "Side project"].map(claude),
];

const DESK = [
  "Client one",
  "Client two",
  "Research",
  "Support",
  "Release",
  "Billing bot",
  "Writing",
  "Ops",
  "Weekend",
  "Backup",
].map(claude);

const DESIGN = claude("Design");

const OTHER_DESIGN = account("claudeAgent", "Design", "claudeAgent_design_2");

const CODEX_WORK = account("codex", "Work");
const CODEX_OWN = account("codex", "Personal");

const WRITE_TESTS = "acme-tools/agent-skills@write-tests";
const MOTION = "studio-kit/skills@motion-check";
const PR_STORY = "sample-org/kit@pr-story";

const SKILLS = [
  WRITE_TESTS,
  "acme-tools/agent-skills@grill-me",
  "acme-tools/agent-skills@name-things",
  "acme-tools/agent-skills@plan-first",
  "studio-kit/skills@review-ui",
  "studio-kit/skills@break-ui",
  "example-labs/skills@release-notes",
  "example-labs/skills@triage",
];

const DESK_SKILLS = [
  MOTION,
  "example-labs/skills@changelog",
  "sample-org/kit@sql-review",
  "sample-org/kit@api-notes",
  "sample-org/kit@docs-tone",
  PR_STORY,
];

const TIDY = "studio-kit/skills@tidy-css";
const QUICK = "sample-org/kit@quick-notes";
const RUNBOOKS = "northwind/runbooks";

const LISTS = {
  agents: ["claude", "codex", "opencode"],
  apps: ["t3", "rex", "board", "herdr"],
  skillRefs: [...SKILLS, ...DESK_SKILLS, TIDY, RUNBOOKS],
  tools: toolsOf("node", "uv", "go", "pnpm", "rust", "zig", "ripgrep"),
} satisfies Lists;

const ALL = [...SHARED, ...DESK, CODEX_WORK, CODEX_OWN];

const without = <T>(all: readonly T[], ...no: readonly T[]) => {
  const left = new Set(all);

  for (const each of no) {
    left.delete(each);
  }

  return [...left];
};

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

const atWork = (running: number) =>
  ({
    counts: { running, failed: 0, idle: 3, waiting: 0 },
    threads: [],
  }) satisfies FakeMachine["t3Work"];

const DEBIAN = { id: "debian", name: "Debian GNU/Linux", version: "13" };

const off = (days: number) =>
  ({
    lastHeard: ago(days * DAY),
    spoke: null,
    state: "offline",
  }) satisfies Partial<FakeMachine>;

const apart = () => {
  const claude2 = { ...SPARE, name: "Claude 2" } satisfies FakeAccount;
  const own = [...without(SHARED, SPARE), CODEX_WORK];

  return [
    machine(
      "desk-1",
      {
        agents: LISTS.agents,
        apps: ["t3", "rex", "board"],
        skillRefs: [...SKILLS, ...DESK_SKILLS],
        tools: without(LISTS.tools, "zig"),
      },
      {
        accounts: [...own, claude2, DESIGN, ...DESK, CODEX_OWN],
        here: true,
        os: T3OS,
        t3Work: atWork(4),
      }
    ),
    machine(
      "laptop",
      {
        agents: ["claude", "codex"],
        apps: ["t3", "rex", "herdr"],
        skillRefs: [...SKILLS, TIDY],
        tools: without(LISTS.tools, "rust"),
      },
      {
        accounts: [
          ...own,
          { ...claude2, sameAs: OTHER_DESIGN.sameAs + 1000 },
          OTHER_DESIGN,
        ],
        os: DEBIAN,
        t3Work: atWork(2),
      }
    ),
    behind(
      machine(
        "studio",
        {
          agents: ["claude"],
          apps: ["t3"],
          skillRefs: SKILLS.slice(0, 3),
          tools: ["node", "uv", "pnpm"],
        },
        {
          accounts: [WORK, PERSONAL],
          kind: "mac",
          os: { id: "macos", name: "macOS", version: "26.0" },
          t3Work: atWork(1),
        }
      )
    ),
    machine(
      "mini",
      {
        agents: ["claude", "codex"],
        apps: ["t3"],
        skillRefs: SKILLS.slice(0, 2),
        tools: ["node", "go"],
      },
      { accounts: [WORK], ...off(3) }
    ),
  ] satisfies readonly FakeMachine[];
};

const lab = () =>
  machine(
    "lab",
    {
      agents: ["claude"],
      apps: ["t3"],
      skillRefs: [WRITE_TESTS, "sample-org/kit@lab-notes"],
      tools: ["node", "terraform"],
    },
    {
      accounts: [WORK, account("claudeAgent", "Lab", "claudeAgent_lab")],
    }
  );

const together = () =>
  [
    machine("desk-1", LISTS, {
      accounts: [...ALL, DESIGN],
      here: true,
      os: T3OS,
      t3Work: atWork(4),
    }),
    machine(
      "laptop",
      { ...LISTS, skillRefs: [...LISTS.skillRefs, QUICK] },
      {
        accounts: [
          ...without(ALL, ...DESK.slice(7)),
          ...DESK.slice(7).map(signedOut),
          OTHER_DESIGN,
        ],
        os: DEBIAN,
        t3Work: atWork(2),
      }
    ),
    behind(
      machine(
        "studio",
        {
          ...LISTS,
          apps: ["t3", "herdr"],
          skillRefs: without(LISTS.skillRefs, TIDY, MOTION),
          tools: without(LISTS.tools, "zig", ...toolsOf("ripgrep")),
          agents: ["claude", "codex"],
        },
        {
          accounts: ALL,
          kind: "mac",
          os: { id: "macos", name: "macOS", version: "26.0" },
          t3Work: atWork(1),
        }
      )
    ),
    machine(
      "mini",
      {
        ...LISTS,
        skillRefs: without(LISTS.skillRefs, TIDY, MOTION, PR_STORY),
      },
      { accounts: ALL, ...off(4) }
    ),
    lab(),
  ] satisfies readonly FakeMachine[];

const alone = () =>
  [
    machine("desk-1", LISTS, {
      accounts: ALL,
      here: true,
      os: T3OS,
    }),
  ] satisfies readonly FakeMachine[];

const FIRST = {
  agents: ["claude"],
  apps: ["t3"],
  skillRefs: [WRITE_TESTS],
  tools: ["node"],
} satisfies Lists;

const odd = () => {
  const accounts = [WORK];

  return [
    machine("desk-1", LISTS, { accounts: ALL, here: true, os: T3OS }),
    machine("away-1", FIRST, { accounts, ...off(9) }),
    lacking(
      machine("silent-1", FIRST, { ...off(40), chosen: null }),
      "accounts",
      "copying"
    ),
    lacking(machine("old-1", FIRST, { accounts }), "copying"),
    machine("elder-1", LISTS, {
      accounts: ALL.map(signedOut),
      copying: { off: [], unlisted: 0 },
    }),
    machine("stranger-1", FIRST, { accounts, spoke: "untrusted" }),
    machine("busy-1", FIRST, {
      accounts,
      runs: [
        {
          endedAt: null,
          id: "20261205T030000000Z-old",
          startedAt: ago(HOUR),
          status: "running",
          tail: [],
          what: "update",
        },
      ],
    }),
    lab(),
  ] satisfies readonly FakeMachine[];
};

const WHO = ["billing", "research", "support", "นักพัฒนา"] as const;

const REST = "-and-everything-that-goes-with-it-for-the-whole-team";

const long = (start: string, n: number) => {
  const cut = `${start}${REST.repeat(2)}`.slice(0, 57);

  return `${cut}-${String(n).padStart(2, "0")}`;
};

const MANY_ACCOUNTS = Array.from({ length: 60 }, (_, i) =>
  account(
    i % 6 === 5 ? "codex" : "claudeAgent",
    i % 4 === 0
      ? long(WHO[(i / 4) % 4] ?? "", i)
      : `${["Team", "Client", "Night shift", "Q"][i % 4]} ${i}`,
    `${i % 6 === 5 ? "codex" : "claudeAgent"}_n${i}`
  )
);

const LONG_OWNER = "a-very-long-organisation-name-here/agent-skills-monorepo";

const MANY_SKILLS = Array.from({ length: 100 }, (_, i) => {
  const repo =
    i % 5 === 0
      ? LONG_OWNER
      : ["acme-tools/agent-skills", "studio-kit/skills", "sample-org/kit"][
          i % 3
        ];

  const name = i % 3 === 0 ? long("review", i) : `skill-${i}`;

  return `${repo}@${name}`;
});

const MANY = {
  agents: ["claude", "codex", "opencode", "grok", "agy", "devin"],
  apps: ["t3", "rex", "board", "herdr", "orca", "capy", "agent-browser"],
  skillRefs: MANY_SKILLS,
  tools: toolsOf(
    "node",
    "python",
    "uv",
    "go",
    "rust",
    "deno",
    "pnpm",
    "java",
    "zig",
    "terraform",
    "kubectl",
    "iam-policy-json-to-terraform",
    "amazon-ecr-credential-helper",
    "ripgrep",
    "jq"
  ),
} satisfies Lists;

const MANY_NAMES = [
  "desk-1",
  "laptop",
  "studio",
  "mini",
  "ci-runner-eu-west-arm64-ultra-large-0001",
  "ci-runner-eu-west-arm64-ultra-large-0002",
  "ci-runner-prod-eu-west-1-arm64-graviton4-ultra-large-000123",
  "edge-8",
  "lab",
  "render",
  "attic",
  "j",
];

const some = <T>(all: readonly T[], i: number) =>
  all.filter((_, j) => i < 3 || (j * 7 + i) % 41 !== 0);

const dozen = () =>
  MANY_NAMES.map((name, i) => {
    const isMac = i % 3 === 2;
    const found = i === 1 ? [`${LONG_OWNER}@${long("found", 81)}`] : [];
    const isOff = i % 5 === 3;
    const isOut = (j: number) => i % 4 === 1 && (j + i) % 3 === 0;

    const made = machine(
      name,
      {
        agents: some(MANY.agents, i),
        apps: some(MANY.apps, i).filter(
          (id) => !isMac || (id !== "rex" && id !== "orca")
        ),
        skillRefs: [...some(MANY.skillRefs, i), ...found],
        tools: some(MANY.tools, i),
      },
      {
        accounts: some(MANY_ACCOUNTS, i).map((one, j) =>
          isOut(j) ? signedOut(one) : one
        ),
        here: i === 0,
        kind: isMac ? "mac" : "vm",
        t3Work: atWork(i === 0 ? 12 : 0),
      }
    );

    const one = i % 4 === 2 ? behind(made) : made;

    return isOff ? { ...one, ...off(3 + i) } : one;
  }) satisfies readonly FakeMachine[];

const LONG_WHOLE =
  "a-very-long-organisation-name-here/runbooks-of-every-team-in-it";

const FOLDER_SKILLS = [...MANY_SKILLS.slice(0, 99), LONG_WHOLE];

const LOOSE = Array.from(
  { length: 600 },
  (_, i) => `${LONG_OWNER}@${long("loose", i)}`
);

const RUNNER = "ci-runner-prod-eu-west-1-arm64-graviton4-ultra-large-000123";

const FOLDER_NAMES = [
  "desk-1",
  "laptop",
  RUNNER,
  "studio",
  "mini",
  "attic",
  "lab",
  "j",
];

const folders = () => {
  const has = { ...FIRST, skillRefs: FOLDER_SKILLS };
  const accounts = [WORK];

  const shared = FOLDER_NAMES.map((name) =>
    machine(
      name,
      name === "studio" ? { ...has, skillRefs: [] } : has,
      name === "attic" ? { accounts, ...off(4) } : { accounts }
    )
  );

  return [
    ...shared,
    machine("spare-1", { ...FIRST, skillRefs: LOOSE }, { accounts }),
    machine(
      RUNNER.replace("123", "124"),
      { ...FIRST, skillRefs: LOOSE },
      { accounts }
    ),
    machine("bare-1", FIRST, { accounts }),
  ] satisfies readonly FakeMachine[];
};

const FLEETS = new Map<Dataset, () => readonly FakeMachine[]>([
  ["alone", alone],
  ["apart", apart],
  ["dozen", dozen],
  ["folders", folders],
  ["odd", odd],
  ["together", together],
]);

/** The machines of a dataset that is there for its setups, or null for any other dataset. */
export const setupFleet = (dataset: Dataset) => FLEETS.get(dataset)?.() ?? null;

type Item = Pick<Thing, "id" | "kind"> & Partial<Thing>;

export interface FirstSetup {
  readonly id: string;
  readonly keeps: readonly (readonly [
    machine: string,
    thing: Pick<Thing, "id" | "kind">,
    want: "has" | "not",
  ])[];
  readonly machines: readonly string[];
  readonly name: string;
  readonly things: readonly Item[];
  /** What waits for a machine, the oldest press first, as it was when the fake hub starts. */
  readonly waits?: readonly (readonly [
    machine: string,
    things: readonly ThingId[],
    over: Partial<FakeWait>,
  ])[];
}

const accountItem = ({ color, driver, id, name }: Account) =>
  ({
    name,
    kind: "account",
    id: `${driver}:${id}`,
    about: color ?? null,
  }) satisfies Item;

const skillItem = (id: string) => ({ id, kind: "skill" }) satisfies ThingId;

const itemsOf = (
  { agents, apps, skillRefs, tools }: Lists,
  accounts: readonly Account[]
) => [
  ...accounts.map(accountItem),
  ...(skillRefs ?? []).flatMap((id) =>
    id === null ? [] : [{ id, kind: "skill" as const }]
  ),
  ...agents.map((id) => ({ id, kind: "agent" as const })),
  ...apps.map((id) => ({ id, kind: "app" as const })),
  ...tools.map((id) => ({ id, kind: "tool" as const })),
];

const EVERYDAY = {
  id: "4a1f0c9e27b3",
  name: "Everyday",
  things: itemsOf(LISTS, ALL),
} satisfies Partial<FirstSetup>;

const FIRST_SETUPS = new Map<Dataset, readonly FirstSetup[]>([
  ["alone", [{ ...EVERYDAY, keeps: [], machines: ["desk-1"] }]],
  [
    "dozen",
    [
      {
        id: "9e63a7d0b581",
        keeps: [],
        machines: MANY_NAMES,
        name: "Aleksandra’s everyday terminal for the shop and docs repos 2",
        things: itemsOf(MANY, MANY_ACCOUNTS),
      },
    ],
  ],
  [
    "folders",
    [
      {
        id: "7c25e1f0a946",
        keeps: [],
        machines: FOLDER_NAMES,
        name: "Aleksandra’s everyday terminal for the shop and docs repos 2",
        things: itemsOf({ ...FIRST, skillRefs: FOLDER_SKILLS }, [WORK]),
      },
    ],
  ],
  [
    "odd",
    [
      {
        ...EVERYDAY,
        keeps: [],
        machines: [
          "desk-1",
          "away-1",
          "silent-1",
          "old-1",
          "elder-1",
          "stranger-1",
          "busy-1",
          "gone-1",
        ],
        waits: [
          [
            "away-1",
            [skillItem(MOTION), skillItem(PR_STORY)],
            {
              state: "stopped",
              tries: 2,
              trouble: "devbox could not fetch studio-kit/skills.",
            },
          ],
          [
            "away-1",
            [{ id: "opencode", kind: "agent" }],
            { state: "needs-restart" },
          ],
          ["away-1", [{ id: "zig", kind: "tool" }], { state: "no-owner" }],
          [
            "away-1",
            [skillItem(TIDY)],
            { tries: 1, trouble: "away-1 did not say that it started." },
          ],
        ],
      },
    ],
  ],
  [
    "together",
    [
      {
        ...EVERYDAY,
        keeps: [
          ["desk-1", accountItem(DESIGN), "has"],
          ["laptop", accountItem(OTHER_DESIGN), "has"],
          ["studio", { kind: "app", id: "board" }, "not"],
        ],
        machines: ["desk-1", "laptop", "studio", "mini"],
        waits: [
          ["mini", [skillItem(MOTION), skillItem(PR_STORY)], {}],
          ["mini", [skillItem(TIDY)], {}],
        ],
      },
    ],
  ],
]);

/** The setups that the hub of `dataset` shares when the fake hub starts. */
export const firstSetups = (dataset: Dataset) =>
  FIRST_SETUPS.get(dataset) ?? [];
