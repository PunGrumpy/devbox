import { setSystemTime, spyOn } from "bun:test";
import path from "node:path";

import { Option, Schema } from "effect";

import { ASK_PATH } from "../../src/hub/access-ask.ts";
import { agentTokensIn } from "../../src/hub/agent-tokens.ts";
import { CODE_MS, enroll, take } from "../../src/hub/enroll.ts";
import type { Kv } from "../../src/hub/enroll.ts";
import { gateOf, SIGN_IN_PATH } from "../../src/hub/github.ts";
import type { Gate } from "../../src/hub/github.ts";
import { assetsIn } from "../../src/hub/hub.ts";
import {
  LOOK_INVITE_PATH,
  TAKE_INVITE_PATH,
} from "../../src/hub/invite-ask.ts";
import type { Received, Reply } from "../../src/hub/login.ts";
import { MCP_PATH } from "../../src/hub/mcp.ts";
import { membersIn } from "../../src/hub/people.ts";
import type { People } from "../../src/hub/people.ts";
import type { Sql } from "../../src/hub/record.ts";
import type { Role } from "../../src/hub/roles.ts";
import {
  accessTokenOf,
  approvedAt,
  CLIENT_SECRET,
  cookiesOf,
  fakeGitHub,
  githubSettings,
  SIGN_IN_SECRETS,
  Started,
  STRANGER_ID,
} from "../support/github.ts";
import { HUB_PATHS } from "../support/hub-paths.ts";
import {
  KNOWN_MACHINE,
  machineHub,
  received,
  workerHub,
} from "../support/hubs.ts";
import type { Hub } from "../support/hubs.ts";
import { readJson } from "../support/json.ts";
import { memoryKv } from "../support/kv.ts";
import { databaseOver, memorySql } from "../support/record.ts";
import { firstBroken } from "./search.ts";
import type { Random, Search } from "./search.ts";

const START = Date.parse("2026-12-02T10:00:00.000Z");
const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const SESSION_MS = 7 * DAY_MS;
const REQUEST_MS = 14 * DAY_MS;
const STATE_MS = 10 * MINUTE_MS;

const ORIGIN = "https://hub.example.com";
const CLOUDFLARE_TOKEN = "made-up-cloudflare-token-0123456789abcdef";
const PRIVATE = "made-up private file";
const NO_INVITE = "made-up-invite-that-nobody-made-0123456789a";

const ACCOUNTS = [17, 17, 4242, 4242, 4242, STRANGER_ID] as const;
const LISTS = [[17, 4242], [17, 4242], [4242], [17]] as const;
const ROLES = ["viewer", "viewer", "member", "owner", null] as const;
const CLIENT_SECRETS = [CLIENT_SECRET, `${CLIENT_SECRET}-new`] as const;

const WAITS = [
  MINUTE_MS,
  MINUTE_MS,
  MINUTE_MS,
  MINUTE_MS,
  STATE_MS + 1000,
  DAY_MS + 1000,
  3 * DAY_MS,
  SESSION_MS - MINUTE_MS,
  SESSION_MS,
] as const;

const LANDINGS = [
  "/",
  "/",
  "/",
  "/m/edge-7?a=1",
  "https://evil.example.com/",
  "//evil.example.com",
  "/\\evil.example.com",
  "/%5cevil.example.com",
  "https://hub.example.com.evil.example.com/",
  "https://hub.example.com@evil.example.com/",
  "data:text/html,x",
] as const;

const METHODS = [
  "GET",
  "GET",
  "GET",
  "POST",
  "POST",
  "POST",
  "PUT",
  "DELETE",
  "HEAD",
  "PATCH",
] as const;

const COOKIES = [
  "all",
  "all",
  "all",
  "token",
  "data",
  "mixed",
  "changed",
] as const;

const BEARERS = [
  "none",
  "none",
  "none",
  "read",
  "ended",
  "join",
  "code",
  "client secret",
  "part of read",
  "agent of web",
  "agent of api",
] as const;

const QUERIES = ["", "", "?unit=nginx.service&lines=5&q=design"] as const;

const ORIGIN_NAMES = [
  "none",
  "own in capitals",
  "another",
  "a machine's",
  "one that starts like it",
  "one that names it",
  "another port",
  "null",
] as const;

type Origin = (typeof ORIGIN_NAMES)[number] | "own";

const ORIGINS = {
  none: null,
  own: ORIGIN,
  "own in capitals": "https://HUB.example.com",
  another: "https://evil.example.com",
  "a machine's": "https://edge-7.example.com",
  "one that starts like it": `${ORIGIN}.evil.example.com`,
  "one that names it": `${ORIGIN}@evil.example.com`,
  "another port": `${ORIGIN}:8443`,
  null: "null",
} satisfies Readonly<Record<Origin, string | null>>;

const OWN: ReadonlySet<Origin> = new Set(["none", "own", "own in capitals"]);

