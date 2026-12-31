import { z } from "zod";

import { ACCOUNT_DRIVERS } from "@/lib/copy-ask";
import type { Machine } from "@/lib/machines";
import { AGENTS, APPS, isListedTool, toolIdOf } from "@/lib/recipe";

import { notATool } from "../../../packages/machine/src/tool-id";
import type { FakeMachine, Snapshot } from "./fake-hub";
import { refuse } from "./refuse";
import { namedAccounts } from "./t3-work";
import type { FakeAccount } from "./t3-work";

const SECOND = 1000;
const HOUR = 60 * 60 * SECOND;

const HTTP_ACCEPTED = 202;
const HTTP_BAD_REQUEST = 400;
const HTTP_CONFLICT = 409;

const COLORS = ["#2563eb", "#16a34a", "#db2777", "#d97706", "#7c3aed"];

export type Lists = NonNullable<FakeMachine["chosen"]>;

const nothing = {
  agents: [],
  apps: [],
  skillRefs: [],
  tools: [],
} satisfies Lists;

const SKILLS = [
  "acme-tools/agent-skills@grill-me",
  "acme-tools/agent-skills@write-tests",
  "acme-tools/agent-skills@name-things",
  "acme-tools/review-kit",
  "vercel/turborepo@turborepo",
  "vercel-labs/agent-skills@react-best-practices",
  "vercel-labs/agent-skills@web-design-guidelines",
  "vercel-labs/agent-skills@composition-patterns",
];

const madeByT3 = (driver: "claudeAgent" | "codex", name: string) =>
  ({
    driver,
    name,
    checkedAt: null,
    home: "default",
    id: driver,
    limits: [],
    plan: null,
    signedIn: false,
  }) satisfies FakeAccount;

const colored = () =>
  namedAccounts(Date.now()).map((account, index) => ({
    ...account,
    color: COLORS[index % COLORS.length],
    home: "account" as const,
  }));

export const T3OS = {
  id: "ubuntu",
  name: "Ubuntu",
  t3os: "0.0.8",
  version: "26.04",
} satisfies Machine["os"];

const UBUNTU = { id: "ubuntu", name: "Ubuntu", version: "26.04" };

const runOf = (what: string, status: string, tail: readonly string[] = []) => {
  const at = new Date(Date.now() - 2 * HOUR).toISOString();

  return {
    endedAt: status === "running" ? null : at,
    id: "20261205T030000000Z-old",
    startedAt: at,
    tail: [...tail],
    status,
    what,
  };
};

export const machine = (
  name: string,
  { agents, apps, skillRefs, tools }: Lists,
  over: Partial<FakeMachine> = {}
) =>
  ({
    accounts: [],
    apps: apps.flatMap((id) =>
      id === "t3" ? [] : [{ id, running: true, version: null }]
    ),
    chosen: { anyTool: true, agents, apps, skillRefs, tools },
    copying: { off: [], signsIn: true, unlisted: 0 },
    devbox: { commit: null, version: "0.3.0" },
    here: false,
    installed: { agents, tools },
    kind: "vm",
    os: UBUNTU,
    rex: null,
    runs: [],
    spoke: "trusted",
    state: "online",
    t3: apps.includes("t3")
      ? {
          environmentId: `env-${name}`,
          label: name,
          latencyMs: 12,
          link: null,
          url: `https://${name}.tail1234.ts.net`,
          version: "0.1.18",
        }
      : null,
    tailscale: null,
    tunnel: null,
    units: [],
    vitals: null,
    name,
    ...over,
  }) satisfies FakeMachine;

const waits = (id: string, name: string, over: Partial<FakeAccount> = {}) =>
  ({
    ...madeByT3("claudeAgent", name),
    home: "account",
    id,
    ...over,
  }) satisfies FakeAccount;

const oneOfEach = () => [
  waits("claudeAgent_work", "Work", { signedIn: true }),
  waits("claudeAgent_home", "Home"),
  waits("claudeAgent_same", "Same as Work"),
  waits("claudeAgent_wrong", "Never the right code"),
  waits("claudeAgent_soon", "Over in eight seconds"),
  waits("claudeAgent_slow", "Slow to give a link"),
  waits("claudeAgent_quiet", "Gives no link"),
  waits("claudeAgent_elsewhere", "Links to somewhere else"),
  waits("claudeAgent_early", "Stops early"),
  waits("claudeAgent_none", "Has no agent"),
  waits("claudeAgent_old", "Has too old an agent"),
  waits("claudeAgent_forgets", "Forgets the sign-in"),
  waits("claudeAgent_silent", "Goes silent"),
  waits("codex_night", "Night shift", { driver: "codex" }),
];

