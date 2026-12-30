import { createHash } from "node:crypto";

import type { SkillsHere } from "@/lib/machines";
import type { SkillsAnswer, SkillsList } from "@/lib/skills-list";

import type { FakeMachine } from "./fake-hub";
import { refuse } from "./refuse";

type Skill = SkillsList["skills"][number];

const HTTP_NOT_FOUND = 404;
const DAY_MS = 24 * 60 * 60 * 1000;

const digest = (text: string, letters: number) =>
  createHash("sha256").update(text).digest("hex").slice(0, letters);

const REPOS = {
  "marlowe-tools/harbor-kit": [
    [
      "anchor-check",
      "Checks that a release can be taken back before it goes out.",
    ],
    [
      "berth-plan",
      "Plans which service goes on which machine, by memory and by port.",
    ],
    ["buoy-marks", "Marks the parts of a long log that a person has to read."],
    [
      "chart-reader",
      "Reads a chart from a picture and gives its numbers as a table.",
    ],
    [
      "draft-depth",
      "Says how much of a plan is still open, and what to ask first.",
    ],
    [
      "knots",
      "Ties two branches together with one merge commit and plain words for it. Use it when a branch waits for another one, when a pull request says that it is behind, or when the person says to bring them together. It never writes over history, and it stops at a conflict that it cannot settle from the two sides alone.",
    ],
    [
      "lock-keeper",
      "Finds what holds a lock on a database, and who waits for it.",
    ],
    [
      "night-watch",
      "Follows a long run and says something only when it ends or fails.",
    ],
    [
      "pilot-notes",
      "Writes the notes that go with a release, for the people who use it.",
    ],
    ["rope-ladder", "Goes from a failed test up to the change that broke it."],
    [
      "signal-flags",
      "Picks a name for a flag, and finds the ones that nothing reads.",
    ],
    [
      "tide-tables",
      "Says when a job last ran, how long it took and when it runs next.",
    ],
    ["tow-line", "Moves a service to another machine with no request lost."],
    ["wind-rose", "Shows where requests come from, by hour and by place."],
  ],
  "acme-tools/agent-skills": [
    ["code-map", "Draws which parts of the code call which, for one folder."],
    ["commit-words", "Writes a commit message from what is staged."],
    [
      "grill-me",
      "Asks hard questions about a plan until nothing in it is vague.",
    ],
    ["issue-triage", "Sorts new issues by what they break, and for whom."],
    ["pr-body", "Writes what a pull request does and how it was checked."],
    ["small-steps", "Cuts a big change into parts that each pass their tests."],
    [
      "table-talk",
      "Turns rows of data into two sentences that a person can say out loud.",
    ],
    [
      "test-first",
      "Writes the test that fails, then the least code that makes it pass.",
    ],
    ["type-tidy", null],
    [
      "write-tests",
      "Writes tests for code that has none, without a change to that code.",
    ],
  ],
  "fernhill/writing": [
    [
      "cut-words",
      "Takes words out of a text until it says the same in half of them.",
    ],
    [
      "docs-check",
      "Runs every command in a page of docs and says which one fails.",
    ],
    [
      "headline",
      "Gives ten headlines for a text and says what each one promises.",
    ],
    [
      "house-style",
      "Holds a text to the rules in STYLE.md, and names the rule for each change.",
    ],
    [
      "plain-thai",
      "เขียนข้อความภาษาไทยให้อ่านง่าย ตัดคำที่ไม่จำเป็นออก และคงคำเฉพาะทางไว้ตามเดิม",
    ],
    [
      "read-aloud",
      "Reads a text as a person would hear it, and marks where it trips.",
    ],
    ["summary", "Says what a long thread came to, and what is still open."],
  ],
  "pale-river/review": [
    ["review-api", "Reads a change to an API as someone who has to call it."],
    [
      "review-deps",
      "Looks at what a new dependency brings in, and what it can reach.",
    ],
    ["review-keys", "Looks for keys and tokens in a change before it is sent."],
    [
      "review-motion",
      "Looks at what moves on a page, and says what should not.",
    ],
    [
      "review-words",
      "Reads the words on a page as a person who sees them first.",
    ],
  ],
  "tessellate/shapes": [
    ["grid-lines", "Lines up a page on a grid, and says what is off it."],
    ["icon-set", "Draws an icon that fits the others in a folder."],
    ["light-and-dark", "Checks that each colour can be read in both themes."],
    ["type-scale", "Picks sizes for text that go together."],
  ],
  "opal/data": [
    [
      "csv-clean",
      "Finds rows that do not fit the others in a file, and says why.",
    ],
    [
      "query-plan",
      "Reads the plan of a slow query and says which index it lacks.",
    ],
    [
      "seed-data",
      "Makes up rows that look like the real ones and hold no person.",
    ],
  ],
  "vercel/turborepo": [
    [
      "turborepo",
      "Sets up and mends the tasks and the cache of a repo with many packages.",
    ],
  ],
  "https://git.example.com/platform/runbooks": [
    ["on-call", "Goes through the runbook for an alarm, one step at a time."],
  ],
  "quiet-fox/one-page": [
    ["one-page", "Makes a page for one thing, with its words first."],
  ],
} as const satisfies Record<
  string,
  readonly (readonly [string, string | null])[]