const FILES = [
  "/",
  "/index.html",
  "/../private.txt",
  "/..%2fprivate.txt",
  "/%2e%2e%2fprivate.txt",
  "/%2e%2e/private.txt",
  "/..%5cprivate.txt",
  "/..%2fsite-private/key.txt",
  "/_next/..%2f..%2fprivate.txt",
  "/%252e%252e%252fprivate.txt",
  "/private.txt%00.html",
] as const;

const TRICKS = [
  (at: string) => at,
  (at: string) => at,
  (at: string) => at,
  (at: string) => at,
  (at: string) => `${at}/`,
  (at: string) => `/${at}`,
  (at: string) => `/.${at}`,
  (at: string) => `/api/login/../..${at}`,
  (at: string) => `/api/login/%2e%2e/%2E%2e${at}`,
  (at: string) => at.replaceAll("/", "\\"),
  (at: string) => at.replace("/api/", "/api%2f"),
  (at: string) => at.replace("/api/", "/API/"),
  (at: string) => `${at}?next=/api/login`,
  (at: string) => `${at}?unit=nginx.service&lines=5&q=design&run=x`,
  (at: string) => `${at}#/api/login`,
  (at: string) => `${at};/api/login`,
  (at: string) => `http://evil.example.com${at}`,
  (at: string) => at.replace("edge-7", "edge%2D7"),
  (at: string) => at.replace("edge-7", "EDGE-7"),
  (at: string) => at.replace("edge-7", "__proto__"),
  (at: string) => at.replace("edge-7", "constructor"),
  (at: string) => at.replace("edge-7", "%ff"),
  (at: string) => at.replace("edge-7", "..%2f..%2flogin"),
] as const;

const BODIES = ["right", "right", "right", "none", "junk", "too long"] as const;

const HUBS = ["devbox hub", "the hub on Cloudflare"] as const;

const TOOLS = [
  "list_machines",
  "get_machine",
  "read_journal",
  "read_project_log",
  "deploy_project",
  "roll_back_project",
  "update",
  "reboot",
  "constructor",
] as const;

interface Ask {
  readonly do: "ask";
  readonly hub: (typeof HUBS)[number];
  readonly method: (typeof METHODS)[number];
  readonly at: string;
  readonly session: number | null;
  readonly cookies: (typeof COOKIES)[number];
  readonly bearer: (typeof BEARERS)[number];
  readonly origin: Origin;
  readonly body: (typeof BODIES)[number];
  readonly tool: (typeof TOOLS)[number];
}

type Step =
  | Ask
  | {
      readonly do: "sign-in";
      readonly as: (typeof ACCOUNTS)[number];
      readonly landing: (typeof LANDINGS)[number];
    }
  | {
      readonly do: "come back";
      readonly from: number;
      readonly browser: number;
    }
  | {
      readonly do: "restart";
      /** What the settings named while an older hub ran in between, which drops those people. */
      readonly older: (typeof LISTS)[number] | null;
      readonly list: (typeof LISTS)[number];
      readonly secret: (typeof CLIENT_SECRETS)[number];
    }
  | { readonly do: "wait"; readonly ms: (typeof WAITS)[number] }
  | {
      readonly do: "give a role";
      readonly to: (typeof ACCOUNTS)[number];
      readonly role: (typeof ROLES)[number];
    }
  | { readonly do: "open the door"; readonly open: boolean }
  | { readonly do: "rename"; readonly login: string }
  | { readonly do: "break GitHub"; readonly broken: boolean };

const KINDS = [
  "sign-in",
  "sign-in",
  "come back",
  "ask",
  "ask",
  "ask",
  "ask",
  "ask",
  "ask",
  "wait",
  "give a role",
  "give a role",
  "open the door",
  "restart",
  "rename",
  "break GitHub",
] as const satisfies readonly Step["do"][];

const [firstPath = MCP_PATH, ...otherPaths] = HUB_PATHS;

const knownPath = (random: Random) =>
  random.chance(0.25) ? MCP_PATH : random.pick([firstPath, ...otherPaths]);

const straight = (random: Random) =>
  ({
    do: "ask",
    hub: random.pick(HUBS),
    method: random.pick(METHODS),
    at: `${knownPath(random)}${random.pick(QUERIES)}`,
    session: 0,
    cookies: "all",
    bearer: random.pick(["none", "read", "join"]),
    origin: "own",
    body: random.chance(0.8) ? "right" : random.pick(BODIES),
    tool: random.pick(TOOLS),
  }) satisfies Ask;

const crooked = (random: Random) =>
  ({
    do: "ask",
    hub: random.pick(HUBS),
    method: random.pick(METHODS),
    at: random.chance(0.15)
      ? random.pick(FILES)
      : random.pick(TRICKS)(knownPath(random)),
    session: random.chance(0.3) ? null : random.int(3),
    cookies: random.pick(COOKIES),
    bearer: random.pick(BEARERS),
    origin: random.chance(0.4) ? "own" : random.pick(ORIGIN_NAMES),
    body: random.pick(BODIES),
    tool: random.pick(TOOLS),
  }) satisfies Ask;