/** Tools by the names a machine sends them with. */
export const toolsOf = (...words: readonly string[]) =>
  words.flatMap((word) => toolIdOf(word) ?? []);

const FULL = {
  agents: ["claude", "codex", "opencode"],
  apps: ["t3", "rex", "herdr", "board"],
  skillRefs: SKILLS,
  tools: toolsOf("node", "python", "go", "rust", "ripgrep"),
} satisfies Lists;

const FIRST = {
  agents: ["claude"],
  apps: ["t3"],
  skillRefs: [],
  tools: ["node"],
} satisfies Lists;

const DEFAULT_ACCOUNT = madeByT3("claudeAgent", "Claude");

/** `newer` with a devbox from before the tools outside its own list. */
export const behind = (newer: FakeMachine) =>
  ({
    ...newer,
    chosen: newer.chosen === null ? null : { ...newer.chosen, anyTool: false },
  }) satisfies FakeMachine;

const WAITS = [
  "accounts: 2 to add",
  "Error: this run restarts T3 Code, because codex was installed, and that ends 2 agent sessions that are open. There is no terminal to ask on, so T3 Code runs on as it was",
];

const DISK_FULL = [
  "Error: could not install codex: no space left on device",
  "> free some room under /home, then run this again",
];

export const lacking = (
  from: FakeMachine,
  ...keys: readonly ("accounts" | "copying" | "os")[]
) => {
  const rest = { ...from };

  for (const key of keys) {
    Reflect.deleteProperty(rest, key);
  }

  return rest;
};

/**
 * A fleet to copy a setup in: one machine with everything, one that has just joined, and one of each
 * kind that takes no copy, or not all of one.
 */
export const copyFleet = () => {
  const accounts = colored();
  const [work, personal, ...others] = accounts;

  return [
    machine("desk-1", FULL, {
      accounts: [
        madeByT3("claudeAgent", "Claude"),
        ...accounts,
        {
          ...madeByT3("claudeAgent", "Editor"),
          driver: "cursor",
          id: "cursor_1",
        },
      ],
      copying: { off: ["codex_old"], signsIn: true, unlisted: 0 },
      here: true,
      os: T3OS,
    }),
    machine("new-1", FIRST, { accounts: [DEFAULT_ACCOUNT] }),
    machine("full-1", nothing, { accounts: [] }),
    machine("twin-1", FULL, {
      accounts: [madeByT3("claudeAgent", "Claude"), ...accounts].map(
        (account) => ({ ...account, signedIn: true })
      ),
      os: T3OS,
    }),
    machine(
      "clash-1",
      {
        agents: ["claude", "codex", "devin"],
        apps: ["t3", "orca"],
        skillRefs: ["acme-tools/agent-skills@deploy-it"],
        tools: ["node", "deno"],
      },
      {
        accounts: [
          DEFAULT_ACCOUNT,
          ...(work === undefined ? [] : [{ ...work, name: "Client work" }]),
          ...(personal === undefined
            ? []
            : [{ ...personal, driver: "codex", name: "Second" }]),
          ...others
            .slice(0, 1)
            .map((account) => ({ ...account, id: "claudeAgent_own" })),
        ],
      }
    ),
    machine("waits-1", FIRST, {
      accounts: [DEFAULT_ACCOUNT],
      runs: [runOf("copy", "failed", WAITS)],
    }),
    lacking(machine("mac-1", FIRST, { kind: "mac" }), "os"),
    machine("busy-1", FIRST, { runs: [runOf("update", "running")] }),
    behind(lacking(machine("old-1", FIRST), "copying")),
    machine("elder-1", FULL, {
      accounts: accounts.map((account) => ({ ...account, signedIn: false })),
      copying: { off: [], unlisted: 0 },
    }),
    machine("signs-1", FULL, { accounts: oneOfEach() }),
    machine("away-1", FIRST, { state: "offline" }),
    machine("stranger-1", FIRST, { spoke: "untrusted" }),
    lacking(
      machine("bare-1", nothing, {
        chosen: null,
        daemon: { version: "0.3.0" },
        devbox: null,
        installed: null,
      }),
      "accounts",
      "copying"
    ),
  ] satisfies readonly FakeMachine[];
};

const idsOf = <Id extends string>(items: readonly { readonly id: Id }[]) =>
  z.array(z.enum(items.map(({ id }) => id)));