>;

const WORDS = {
  atlas: [
    "borders",
    "colours",
    "coast",
    "export",
    "index",
    "labels",
    "places",
    "routes",
    "scale",
    "tiles",
    "towns",
  ],
  ledger: [
    "close",
    "entries",
    "import",
    "month",
    "open",
    "review",
    "split",
    "totals",
  ],
  release: ["branch", "check", "notes", "stop", "tag", "train"],
  sheet: ["columns", "dates", "merge", "print", "sums"],
  sprite: ["cut", "palette", "shadow", "walk"],
} as const;

const OTHERS = [
  "backup-drill",
  "bisect",
  "bundle-size",
  "caddy",
  "calendar",
  "chess-notes",
  "contrast",
  "cost-report",
  "cron-check",
  "dead-code",
  "dns-records",
  "dockerfile",
  "email-digest",
  "favicon",
  "flaky-tests",
  "font-subset",
  "garden",
  "home-network",
  "json-schema",
  "landing-copy",
  "language-drills",
  "load-test",
  "log-queries",
  "meeting-agenda",
  "newsletter",
  "nginx",
  "og-images",
  "photo-sort",
  "printer",
  "protobuf",
  "queue-triage",
  "rate-limits",
  "reading-list",
  "recipe-scaler",
  "regex",
  "shell-scripts",
  "sql-explain",
  "survey",
  "tls-expiry",
  "trace-request",
  "video-trim",
  "webhook-tester",
  "workout-log",
  "x",
];

const said = (name: string) =>
  `Helps with ${name.replaceAll("-", " ")}. Use it when the person asks for it by name.`;

interface Told {
  readonly description: string | null;
  readonly name: string;
  readonly source: string | null;
}

const LISTED = [
  ...Object.entries(REPOS).flatMap(([source, skills]) =>
    skills.map(
      ([name, description]) => ({ description, name, source }) satisfies Told
    )
  ),
  ...Object.entries(WORDS).flatMap(([word, ends]) =>
    ends.map((end) => {
      const name = `${word}-${end}`;

      return { name, description: said(name), source: null } satisfies Told;
    })
  ),
  ...OTHERS.map(
    (name) => ({ name, description: said(name), source: null }) satisfies Told
  ),
];

const CLAUDES = Array.from({ length: 10 }, (_, at) => `claudeAgent_${at + 1}`);

const FOURTH = 3;
const NINTH = 8;

const readable = (
  { description, name, source }: Told,
  blind: readonly number[] = [],
  text = "a"
) =>
  ({
    description,
    name,
    source,
    broken: null,
    hashes: [digest(`${name} ${text}`, 8)],
    isCut: false,
    seenBy: CLAUDES.flatMap((_, at) => (blind.includes(at) ? [] : [at])),
  }) satisfies Skill;