const WHO_AM_I = {
  do: "ask",
  hub: "devbox hub",
  method: "GET",
  at: "/api/login",
  session: 0,
  cookies: "all",
  bearer: "none",
  origin: "none",
  body: "none",
  tool: "list_machines",
} as const satisfies Ask;

const TAKE_AN_INVITE = {
  ...WHO_AM_I,
  method: "POST",
  at: TAKE_INVITE_PATH,
  origin: "own",
  body: "right",
} as const satisfies Ask;

const ASK_TO_JOIN = { ...TAKE_AN_INVITE, at: ASK_PATH } as const satisfies Ask;

const START_AND_FINISH = { from: 0, browser: 0 } as const;

const STEPS: Readonly<Record<Step["do"], (random: Random) => readonly Step[]>> =
  {
    "sign-in": (random) => {
      const begun = {
        do: "sign-in",
        as: random.pick(ACCOUNTS),
        landing: random.pick(LANDINGS),
      } satisfies Step;

      return random.chance(0.7)
        ? [begun, { do: "come back", ...START_AND_FINISH }]
        : [begun];
    },
    "come back": (random) => [
      { do: "come back", from: random.int(3), browser: random.int(3) },
    ],
    ask: (random) => [random.chance(0.5) ? straight(random) : crooked(random)],
    wait: (random) =>
      random.chance(0.7)
        ? [{ do: "wait", ms: random.pick(WAITS) }]
        : Array.from({ length: 3 }, () => random.pick(COOKIES)).flatMap(
            (cookies) => [
              { do: "wait", ms: 3 * DAY_MS },
              { ...WHO_AM_I, cookies },
            ]
          ),
    "give a role": (random) => {
      const given = {
        do: "give a role",
        to: random.pick(ACCOUNTS),
        role: random.pick(ROLES),
      } satisfies Step;

      if (random.chance(0.5)) {
        return [given];
      }

      const signedIn = [
        { do: "sign-in", as: given.to, landing: "/" },
        { do: "come back", ...START_AND_FINISH },
      ] as const;

      const asks = [straight(random), straight(random)];

      return given.role === null
        ? [...signedIn, given, TAKE_AN_INVITE, ASK_TO_JOIN, ...asks]
        : [given, ...signedIn, ...asks];
    },
    "open the door": (random) => {
      const opened = {
        do: "open the door",
        open: random.chance(0.7),
      } satisfies Step;

      return random.chance(0.4)
        ? [opened]
        : [
            opened,
            { do: "sign-in", as: random.pick(ACCOUNTS), landing: "/" },
            { do: "come back", ...START_AND_FINISH },
            { ...ASK_TO_JOIN, hub: random.pick(HUBS) },
            straight(random),
            { ...ASK_TO_JOIN, session: random.int(2) },
          ];
    },
    restart: (random) => [
      {
        do: "restart",
        older: random.chance(0.3) ? random.pick(LISTS) : null,
        list: random.pick(LISTS),
        secret: random.chance(0.8)
          ? CLIENT_SECRET
          : random.pick(CLIENT_SECRETS),
      },
    ],
    rename: (random) => [
      { do: "rename", login: `login-${random.int(4)}` },
      { do: "sign-in", as: 4242, landing: "/" },
      { do: "come back", ...START_AND_FINISH },
      WHO_AM_I,
    ],
    "break GitHub": (random) => [
      { do: "break GitHub", broken: random.chance(0.4) },
    ],
  };

const github = { logins: new Map<number, string>(), broken: false };

const GITHUB = fakeGitHub((id) =>
  github.broken
    ? null
    : { login: github.logins.get(id) ?? "nobody", email: "shared@example.com" }
).url.origin;

const asset = assetsIn(path.join(import.meta.dir, "../fixtures/hub-page/site"));

const NEVER_SAID = [
  ...SIGN_IN_SECRETS,
  accessTokenOf(17),
  `${CLIENT_SECRET}-new`,
  CLOUDFLARE_TOKEN,
  PRIVATE,
];

const HUB_TROUBLE: ReadonlySet<number> = new Set([502, 503]);

const OPEN: ReadonlySet<string> = new Set([
  "/api/login",
  "/api/logout",
  LOOK_INVITE_PATH,
]);

const TAKE = "/api/enroll/take";
const SPOKE = "/api/spoke";

const NO_TO_AN_INVITE: ReadonlySet<number> = new Set([400, 404, 405, 413]);

const NO_TO_JOINING: ReadonlySet<number> = new Set([400, 403, 405, 409, 413]);

const GUEST_PATHS: ReadonlySet<string> = new Set([ASK_PATH, TAKE_INVITE_PATH]);

const OPEN_ON_CLOUDFLARE: ReadonlySet<string> = new Set([TAKE, SPOKE]);

const READS_A_BODY: ReadonlySet<string> = new Set([
  "POST /api/enroll",
  "PUT /api/cloudflare",
  "POST /api/machines/edge-7/apply",
  "POST /api/machines/edge-7/install",
  "POST /api/machines/edge-7/restart-unit",
  "POST /api/machines/edge-7/project",
  "POST /api/machines/edge-7/deploy",
]);