const toolsSchema = z.array(
  z.string().transform((word, context) => {
    const id = notATool(word) === undefined ? toolIdOf(word) : null;

    if (id === null) {
      context.addIssue("no tool");

      return z.NEVER;
    }

    return id;
  })
);

const askSchema = z.strictObject({
  accounts: z.array(
    z.strictObject({
      color: z.string().optional(),
      driver: z.enum(ACCOUNT_DRIVERS),
      id: z.string(),
      name: z.string(),
    })
  ),
  agents: idsOf(AGENTS),
  apps: idsOf(APPS),
  restart: z.boolean(),
  skills: z.array(z.string()),
  tools: toolsSchema,
});

type Asked = z.infer<typeof askSchema>;

const listsSchema = z.strictObject({
  anyTool: z.boolean().optional(),
  agents: idsOf(AGENTS),
  apps: idsOf(APPS),
  skills: z.array(z.string()).optional(),
  tools: toolsSchema,
});

type Given =
  | { readonly asked: Asked; readonly at: number }
  | { readonly at: number; readonly lists: z.infer<typeof listsSchema> };

const given = new Map<string, readonly Given[]>();

interface CopyOp {
  readonly machine: FakeMachine;
  /** The machine's name with its dataset's, since two datasets may have one of the same name. */
  readonly place: string;
  readonly startRun: (run: {
    readonly code?: number;
    readonly lines: readonly string[];
  }) => { readonly id: string; readonly takesMs: number };
}

const linesOf = ({ accounts, agents, apps, skills, tools }: Asked) => [
  "Reading what the hub asked for",
  ...[...agents, ...apps, ...tools].map((id) => `Installing ${id}`),
  ...skills.map((ref) => `Linking the skill ${ref}`),
  "Checking T3 Code",
  ...(accounts.length === 0
    ? []
    : [
        `accounts: added ${accounts.map(({ name }) => name).join(", ")} to T3 Code`,
      ]),
  "Done",
];

const tooOld = ({ chosen, name }: FakeMachine, tools: readonly string[]) => {
  const others = tools.filter((id) => !isListedTool(id));

  return others.length === 0 || chosen?.anyTool === true
    ? null
    : refuse(
        HTTP_CONFLICT,
        `The devbox on ${name} is too old to take ${others.join(",")}, so nothing was done. Update devbox on ${name}, then try again.`
      );
};

/** A copy as a machine takes it. The first one to `full-1` finds no room halfway, and the next goes through. */
export const copyOp = async (request: Request, op: CopyOp) => {
  const body = askSchema.safeParse(await request.json().catch(() => null));

  if (!body.success) {
    return refuse(
      HTTP_BAD_REQUEST,
      "Send what to add: agents, apps, tools, skills, accounts and restart."
    );
  }

  const no = tooOld(op.machine, body.data.tools);

  if (no !== null) {
    return no;
  }

  const { name } = op.machine;
  const { place } = op;
  const before = given.get(place) ?? [];
  const stops = name === "full-1" && before.length === 0;

  const asked: Asked = stops
    ? { ...body.data, accounts: [], agents: ["claude"], skills: [], tools: [] }
    : body.data;

  const { id, takesMs } = op.startRun({
    code: stops ? 1 : 0,
    lines: stops
      ? [...linesOf(asked).slice(0, 4), ...DISK_FULL]
      : linesOf(asked),
  });

  given.set(place, [...before, { at: Date.now() + takesMs, asked }]);

  return Response.json({ asked: true, run: id }, { status: HTTP_ACCEPTED });
};

/** A machine that sets itself up with the lists it is sent, and takes off what they leave out. */
export const applyOp = async (request: Request, op: CopyOp) => {
  const body = listsSchema.safeParse(await request.json().catch(() => null));

  if (!body.success) {
    return refuse(HTTP_BAD_REQUEST, "Send the agents, apps and tools to have.");
  }

  const { place } = op;
  const { agents, apps, tools } = body.data;
  const no = tooOld(op.machine, tools);

  if (no !== null) {
    return no;
  }

  const { id, takesMs } = op.startRun({
    lines: [
      "Reading what the hub asked for",
      ...[...agents, ...apps, ...tools].map((each) => `Checking ${each}`),
      "Done",
    ],
  });

  given.set(place, [
    ...(given.get(place) ?? []),
    { at: Date.now() + takesMs, lists: body.data },
  ]);

  return Response.json({ run: id }, { status: HTTP_ACCEPTED });
};

const both = <Id extends string>(has: readonly Id[], more: readonly Id[]) => [
  ...new Set([...has, ...more]),
];