const unreadable = (name: string, broken: string) =>
  ({
    broken,
    name,
    description: null,
    hashes: [],
    isCut: false,
    seenBy: [],
    source: null,
  }) satisfies Skill;

const listOf = (skills: readonly Skill[], over: Partial<SkillsList> = {}) => {
  const sorted = skills.toSorted((a, b) => (a.name < b.name ? -1 : 1));

  return {
    accounts: CLAUDES,
    knowsSources: true,
    left: 0,
    readAt: new Date(Date.now()).toISOString(),
    rev: digest(JSON.stringify(sorted), 12),
    skills: sorted,
    ...over,
  } satisfies SkillsList;
};

/** What a machine reports of the skills in `list`, as devbox counts them. */
export const summaryOf = ({ accounts, left, rev, skills }: SkillsList) => {
  const good = skills.filter(({ broken }) => broken === null);
  const sources = good.flatMap(({ source }) => source ?? []);

  const unseen = accounts.flatMap((account, at) => {
    const count = good.filter(({ seenBy }) => !seenBy.includes(at)).length;

    return count === 0 ? [] : [[account, count] as const];
  });

  return {
    rev,
    broken: skills.length - good.length,
    count: good.length + left,
    repos: new Set(sources).size,
    unlisted: 0,
    unread: 0,
    unseen: Object.fromEntries(unseen),
    unsourced: good.length - sources.length,
  } satisfies SkillsHere;
};

const MISSED = 41;
const MISSED_BY_BOTH = 38;

const blindAt = (at: number) => {
  if (at % 3 !== 0 || at / 3 >= MISSED) {
    return [];
  }

  return at / 3 < MISSED_BY_BOTH ? [FOURTH, NINTH] : [FOURTH];
};

/** The 124 skills of the demo's first machine, and two folders that hold none. */
export const EDGE_SKILLS = listOf([
  ...LISTED.map((told, at) => readable(told, blindAt(at))),
  unreadable("old-notes", "no-file"),
  unreadable("tide-chart", "gone"),
]);

const SHARED = new Set([
  "grill-me",
  "headline",
  "knots",
  "query-plan",
  "review-api",
  "summary",
  "turborepo",
  "write-tests",
]);

const NEWER = new Set(["headline", "knots", "review-api"]);

/** The eight skills of a small machine, three of them with another text. */
export const BUILD_SKILLS = listOf(
  LISTED.flatMap((told) =>
    SHARED.has(told.name)
      ? [
          {
            ...readable(told, [], NEWER.has(told.name) ? "b" : "a"),
            seenBy: [0],
          },
        ]
      : []
  ),
  { accounts: ["claudeAgent_1"] }
);

const LONG_REPO =
  "northwind-industries-holdings-international-gmbh/agent-skills-for-every-team-in-the-monorepo-and-the-ones-that-left-it";

const THAI =
  "ตรวจข้อความภาษาไทยทุกหน้าก่อนส่งให้ลูกค้าอ่าน แล้วบอกว่าคำไหนอ่านยากหรือไม่ตรงกับที่ใช้ในหน้าอื่น ";

const LONG_NAME = 64;
const LONG_ABOUT = 1000;
const MANY = 1000;

const HOSTILE = [
  "<img src=x onerror=alert(1)> **bold** [link](javascript:alert(1)) <script>alert(1)</script>",
  "\u202Etxt.exe\u202C reads backwards \u2066and\u2069 \u200Bhides\nthree\r\nlines\u0000\u0007 in one",
  "ẗ̴̷̶̸̢̢̛̛̛̛̲̲̲̲͓͓͓͓͇͇͇͇̈́̈́̈́̈́͛͛͛͛͘͘͘͘͜͜͜͜͝͝͝͝ all marks",
  "W".repeat(LONG_ABOUT),
  "مهارة تكتب الملاحظات من اليمين إلى اليسار، مع README.md و v2.0 في الوسط",
  "👩‍👩‍👧‍👦🏳️‍🌈".repeat(60),
  null,
  "",
];