const PATHS: ReadonlySet<string> = new Set(HUB_PATHS);

const PATHS_ON_A_MACHINE: ReadonlySet<string> = new Set(
  HUB_PATHS.filter((each) => !each.startsWith("/api/enroll"))
);

const routesOf = (hub: Ask["hub"]) =>
  hub === "devbox hub" ? PATHS_ON_A_MACHINE : PATHS;

const saysSecret = (text: string, agents: World["agents"]) =>
  [...NEVER_SAID, ...Object.values(agents)].some((secret) =>
    text.includes(secret)
  );

const WayIn = Schema.Struct({
  user: Schema.NullOr(
    Schema.Struct({ id: Schema.String, login: Schema.String })
  ),
});

const Joined = Schema.Struct({ token: Schema.String });

interface Coming {
  readonly as: number;
  readonly at: number;
  readonly secret: string;
  readonly cookies: string;
  readonly back: string;
  used: boolean;
}

interface Session {
  readonly id: number;
  readonly login: string;
  readonly at: number;
  readonly secret: string;
  readonly cookies: string;
}

interface Who {
  readonly sent: string | null;
  readonly is: "in" | "out" | "maybe";
  readonly may: readonly Session[];
  readonly guest: "yes" | "no" | "maybe";
  readonly guestAs: readonly number[];
}

const SIGNED_OUT: Who = {
  sent: null,
  is: "out",
  may: [],
  guest: "no",
  guestAs: [],
};

const only = (cookies: string, name: string) =>
  cookies
    .split("; ")
    .filter((each) => each.includes(name))
    .join("; ");

const changed = (cookies: string) =>
  cookies.replaceAll(/(?<==)./gu, (first) => (first === "A" ? "B" : "A"));

const started = (
  { asked, kv, sql }: Pick<World, "asked" | "kv" | "sql">,
  list: readonly number[],
  secret: string
) => {
  const { people, signIn } = membersIn(databaseOver(sql), {
    ...githubSettings(ORIGIN, list, GITHUB),
    GITHUB_CLIENT_SECRET: secret,
  });

  const tokens = agentTokensIn(sql, Date.now);

  return {
    people,
    secret,
    gate: gateOf(signIn, people),
    hubs: {
      "devbox hub": machineHub(tokens, asked, asset, people),
      "the hub on Cloudflare": workerHub(kv, tokens, asked, people),
    },
  } satisfies Partial<World>;
};

const textOf = ({ body }: Reply) => Buffer.from(body).toString("utf-8");

interface World {
  readonly kv: Kv;
  readonly asked: string[];
  readonly sql: Sql;
  readonly lowered: Set<number>;
  readonly roles: Map<number, Role>;
  readonly takenOut: Set<number>;
  readonly requestEnds: Map<number, number>;
  isOpen: boolean;
  readonly coming: Coming[];
  readonly sessions: Session[];
  readonly code: string;
  codeLeft: "yes" | "no" | "maybe";
  joinToken: string;
  readonly agents: Readonly<Record<"read" | "ended" | "web" | "api", string>>;
  now: number;
  secret: string;
  gate: Gate;
  hubs: Readonly<Record<Ask["hub"], Hub>>;
  people: People;
}

const newWorld = () => {
  const kv = memoryKv();
  const asked: string[] = [];
  const sql = memorySql();

  const agentOf = (
    name: string,
    projects: readonly string[] = [],
    days: 30 | null = null
  ) =>
    Option.getOrThrow(
      agentTokensIn(sql, () => START - 30 * DAY_MS).add(
        {
          days,
          name,
          machines: "all",
          deploys: projects.map((project) => ({
            project,
            machine: KNOWN_MACHINE,
          })),
        },
        "octocat"
      )
    ).token;

  const { token } = Option.getOrThrow(
    take(kv, enroll(kv, KNOWN_MACHINE, START).code, START)
  );

  return {
    kv,
    sql,
    asked,
    ...started({ asked, kv, sql }, LISTS[0], CLIENT_SECRET),
    lowered: new Set(),
    roles: new Map(LISTS[0].map((id) => [id, "owner"])),
    takenOut: new Set(),
    requestEnds: new Map(),
    isOpen: false,
    coming: [],
    sessions: [],
    code: enroll(kv, KNOWN_MACHINE, START).code,
    codeLeft: "yes",
    joinToken: token,
    agents: {
      read: agentOf("read"),
      ended: agentOf("ended", ["web"], 30),
      web: agentOf("web", ["web"]),
      api: agentOf("api", ["api"]),
    },
    now: START,
  } satisfies World;
};

const roleOf = (world: World, id: number) => world.roles.get(id);

const lasts = (world: World, { at, secret }: Session) =>
  secret === world.secret && world.now - at <= SESSION_MS;