const SIGNS_IN = /(?:^|;\s*)devbox-sign-in=soon/u;
const FIRST_SIGN_IN_MS = 6 * SECOND;
const NEXT_SIGN_IN_MS = 3 * SECOND;

const withLists = (
  shown: FakeMachine,
  { agents, apps, skills, tools }: z.infer<typeof listsSchema>
) => {
  const had = new Set<string>(shown.chosen?.apps);
  const has = new Set<string>(apps);
  const there = new Set(shown.apps.map(({ id }) => id));

  return {
    ...shown,
    apps: [
      ...shown.apps.flatMap((app) => {
        if (has.has(app.id)) {
          return [{ ...app, running: true }];
        }

        return had.has(app.id) ? [] : [app];
      }),
      ...apps.flatMap((id) =>
        id === "t3" || there.has(id)
          ? []
          : [{ id, running: true, version: null }]
      ),
    ],
    chosen: {
      ...shown.chosen,
      agents,
      apps,
      tools,
      skillRefs: skills ?? shown.chosen?.skillRefs ?? [],
    },
    installed: { agents, tools },
  } satisfies FakeMachine;
};

const withGiven = (
  shown: FakeMachine,
  { asked, at }: Extract<Given, { readonly asked: Asked }>,
  signsIn: boolean
) => {
  const has = shown.chosen ?? nothing;
  const accounts = shown.accounts ?? [];
  const agents = both(has.agents, asked.agents);
  const tools = both(has.tools, asked.tools);
  const known = new Set(accounts.map(({ id }) => id));

  return {
    ...shown,
    accounts: [
      ...accounts,
      ...asked.accounts.flatMap((account, index) =>
        known.has(account.id)
          ? []
          : [
              {
                ...account,
                checkedAt: null,
                home: "account" as const,
                limits: [],
                plan: null,
                signedIn:
                  signsIn &&
                  Date.now() > at + FIRST_SIGN_IN_MS + index * NEXT_SIGN_IN_MS,
              },
            ]
      ),
    ],
    apps: [
      ...shown.apps,
      ...asked.apps.flatMap((id) =>
        id === "t3" || shown.apps.some((app) => app.id === id)
          ? []
          : [{ id, running: true, version: null }]
      ),
    ],
    chosen: {
      ...has,
      agents,
      tools,
      apps: both(has.apps, asked.apps),
      skillRefs: both(
        (has.skillRefs ?? []).filter((ref) => ref !== null),
        asked.skills
      ),
    },
    installed: { agents, tools },
    t3: asked.apps.includes("t3")
      ? (shown.t3 ?? machine(shown.name, FULL).t3)
      : shown.t3,
  } satisfies FakeMachine;
};

/**
 * The snapshot with what each copy brought, once its run is over, and the runs of the machines only
 * this file knows. Set `devbox-sign-in=soon` as a cookie to have the accounts a copy adds sign in by
 * themselves, one after another.
 */
export const withCopies = (
  request: Request,
  shown: Snapshot,
  {
    placeOf,
    runsOf,
  }: {
    readonly placeOf: (name: string) => string;
    readonly runsOf: (name: string) => NonNullable<FakeMachine["runs"]>;
  }
) => {
  const at = Date.now();
  const signsIn = SIGNS_IN.test(request.headers.get("cookie") ?? "");

  return {
    ...shown,
    machines: shown.machines.map((each) => {
      const done = (given.get(placeOf(each.name)) ?? []).filter(
        (one) => one.at <= at
      );

      const ran = runsOf(each.name);
      const canCopy = each.spoke === "trusted" && each.chosen !== null;

      const seen: FakeMachine = {
        ...each,
        runs:
          each.runs === null || ran.length === 0
            ? each.runs
            : [...ran, ...each.runs.filter(({ id }) => id.endsWith("-old"))],
      };

      if (canCopy && each.name !== "old-1") {
        seen.copying ??= { off: [], signsIn: true, unlisted: 0 };
      }

      let now = seen;

      for (const one of done) {
        now =
          "lists" in one
            ? withLists(now, one.lists)
            : withGiven(now, one, signsIn);
      }

      return now;
    }),
  } satisfies Snapshot;
};

/**
 * A new machine as it joins the fleet above: with the lists `desk-1` was picked for, and none of its
 * accounts yet, since those come once T3 Code is there.
 */
export const joinedCopy = (name: string) =>
  machine(name, FULL, {
    accounts: [DEFAULT_ACCOUNT, madeByT3("codex", "Codex")],
  });