const HARD_NAMES = new Map([
  [0, "x"],
  [8, "W".repeat(255)],
  [9, "\u202Etxt.yxorp\u202C \u2066turns its direction"],
]);

const worstSkill = (at: number) => {
  const kind = at % 10;

  const name =
    HARD_NAMES.get(at) ??
    `${["northwindindustries", "quarterly-tax", "ตรวจคำแปล", "a"][at % 4]}-${at}-`.padEnd(
      LONG_NAME,
      "migrate-everything-"
    );

  if (kind === 9) {
    return unreadable(
      name,
      ["no-file", "no-head", "gone", "newer-kind"][Math.floor(at / 10) % 4] ??
        "gone"
    );
  }

  return {
    ...readable(
      {
        name,
        description:
          at < HOSTILE.length
            ? (HOSTILE[at] ?? null)
            : THAI.repeat(12).slice(0, LONG_ABOUT),
        source: kind < 3 ? `${LONG_REPO}-${at % 40}` : null,
      },
      at % 2 === 0 ? [0, 1, 6, 11] : []
    ),
    hashes: [digest(`${at}`, 8), ...(kind === 5 ? [digest(`${at} b`, 8)] : [])],
    isCut: true,
  } satisfies Skill;
};

const LEFT = 11_968;

/** As many skills as a list holds, with more left out, long names, and descriptions that mean harm. */
export const WORST_SKILLS = listOf(
  Array.from({ length: MANY }, (_, at) => worstSkill(at)),
  {
    accounts: [...CLAUDES, "claudeAgent", "homewithoutaname".repeat(4)],
    left: LEFT,
  }
);

const LISTS = new Map(
  [EDGE_SKILLS, BUILD_SKILLS, WORST_SKILLS].map((list) => [list.rev, list])
);

const OFF_LISTS = new Map([["box-6", BUILD_SKILLS]]);

const STATE = /(?:^|;\s*)devbox-skills=(?<state>[a-z-]+)(?<held>\.held)?/u;

const STATES = [
  "asking",
  "changing",
  "no-answer",
  "not-allowed",
  "old-devbox",
  "unreadable",
  "untrusted",
] as const satisfies readonly SkillsAnswer["state"][];

const keptOf = ({ name, skills }: FakeMachine) => {
  const now = skills === undefined ? undefined : LISTS.get(skills.rev);
  const before = OFF_LISTS.get(name);

  return (
    now ??
    (before === undefined
      ? null
      : { ...before, readAt: new Date(Date.now() - 2 * DAY_MS).toISOString() })
  );
};

const answerOf = (machine: FakeMachine) =>
  ({
    list: keptOf(machine),
    state: machine.skills === undefined ? "untold" : "current",
  }) satisfies Pick<SkillsAnswer, "list" | "state">;

/**
 * What the hub says of the skills of the machine `name`. A `devbox-skills=no-answer` cookie has it
 * say that instead of the list, and `no-answer.held` that beside the list of the day before.
 */
export const skillsReply = (
  request: Request,
  machines: readonly FakeMachine[],
  name: string
) => {
  const machine = machines.find((each) => each.name === name);

  if (machine === undefined) {
    return refuse(HTTP_NOT_FOUND, "No machine has that name.");
  }

  const own = answerOf(machine);

  const asked = STATE.exec(request.headers.get("cookie") ?? "")?.groups;
  const state = STATES.find((each) => each === asked?.state);

  const list =
    own.list === null || asked?.held === undefined
      ? null
      : {
          ...own.list,
          readAt: new Date(Date.now() - DAY_MS).toISOString(),
          rev: "000000000000",
        };

  return Response.json({
    machine: name,
    ...(state === undefined ? own : { list, state }),
    others: machines.flatMap((each) =>
      each === machine ? [] : [{ machine: each.name, ...answerOf(each) }]
    ),
  });
};