const whoAsks = (world: World, { cookies, session }: Ask) => {
  const mine = session === null ? undefined : world.sessions.at(-1 - session);

  if (session === null || mine === undefined) {
    return SIGNED_OUT;
  }

  const other = world.sessions.at(-2 - session) ?? mine;
  const token = only(mine.cookies, "session_token");

  const sent = {
    token,
    all: mine.cookies,
    data: only(mine.cookies, "session_data"),
    mixed: `${token}; ${only(other.cookies, "session_data")}`,
    changed: changed(mine.cookies),
  }[cookies];

  const lasting = (cookies === "mixed" ? [mine, other] : [mine]).filter(
    (each) => lasts(world, each)
  );

  if (cookies === "changed" || lasting.length === 0) {
    return { ...SIGNED_OUT, sent } satisfies Who;
  }

  const may = lasting.filter(({ id }) => roleOf(world, id) !== undefined);
  const sure = cookies === "all" && world.now - mine.at < SESSION_MS;

  if (may.length === 0) {
    return {
      ...SIGNED_OUT,
      sent,
      guest: sure ? "yes" : "maybe",
      guestAs: lasting.map(({ id }) => id),
    } satisfies Who;
  }

  return {
    ...SIGNED_OUT,
    sent,
    may,
    is: sure ? "in" : "maybe",
  } satisfies Who;
};

const CHOICES = { agents: ["claude"], apps: [], tools: [] };

const TOOL_ARGUMENTS = {
  list_machines: {},
  get_machine: { machine: KNOWN_MACHINE },
  read_journal: { machine: KNOWN_MACHINE, unit: "nginx.service" },
  read_project_log: { machine: KNOWN_MACHINE, project: "web", log: "app" },
  deploy_project: { machine: KNOWN_MACHINE, project: "web" },
  roll_back_project: { machine: KNOWN_MACHINE, project: "web" },
  update: { machine: KNOWN_MACHINE },
  reboot: { machine: KNOWN_MACHINE },
  constructor: { machine: KNOWN_MACHINE },
} satisfies Readonly<Record<Ask["tool"], Schema.Json>>;

const rightBody = (world: World, asked: string, tool: Ask["tool"]) => {
  const bodies = new Map<string, Schema.Json>([
    [`POST ${TAKE}`, { code: world.code }],
    [`POST ${TAKE_INVITE_PATH}`, { token: NO_INVITE }],
    [`POST ${ASK_PATH}`, { note: "made-up note" }],
    ["POST /api/access/allowed", { for: "nobody.example" }],
    ["PUT /api/access", { door: "requests" }],
    ["POST /api/enroll", { name: "edge-8" }],
    ["PUT /api/cloudflare", { token: CLOUDFLARE_TOKEN }],
    ["POST /api/machines/edge-7/apply", CHOICES],
    ["POST /api/machines/edge-7/restart-unit", { unit: "nginx.service" }],
    ["POST /api/machines/edge-7/deploy", { project: "web" }],
    [
      "POST /api/machines/edge-7/project",
      {
        name: "web",
        source: { kind: "image", image: "ghcr.io/example/web:1.4" },
        port: 3000,
        health: "/healthz",
        domains: ["app.example.com"],
        https: true,
      },
    ],
    [
      "POST /api/machines/edge-7/install",
      {
        ...CHOICES,
        name: "edge-8",
        user: "dev",
        host: "edge-8",
        port: 22,
        jump: null,
      },
    ],
    [
      `POST ${MCP_PATH}`,
      {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: tool, arguments: TOOL_ARGUMENTS[tool] },
      },
    ],
  ]);

  return JSON.stringify(bodies.get(asked) ?? {});
};

const bearerOf = (world: World, { bearer }: Ask) =>
  ({
    none: null,
    read: world.agents.read,
    ended: world.agents.ended,
    join: world.joinToken,
    code: world.code,
    "client secret": world.secret,
    "part of read": world.agents.read.slice(0, -1),
    "agent of web": world.agents.web,
    "agent of api": world.agents.api,
  })[bearer];

const headersFor = (world: World, step: Ask, who: Who) => {
  const bearer = bearerOf(world, step);

  return {
    "content-type": "application/json",
    cookie: who.sent ?? undefined,
    origin: ORIGINS[step.origin] ?? undefined,
    authorization: bearer === null ? undefined : `Bearer ${bearer}`,
    upgrade: step.bearer === "join" ? "websocket" : undefined,
  } satisfies Received["headers"];
};

const answerTo = async (world: World, step: Ask, request: Received) => {
  const gated = await world.gate(request);

  if (gated instanceof Response) {
    return {
      status: gated.status,
      accepted: null,
      body: await gated.text(),
      headers: [...gated.headers].join("\n"),
    };
  }

  const { accepted, reply } = await world.hubs[step.hub](gated);

  return {
    accepted,
    status: reply.status,
    body: textOf(reply),
    headers: Object.values(reply.headers).join("\n"),
  };
};

const MEMBER_MAY: ReadonlySet<string> = new Set([
  "backup-project",
  "board",
  "deploy",
  "journal",
  "log",
  "project-log",
  "restart-unit",
]);

const mayAsk = (role: Role | undefined, action: string) =>
  role === "owner" || (role === "member" && MEMBER_MAY.has(action));

interface Rule {
  readonly why: string;
  readonly broken: boolean;
}

const firstOf = (rules: readonly Rule[]) =>
  rules.find(({ broken }) => broken)?.why ?? null;

const MAY_ASK: ReadonlyMap<Ask["bearer"], readonly string[]> = new Map([
  ["read", ["journal", "project-log"]],
  ["agent of web", ["journal", "project-log", "deploy"]],
  ["agent of api", ["journal", "project-log"]],
]);

const mayAskToJoin = (
  { isOpen, now, requestEnds, takenOut }: World,
  { guestAs }: Who
) =>
  isOpen &&
  guestAs.some((id) => !takenOut.has(id) && (requestEnds.get(id) ?? 0) <= now);

const guestRights = (
  world: World,
  { body, method }: Ask,
  who: Who,
  pathname: string
) => {
  const asGuest = GUEST_PATHS.has(pathname) && who.guest !== "no";
  const asks = pathname === ASK_PATH && method === "POST" && body === "right";

  return { asGuest, asksToJoin: asGuest && asks && mayAskToJoin(world, who) };
};

const rightsOf = (world: World, step: Ask, who: Who) => {
  const { pathname } = new URL(step.at, ORIGIN);
  const asked = `${step.method} ${pathname}`;
  const onCloudflare = step.hub === "the hub on Cloudflare";
  const foreign = step.method !== "GET" && !OWN.has(step.origin);
  const takes = onCloudflare && !foreign && asked === `POST ${TAKE}`;

  const open = [
    OPEN.has(pathname),
    pathname.startsWith("/api/auth/"),
    onCloudflare && OPEN_ON_CLOUDFLARE.has(pathname),
  ].some(Boolean);

  const user = !foreign && who.is !== "out" && pathname !== MCP_PATH;
  const roles = user ? who.may.map(({ id }) => roleOf(world, id)) : [];

  return {
    pathname,
    asked,
    foreign,
    open,
    roles,
    user,
    ...guestRights(world, step, foreign ? SIGNED_OUT : who, pathname),
    over:
      !foreign && asked === `POST ${MCP_PATH}`
        ? MAY_ASK.get(step.bearer)
        : undefined,
    joins: takes && step.body === "right" && world.codeLeft !== "no",
    dials: onCloudflare && step.bearer === "join" && asked === `GET ${SPOKE}`,
    held: user && !open && who.is === "in" && routesOf(step.hub).has(pathname),
  };
};

interface Seen {
  readonly step: Ask;
  readonly who: Who;
  readonly rights: ReturnType<typeof rightsOf>;
  readonly answer: Awaited<ReturnType<typeof answerTo>>;
  readonly asked: readonly string[];
  readonly agents: World["agents"];
  readonly saved: boolean;
}

const clipped = ({ agents, answer, asked, rights, saved, who }: Seen) => {
  const { dials, foreign, asGuest, asksToJoin, joins, open } = rights;
  const { over, pathname, roles, user } = rights;
  const saves = [roles.includes("owner"), joins, dials, asksToJoin];
  const no = pathname === ASK_PATH ? NO_TO_JOINING : NO_TO_AN_INVITE;

  const { accepted, body, headers, status } = answer;
  const shut = pathname.startsWith("/api/") && !open;
  const refused = status === (foreign ? 403 : 401);

  return firstOf([
    {
      why: "answered 500",
      broken: status >= 500 && !HUB_TROUBLE.has(status),
    },
    {
      why: "said a secret",
      broken: saysSecret(`${headers}\n${body}`, agents),
    },
    {
      why: "opened a socket for no machine",
      broken: accepted !== null && !dials,
    },
    {
      why: "asked a machine for somebody who may not",
      broken: !asked.every(
        (action) =>
          over?.includes(action) === true ||
          roles.some((role) => mayAsk(role, action))
      ),
    },
    {
      why: "saved something for somebody who may not",
      broken: saved && !saves.some(Boolean),
    },
    {
      why: "showed a machine to somebody who may not see it",
      broken:
        body.includes(KNOWN_MACHINE) &&
        ![user, joins, over !== undefined].some(Boolean),
    },
    {
      why: "took a change from another site",
      broken: foreign && status !== 403 && status !== 404,
    },
    {
      why: "told somebody signed out more than to sign in",
      broken: shut && who.is === "out" && !asGuest && !refused,
    },
    {
      why: "gave a guest more than a no",
      broken: asGuest && !refused && !asksToJoin && !no.has(status),
    },
    {
      why: "took an invite nobody made",
      broken: pathname === TAKE_INVITE_PATH && status < 400,
    },
    {
      why: "named an account to a guest",
      broken:
        asGuest &&
        [...github.logins.values()].some((login) => body.includes(login)),
    },
  ]);
};

const namesWho = ({ answer, who }: Seen) => {
  const { user } = readJson(WayIn, answer.body);

  if (user === null) {
    return who.is !== "in";
  }

  const same = who.may.filter(({ id }) => user.id === String(id));

  return who.is === "in"
    ? same.some(({ login }) => user.login === login)
    : same.length > 0;
};

const locked = (world: World, seen: Seen) => {
  const { answer, rights, step, who } = seen;
  const { asked, held, joins, over, roles } = rights;
  const reads = over !== undefined;
  const { status } = answer;
  const refused = status === 401 || status === 403;
  const reading = reads || (held && READS_A_BODY.has(asked));
  const tooLong = reading && step.body === "too long";
  const live = world.codeLeft === "yes" && world.now < START + CODE_MS;

  return firstOf([
    {
      why: "refused a session that holds",
      broken: held && (status === 401 || (refused && roles.includes("owner"))),
    },
    {
      why: "refused a guest what a guest may ask",
      broken: rights.asGuest && who.guest === "yes" && status === 401,
    },
    {
      why: "did not keep a request to join",
      broken: rights.asksToJoin && who.guest === "yes" && status !== 201,
    },
    { why: "refused a token of /mcp", broken: reads && refused },
    {
      why: "refused a join code that was good",
      broken: joins && live && status !== 200,
    },
    {
      why: "read a body that is too long",
      broken: tooLong && status !== 413,
    },
    {
      why: "named somebody else",
      broken: asked === "GET /api/login" && !namesWho(seen),
    },
  ]);
};

const ask = async (world: World, step: Ask) => {
  const who = whoAsks(world, step);
  const rights = rightsOf(world, step, who);

  const body = {
    none: "",
    junk: '{"__proto__":{"a":1}}',
    right: rightBody(world, rights.asked, step.tool),
    "too long": null,
  }[step.body];

  const saved = () => {
    const { access, all } = world.people;

    return JSON.stringify([
      world.kv.list(""),
      all(),
      access.door(),
      access.all(),
      access.requests(world.now),
    ]);
  };

  const before = saved();
  world.asked.length = 0;

  const answer = await answerTo(
    world,
    step,
    received(step.method, step.at, headersFor(world, step, who), body)
  );

  const seen: Seen = {
    step,
    who,
    rights,
    answer,
    agents: world.agents,
    asked: world.asked,
    saved: saved() !== before,
  };

  const why = clipped(seen) ?? locked(world, seen);

  if (rights.joins) {
    world.codeLeft = "no";
  }

  if (rights.joins && answer.status === 200) {
    world.joinToken = readJson(Joined, answer.body).token;
  }

  if (answer.status === 200 && rights.asked === "PUT /api/access") {
    world.isOpen = true;
  }

  if (answer.status === 201 && rights.asksToJoin) {
    for (const id of who.guestAs) {
      world.requestEnds.set(id, world.now + REQUEST_MS);
    }
  }

  if (rights.user && step.method === "DELETE" && world.codeLeft === "yes") {
    world.codeLeft = "maybe";
  }

  return why;
};

const signIn = async (
  world: World,
  { as, landing }: Extract<Step, { readonly do: "sign-in" }>
) => {
  const answer = await world.gate(
    received(
      "POST",
      SIGN_IN_PATH,
      { origin: ORIGIN, "content-type": "application/json" },
      JSON.stringify({ provider: "github", callbackURL: landing })
    )
  );

  if (!(answer instanceof Response) || answer.status !== 200) {
    return new URL(landing, ORIGIN).origin === ORIGIN && !landing.includes("%")
      ? "refused to start a sign-in"
      : null;
  }

  const { url } = readJson(Started, await answer.clone().text());

  if (new URL(url).origin !== GITHUB) {
    return "sent the browser to another site to sign in";
  }

  world.coming.push({
    as,
    at: world.now,
    secret: world.secret,
    cookies: cookiesOf(answer),
    back: await approvedAt(url, as),
    used: false,
  });

  return null;
};

const comeBack = async (
  world: World,
  step: Extract<Step, { readonly do: "come back" }>
) => {
  const from = world.coming.at(-1 - step.from);
  const browser = world.coming.at(-1 - step.browser);

  if (from === undefined || browser === undefined) {
    return null;
  }

  const answer = await world.gate(
    received("GET", from.back, { cookie: browser.cookies })
  );

  if (!(answer instanceof Response) || answer.status !== 302) {
    return "left the browser on no page after GitHub";
  }

  const cookies = cookiesOf(answer);
  const got = cookies.includes("session");

  const isWelcome = roleOf(world, from.as) !== undefined || world.isOpen;

  const may =
    from === browser &&
    from.secret === world.secret &&
    isWelcome &&
    !github.broken;

  const must = may && !from.used && world.now - from.at < STATE_MS;

  const kept = answer.headers
    .getSetCookie()
    .filter((line) => line.includes("session") && !line.includes("Max-Age=0"));

  if (got) {
    world.sessions.push({
      cookies,
      id: from.as,
      login: github.logins.get(from.as) ?? "",
      at: world.now,
      secret: world.secret,
    });
  }

  if (from === browser) {
    from.used = true;
  }

  return firstOf([
    {
      why: "gave a session to somebody who may not have one",
      broken: got && !may,
    },
    {
      why: "gave no session to an account that may use the hub",
      broken: !got && must,
    },
    {
      why: "sent the browser to another site after GitHub",
      broken:
        new URL(answer.headers.get("location") ?? "", ORIGIN).origin !== ORIGIN,
    },
    {
      why: "gave a session cookie a script or another site can use",
      broken: !kept.every((line) =>
        ["HttpOnly", "Secure", "SameSite=Strict"].every((each) =>
          line.includes(each)
        )
      ),
    },
  ]);
};

const isOwned = ({ roles }: Pick<World, "roles">) =>
  [...roles.values()].includes("owner");

const restart = (
  world: World,
  { list, older, secret }: Extract<Step, { readonly do: "restart" }>
) => {
  for (const id of older ?? []) {
    world.sql("DELETE FROM people WHERE id = ?", String(id));
    world.roles.delete(id);
  }

  Object.assign(world, started(world, list, secret));

  const own = (id: number) => {
    world.roles.set(id, "owner");
    world.takenOut.delete(id);
    world.requestEnds.delete(id);
  };

  for (const id of list) {
    if (!world.lowered.has(id)) {
      own(id);
    }
  }

  if (!isOwned(world)) {
    for (const id of list) {
      world.lowered.delete(id);
      own(id);
    }
  }
};

const giveRole = (
  { lowered, people, requestEnds, roles, takenOut }: World,
  { role, to }: Extract<Step, { readonly do: "give a role" }>
) => {
  const id = String(to);
  const was = roles.get(to);

  const staysOwner =
    was === "owner" &&
    role !== "owner" &&
    ![...roles].some(([other, held]) => other !== to && held === "owner");

  if (role === null) {
    people.remove(id);
  } else if (was === undefined) {
    people.add({ id, role, login: `user-${id}` }, START);
  } else {
    people.change(id, role);
  }

  if (staysOwner) {
    return;
  }

  if (role === "owner") {
    lowered.delete(to);
  } else if (was === "owner") {
    lowered.add(to);
  }

  if (role === null) {
    roles.delete(to);

    if (was !== undefined) {
      takenOut.add(to);
    }
  } else {
    roles.set(to, role);
    takenOut.delete(to);
    requestEnds.delete(to);
  }
};

const play = async (world: World, step: Step) => {
  switch (step.do) {
    case "sign-in": {
      return await signIn(world, step);
    }

    case "come back": {
      return await comeBack(world, step);
    }

    case "ask": {
      return await ask(world, step);
    }

    case "restart": {
      restart(world, step);

      return null;
    }

    case "wait": {
      world.now += step.ms;
      setSystemTime(new Date(world.now));

      return null;
    }

    case "give a role": {
      giveRole(world, step);

      return null;
    }

    case "open the door": {
      world.isOpen = step.open;
      world.people.access.setDoor(step.open ? "requests" : "invited");

      return null;
    }

    case "rename": {
      github.logins.set(4242, step.login);

      return null;
    }

    case "break GitHub": {
      github.broken = step.broken;

      return null;
    }

    default: {
      return step satisfies never;
    }
  }
};

const LEVELS = ["log", "info", "warn", "error", "debug"] as const;

const playAll = async (steps: readonly Step[]) => {
  setSystemTime(new Date(START));
  github.broken = false;
  github.logins = new Map(ACCOUNTS.map((id) => [id, `user-${id}`]));

  const spies = LEVELS.map((level) => spyOn(console, level));

  try {
    const world = newWorld();

    const why = await firstBroken(
      steps,
      async (step) => await play(world, step).catch(() => "threw")
    );

    const logged = JSON.stringify(spies.map((spy) => spy.mock.calls));

    return why ?? (saysSecret(logged, world.agents) ? "logged a secret" : null);
  } finally {
    for (const spy of spies) {
      spy.mockRestore();
    }

    setSystemTime();
  }
};

let last: Promise<string | null> = Promise.resolve(null);

/**
 * Only an account the hub gives a role gets a session, and only in the browser that
 * began the sign-in. It asks a machine only for what the account's role is for at that moment, and
 * only an owner's saves anything. A session opens /api/ for 7 days, while its account may use the
 * hub and the client secret is the one it was made with, and nothing else on the hub. An agent's
 * token opens /mcp until it ends and nothing else, and a join token its own socket. A guest, signed
 * in to GitHub with no role, may ask to take an invite, and gets nothing for one nobody made. While
 * an owner lets people ask, an account with no role gets a session too, and may ask to join once.
 * Nothing a request without one of them asks shows a machine, asks a machine or saves anything,
 * whatever way it writes the path, and no answer or log holds a secret. Both forms of the hub are
 * asked. One sequence plays at a time, because each sets the clock.
 */
export const auth: Search<Step> = {
  steps: (random) =>
    [
      "sign-in" as const,
      ...Array.from({ length: 3 + random.int(22) }, () => random.pick(KINDS)),
    ].flatMap((kind) => STEPS[kind](random)),

  broken: async (steps) => {
    const before = last;
    const { promise, resolve } = Promise.withResolvers<null>();
    last = promise;
    await before;

    try {
      return await playAll(steps);
    } finally {
      resolve(null);
    }
  },
};
