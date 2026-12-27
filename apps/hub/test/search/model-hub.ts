import { z } from "zod";

import { DATABASE_VERSIONS } from "@/lib/databases";
import type { Invite } from "@/lib/invites";
import type { Database } from "@/lib/machines";
import type { NoticePlace } from "@/lib/notice-places";
import type { Person } from "@/lib/people";
import type { Project, Release } from "@/lib/projects";
import type { Change } from "@/lib/record";
import { leastFor, may } from "@/lib/roles";
import type { Ask, Role } from "@/lib/roles";

import { database, databaseMachine } from "../support/databases";
import { placeOf } from "../support/places";
import { project, release } from "../support/projects";

const OPS = [
  "backup-database",
  "backup-project",
  "database",
  "deploy",
  "journal",
  "project",
  "project-log",
  "project-secret",
  "reboot",
  "remove-database",
  "remove-project",
  "restart-unit",
  "updates",
] as const;

/** The person the page is signed in as. */
export const YOU = "4242";

/** The public half of a key made for these tests, whose other half nobody kept. */
export const SEAL_TO =
  "BBeuCGTQs8zMUofjpOqF5vFiNsR_VlxJTn916VccI_vx03n6fH45d0spuI3yFJgZdY85M6s2q5e2BZoQNSTRxoE";

const SETTINGS = {
  address: "https://hub.example.com",
  notices: null,
  people: [],
  problems: { notices: [], tokens: [] },
  runsOn: "cloudflare",
  tokens: { deploy: false, read: false },
};

type Json = z.infer<ReturnType<typeof z.json>>;

export interface Asked {
  readonly body: Json;
  readonly method: string;
  readonly query: URLSearchParams;
  readonly path: string;
}

export interface Reply {
  /** As JSON. */
  readonly body: string;
  readonly status: number;
}

const says = (body: string, status = 200) => ({ body, status }) satisfies Reply;

const refuses = (status: number, error: string) =>
  says(JSON.stringify({ error }), status);

const named = z.object({ database: z.string() });

const makeAsk = named.extend({
  act: z.enum(["make", "restore"]),
  version: z.enum(DATABASE_VERSIONS),
});

const databaseAsk = z.discriminatedUnion("act", [
  named.extend({ act: z.enum(["update", "dump"]) }),
  named.extend({
    act: z.literal("connect"),
    env: z.string(),
    project: z.string(),
  }),
  named.extend({ act: z.literal("disconnect"), project: z.string() }),
]);

const placeAsk = z.object({
  address: z.string().optional(),
  kinds: z.array(z.string()),
  name: z.string(),
});

const placeKinds = z.array(
  z.enum(["machines", "projects", "backups", "usage", "services", "programs"])
);

const specAsk = z.object({
  data: z.array(z.string()),
  domains: z.array(z.string()),
  health: z.string(),
  https: z.boolean(),
  name: z.string(),
  port: z.number(),
  source: z.object({
    branch: z.string().optional(),
    follow: z.boolean().optional(),
    image: z.string().optional(),
    kind: z.string(),
    url: z.string().optional(),
  }),
});

const roleAsk = z.enum(["viewer", "member", "owner"]);
const inviteAsk = z.object({ for: z.string(), role: roleAsk });

const deployAsk = z.object({
  project: z.string(),
  release: z.string().optional(),
});

const secretAsk = z.object({
  name: z.string(),
  project: z.string(),
  sealed: z.string().nullable(),
});

const ASKS = new Map<string, Ask>([
  ["DELETE /agent-tokens", "remove-agent-token"],
  ["DELETE /cloudflare", "disconnect-cloudflare"],
  ["DELETE /invites", "remove-invite"],
  ["DELETE /machines", "forget"],
  ["DELETE /notice-places", "remove-notice-place"],
  ["DELETE /people", "remove-person"],
  ["DELETE database", "remove-database"],
  ["DELETE project", "remove-project"],
  ["DELETE tunnel", "untunnel"],
  ["DELETE /tunnels", "take-down"],
  ["GET board", "board"],
  ["GET journal", "journal"],
  ["GET log", "log"],
  ["GET project-log", "project-log"],
  ["POST /agent-tokens", "add-agent-token"],
  ["PUT /cloudflare", "connect-cloudflare"],
  ["POST /enroll", "enroll"],
  ["POST /invites", "add-invite"],
  ["POST /notice-places", "add-notice-place"],
  ["POST apply", "apply"],
  ["POST backup-database", "backup-database"],
  ["POST backup-project", "backup-project"],
  ["POST database", "database"],
  ["POST deploy", "deploy"],
  ["POST install", "install"],
  ["POST leave", "leave"],
  ["POST pair", "pair"],
  ["POST project", "project"],
  ["POST project-secret", "project-secret"],
  ["POST reboot", "reboot"],
  ["POST restart-unit", "restart-unit"],
  ["POST test", "test-notice-place"],
  ["POST tunnel", "tunnel"],
  ["POST update", "update"],
  ["POST updates", "updates"],
  ["PUT /agent-tokens", "change-agent-token"],
  ["PUT /notice-places", "change-notice-place"],
  ["PUT /people", "change-role"],
]);

const PATH =
  /^\/api\/(?:machines\/(?<machine>[^/]+)\/(?<op>[^/]+)|(?<list>[a-z-]+)(?:\/(?<id>[^/]+)(?<test>\/test)?)?)$/u;

const partsOf = (path: string) => {
  const { id, list, machine, op, test } =
    PATH.exec(path.replace("/cloudflare/", "/"))?.groups ?? {};

  return {
    id: id === undefined ? null : decodeURIComponent(id),
    list: list ?? null,
    machine: machine === undefined ? null : decodeURIComponent(machine),
    op: op ?? null,
    what: test === undefined ? (op ?? `/${list}`) : "test",
  };
};

/** What the hub takes `asked` as, or null for a read that every role may do. */
export const askOf = ({ method, path }: Asked) =>
  ASKS.get(`${method} ${partsOf(path).what}`) ?? null;

/** Whether `role` may ask for `asked`, by the page's own copy of the hub's rules. */
export const mayAsk = (role: Role, asked: Asked) => {
  const ask = askOf(asked);
  const isDump = z.object({ act: z.literal("dump") }).safeParse(asked.body);
  const unit = asked.query.get("unit") ?? undefined;

  return (
    ask === null ||
    may(role, ask, { unit, act: isDump.success ? "dump" : undefined })
  );
};

const INVITE_MS = 3 * 24 * 60 * 60 * 1000;

const ONLY_OWNER =
  "This is the only owner of this hub. Make somebody else an owner first.";

const iso = () => new Date(Date.now()).toISOString();

const deploying = (id: string, over: Partial<Release> = {}) =>
  release(id, { endedAt: null, outcome: "deploying", step: "build", ...over });

const settling = { endedAt: null, outcome: "settling", step: "find" } as const;

const madeNow = (name: string, version: Database["version"]) =>
  database(name, {
    backup: { dumps: [], last: { last: "never" }, running: false },
    image: null,
    last: {
      askedAt: iso(),
      askedBy: "made-up-user",
      why: null,
      ...settling,
    },
    running: false,
    version,
  });

const isBusy = ({ backup, last }: Database) =>
  last.outcome === "settling" || backup?.running === true;

interface Held {
  databases: ReadonlyMap<string, readonly Database[]>;
  invites: readonly Invite[];
  machines: readonly { readonly name: string; readonly online: boolean }[];
  people: readonly Person[];
  places: readonly NoticePlace[];
  projects: readonly Project[];
  record: readonly Change[];
}

const finished = (each: Project, works: boolean) => {
  const { live, next } = each.deployment;

  if (next === null) {
    return each;
  }

  return {
    ...each,
    deployment: works
      ? { kept: live, live: next, next: null }
      : { ...each.deployment, next: null },
    releases: each.releases.map((one) =>
      one.id === next
        ? {
            ...one,
            endedAt: iso(),
            outcome: works ? "deployed" : "failed",
            step: works ? null : "check",
            why: works ? null : "it answered nothing for 60 seconds",
          }
        : one
    ),
    running: works || each.running,
  } satisfies Project;
};

const restedDatabase = (each: Database, works: boolean) =>
  ({
    ...each,
    backup:
      each.backup?.running === true
        ? { ...each.backup, running: false }
        : each.backup,
    last:
      each.last.outcome === "settling"
        ? {
            ...each.last,
            endedAt: iso(),
            outcome: works ? "settled" : "failed",
            step: works ? null : "check",
            why: works ? null : "the database took no connection",
          }
        : each.last,
    running: each.last.outcome === "settling" ? works : each.running,
  }) satisfies Database;

interface Facts {
  readonly host?: object;
}

/**
 * A hub small enough to know what it holds at every moment: machines that take what they are asked
 * and finish it when told, and the people, places and record it keeps itself. It takes and refuses
 * as the hub does, so a page that sends what it may not send finds out here. Its machines report
 * `facts` as well.
 */
export const createModelHub = (facts: Facts = {}) => {
  let held: Held = {
    databases: new Map([
      ["edge-7", [database("shop-db"), database("blog-db")]],
      ["edge-8", []],
    ]),
    invites: [],
    machines: [
      { name: "edge-7", online: true },
      { name: "edge-8", online: true },
    ],
    people: [
      { id: "6262", login: null, role: "owner" },
      { id: YOU, login: "made-up-user", role: "owner" },
      { id: "5151", login: "example-dev", role: "member" },
    ],
    places: [placeOf("1"), placeOf("2", { name: "On call" })],
    projects: [
      project("shop", {
        backup: { last: { last: "never" }, running: false },
        data: [{ path: "/data", volume: "shop-data" }],
        deployment: { kept: "1", live: "2", next: null },
        releases: [release("2"), release("1")],
      }),
      project("blog"),
    ],
    record: [],
  };

  let told: Held | null = null;
  let hasKey = true;
  let arrives = true;
  let ids = 100;

  const nextId = () => {
    ids += 1;

    return String(ids);
  };

  const databasesOn = (machine: string) => held.databases.get(machine) ?? [];

  const setDatabase = (machine: string, name: string, now: Database | null) => {
    const rest = databasesOn(machine);
    const others = rest.filter((each) => each.name !== name);
    const isNew = others.length === rest.length;

    const kept = rest.flatMap((each) => {
      if (each.name !== name) {
        return [each];
      }

      return now === null ? [] : [now];
    });

    held.databases = new Map([
      ...held.databases,
      [machine, isNew && now !== null ? [...rest, now] : kept],
    ]);
  };

  const setProject = (machine: string, name: string, now: Project | null) => {
    const isThis = (each: Project) =>
      each.machine === machine && each.name === name;

    const isNew = !held.projects.some(isThis);

    held.projects = [
      ...(isNew && now !== null ? [now] : []),
      ...held.projects.flatMap((each) => {
        if (!isThis(each)) {
          return [each];
        }

        return now === null ? [] : [now];
      }),
    ];
  };

  const projectOn = (machine: string, name: string) =>
    held.projects.find(
      (each) => each.machine === machine && each.name === name
    ) ?? null;

  const begin = (before: Project, coming: Release) => {
    setProject(before.machine, before.name, {
      ...before,
      deployment: { ...before.deployment, next: coming.id },
      releases: [coming, ...before.releases],
    });

    return says(
      JSON.stringify({ project: before.name, release: coming.id }),
      202
    );
  };

  const setUp = (machine: string, body: Json) => {
    const spec = specAsk.parse(body);
    const before = projectOn(machine, spec.name);

    if (before !== null && before.deployment.next !== null) {
      return refuses(409, "a deploy of that project is already on its way");
    }

    const base =
      before ??
      project(spec.name, {
        deployment: { kept: null, live: null, next: null },
        domains: spec.domains.map((name) => ({ certificate: "waiting", name })),
        releases: [],
        running: false,
        machine,
      });

    return begin({ ...base, spec }, deploying(nextId()));
  };

  const deploy = (machine: string, body: Json) => {
    const { project: name, release: back } = deployAsk.parse(body);
    const before = projectOn(machine, name);

    if (before === null) {
      return refuses(404, "no project of that name");
    }

    if (before.deployment.next !== null) {
      return refuses(409, "a deploy of that project is already on its way");
    }

    return back === undefined || before.deployment.kept === back
      ? begin(before, deploying(nextId(), { back: back ?? null }))
      : refuses(409, "that release is not on this machine any more");
  };

  const removeProject = (machine: string, name: string) => {
    const before = projectOn(machine, name);

    if (before === null) {
      return refuses(404, "no project of that name");
    }

    if (before.deployment.next !== null) {
      return refuses(409, "a deploy of that project is already on its way");
    }

    setProject(machine, name, null);

    return says(JSON.stringify({ removed: name }));
  };

  const setSecret = (machine: string, body: Json) => {
    const { name, project: of, sealed } = secretAsk.parse(body);
    const before = projectOn(machine, of);

    if (before === null) {
      return refuses(404, "no project of that name");
    }

    const others = before.secrets.filter((each) => each !== name);

    setProject(machine, of, {
      ...before,
      secrets: sealed === null ? others : [...others, name].toSorted(),
    });

    return says(JSON.stringify({ name, project: of }));
  };

  const backUp = (machine: string, body: Json) => {
    const { project: name } = deployAsk.parse(body);
    const before = projectOn(machine, name);

    if (before === null || before.backup === null) {
      return refuses(409, "that project keeps no folders");
    }

    if (before.backup.running) {
      return refuses(409, "a backup of that project already runs");
    }

    setProject(machine, name, {
      ...before,
      backup: { ...before.backup, running: true },
    });

    return says(JSON.stringify({ project: name }), 202);
  };

  const makeDatabase = (
    machine: string,
    { database: name, version }: z.infer<typeof makeAsk>
  ) => {
    if (databasesOn(machine).some((each) => each.name === name)) {
      return refuses(409, `${machine} already has a database of that name.`);
    }

    setDatabase(machine, name, madeNow(name, version));

    return says(JSON.stringify({ database: name }), 202);
  };

  const ofDatabase = (machine: string, body: Json) => {
    const making = makeAsk.safeParse(body);

    if (making.success) {
      return makeDatabase(machine, making.data);
    }

    const asked = databaseAsk.parse(body);

    const before =
      databasesOn(machine).find(({ name }) => name === asked.database) ?? null;

    const taken = (now: Database, status = 202) => {
      setDatabase(machine, asked.database, now);

      return says(JSON.stringify({ database: asked.database }), status);
    };

    if (before === null) {
      return refuses(404, `${machine} has no database of that name.`);
    }

    if (isBusy(before)) {
      return refuses(409, `${machine} still works on that database.`);
    }

    const projects = before.projects ?? [];

    switch (asked.act) {
      case "update": {
        return taken({ ...before, last: { ...before.last, ...settling } });
      }

      case "dump": {
        return before.backup === null || before.backup === undefined
          ? refuses(409, `${machine} has no backups set up.`)
          : taken({ ...before, backup: { ...before.backup, running: true } });
      }

      case "connect": {
        if (!before.running) {
          return refuses(409, `That database does not run on ${machine} now.`);
        }

        return projects.some((each) => each.project === asked.project)
          ? refuses(409, "That project is already connected to that database.")
          : taken(
              {
                ...before,
                projects: [
                  ...projects,
                  { connected: true, env: asked.env, project: asked.project },
                ],
              },
              200
            );
      }

      case "disconnect": {
        return taken(
          {
            ...before,
            projects: projects.filter((each) => each.project !== asked.project),
          },
          200
        );
      }

      default: {
        return asked satisfies never;
      }
    }
  };

  const removeDatabase = (machine: string, name: string) => {
    const before = databasesOn(machine).find((each) => each.name === name);

    if (before === undefined) {
      return refuses(404, `${machine} has no database of that name.`);
    }

    if (isBusy(before)) {
      return refuses(409, `${machine} still works on that database.`);
    }

    if ((before.projects ?? []).length > 0) {
      return refuses(409, "A project is connected to that database.");
    }

    setDatabase(machine, name, null);

    return says(JSON.stringify({ removed: name }));
  };

  const op = (machine: string, { body, method, path, query }: Asked) => {
    const { what } = partsOf(path);

    if (!held.machines.some(({ name, online }) => name === machine && online)) {
      return refuses(502, `${machine} is not connected to this hub now.`);
    }

    switch (`${method} ${what}`) {
      case "DELETE database": {
        return removeDatabase(machine, query.get("database") ?? "");
      }

      case "DELETE project": {
        return removeProject(machine, query.get("project") ?? "");
      }

      case "GET project-log": {
        return says(
          JSON.stringify({
            cut: false,
            lines: ["Listening on 3000"],
            log: query.get("log"),
            release: query.get("release") ?? "1",
          })
        );
      }

      case "POST backup-database":
      case "POST database": {
        return ofDatabase(machine, body);
      }

      case "POST backup-project": {
        return backUp(machine, body);
      }

      case "POST deploy": {
        return deploy(machine, body);
      }

      case "POST project": {
        return setUp(machine, body);
      }

      case "POST project-secret": {
        return setSecret(machine, body);
      }

      default: {
        return refuses(404, "The hub has no such address.");
      }
    }
  };

  const savePlace = (was: NoticePlace | null, body: Json) => {
    const { address, kinds, name } = placeAsk.parse(body);

    if (address !== undefined && !hasKey) {
      return refuses(503, "Set HUB_STORE_KEY first.");
    }

    if (address?.includes("gone") === true) {
      return refuses(422, "Slack says that webhook is gone.");
    }

    if (held.places.some((each) => each !== was && each.name === name)) {
      return refuses(409, `There is a place named ${name} already.`);
    }

    const saved = placeOf(was?.id ?? nextId(), {
      ...was,
      host: address === undefined ? was?.host : new URL(address).host,
      kinds: placeKinds.parse(kinds),
      name,
    });

    held.places =
      was === null
        ? [...held.places, saved]
        : held.places.map((each) => (each === was ? saved : each));

    return says(JSON.stringify(saved));
  };

  const ofPlaces = ({ body, method, path }: Asked) => {
    const { id, what } = partsOf(path);

    if (id === null) {
      return method === "GET"
        ? says(JSON.stringify({ canSave: hasKey, places: held.places }))
        : savePlace(null, body);
    }

    const found = held.places.find((each) => each.id === id);

    if (found === undefined) {
      return refuses(404, "This hub sends notices to no place with that id.");
    }

    if (method === "PUT") {
      return savePlace(found, body);
    }

    if (method === "DELETE") {
      held.places = held.places.filter((each) => each !== found);

      return says(JSON.stringify(found));
    }

    if (what !== "test") {
      return refuses(404, "The hub has no such address.");
    }

    const tested = {
      ...found,
      last: {
        at: iso(),
        trouble: arrives ? null : "Slack says that webhook is gone.",
      },
    } satisfies NoticePlace;

    held.places = held.places.map((each) => (each === found ? tested : each));

    return says(JSON.stringify(tested));
  };

  const ofInvites = ({ body, method, path }: Asked) => {
    const { id } = partsOf(path);

    if (method === "GET") {
      return says(JSON.stringify({ invites: held.invites }));
    }

    if (method === "DELETE") {
      const isThere = held.invites.some((each) => each.id === id);

      held.invites = held.invites.filter((each) => each.id !== id);

      return isThere
        ? says(JSON.stringify({ id }))
        : refuses(404, "No open invite on this hub has that id.");
    }

    const { for: invited, role } = inviteAsk.parse(body);

    if (held.people.some(({ login }) => login === invited)) {
      return refuses(409, `${invited} may use this hub already.`);
    }

    const was = held.invites.find((each) => each.for === invited);

    const made = {
      expiresAt: new Date(Date.now() + INVITE_MS).toISOString(),
      for: invited,
      id: was?.id ?? nextId(),
      role,
    } satisfies Invite;

    held.invites = [...held.invites.filter((each) => each !== was), made];

    return says(
      JSON.stringify({
        ...made,
        link: `https://hub.example.com/#/invite/made-up-${nextId()}`,
      }),
      201
    );
  };

  const ofPeople = ({ body, method, path }: Asked) => {
    const { id } = partsOf(path);

    if (id === null && method === "GET") {
      return says(JSON.stringify({ people: held.people }));
    }

    const found = held.people.find((each) => each.id === id);

    if (found === undefined) {
      return refuses(404, "Nobody on this hub has that id.");
    }

    const isAlone =
      found.role === "owner" &&
      held.people.every((each) => each === found || each.role !== "owner");

    if (method === "DELETE" && isAlone) {
      return refuses(409, ONLY_OWNER);
    }

    if (method === "DELETE") {
      held.people = held.people.filter((each) => each !== found);

      return says(JSON.stringify(found));
    }

    const { role } = z.object({ role: roleAsk }).parse(body);

    if (isAlone && role !== "owner") {
      return refuses(409, ONLY_OWNER);
    }

    const changed = { ...found, role };

    held.people = held.people.map((each) => (each === found ? changed : each));

    return says(JSON.stringify(changed));
  };

  const you = () => held.people.find(({ id }) => id === YOU) ?? null;

  const machinesIn = ({ databases, machines }: Held) =>
    machines.map(({ name, online }) => {
      const machine = databaseMachine(name, databases.get(name) ?? [], OPS);

      return {
        ...machine,
        ...facts,
        host: { ...machine.host, ...facts.host, receivedAt: iso() },
        state: online ? "online" : "offline",
      };
    });

  const projectsIn = ({ machines, projects }: Held) =>
    projects.map((each) => ({
      ...each,
      sealTo: SEAL_TO,
      online: machines.some(
        ({ name, online }) => name === each.machine && online
      ),
    }));

  const read = ({ path, query }: Asked) => {
    const shown = told ?? held;

    switch (path) {
      case "/api/agent-tokens": {
        return says(JSON.stringify({ tokens: [] }));
      }

      case "/api/login": {
        const role = you()?.role;

        return says(
          JSON.stringify({
            signIn: "ready",
            user: {
              id: YOU,
              image: null,
              login: "made-up-user",
              name: "Made Up",
              role,
            },
          })
        );
      }

      case "/api/machines": {
        return says(
          JSON.stringify({
            cloudflare: null,
            enroll: true,
            generatedAt: iso(),
            history: {
              latency: {},
              sampleSeconds: 60,
              startedAt: "2026-12-02T10:00:00Z",
              states: {},
              vitals: {},
            },
            key: "pub-key-123",
            latest: { t3: null },
            looping: {},
            machines: machinesIn(shown),
            tailscale: true,
          })
        );
      }

      case "/api/projects": {
        return says(JSON.stringify({ projects: projectsIn(shown) }));
      }

      case "/api/record": {
        const before = Number(query.get("before") ?? "Infinity");
        const older = held.record.filter(({ id }) => id < before);
        const rows = older.slice(0, 3);

        return says(
          JSON.stringify({
            next: older.length > rows.length ? (rows.at(-1)?.id ?? null) : null,
            rows,
          })
        );
      }

      case "/api/settings": {
        return says(JSON.stringify(SETTINGS));
      }

      default: {
        return refuses(404, "The hub has no such address.");
      }
    }
  };

  const answer = (asked: Asked) => {
    const person = you();

    if (person === null) {
      return asked.path === "/api/login"
        ? says(JSON.stringify({ signIn: "ready", user: null }))
        : refuses(401, "Sign in.");
    }

    if (!mayAsk(person.role, asked)) {
      return refuses(
        403,
        `This takes the role of ${leastFor(askOf(asked) ?? "enroll")}.`
      );
    }

    const { list, machine } = partsOf(asked.path);

    if (machine !== null) {
      return op(machine, asked);
    }

    if (list === "notice-places") {
      return ofPlaces(asked);
    }

    if (list === "invites") {
      return ofInvites(asked);
    }

    return list === "people" ? ofPeople(asked) : read(asked);
  };

  return {
    answer,
    setDatabase,
    setProject,
    held: () => held,
    finish: (works: boolean) => {
      held.projects = held.projects.map((each) => {
        const done = finished(each, works);

        return done.backup?.running === true
          ? { ...done, backup: { ...done.backup, running: false } }
          : done;
      });
      held.databases = new Map(
        [...held.databases].map(([name, databases]) => [
          name,
          databases.map((each) => restedDatabase(each, works)),
        ])
      );
    },
    quiet: (on: boolean) => {
      told = on ? (told ?? held) : null;
      held = { ...held };
    },
    change: (over: Partial<Held>) => {
      held = { ...held, ...over };
    },
    setKey: (on: boolean) => {
      hasKey = on;
    },
    setWorks: (on: boolean) => {
      arrives = on;
    },
    setMachine: (name: string, now: "gone" | "offline" | "online") => {
      const others = held.machines.filter((each) => each.name !== name);

      held.machines =
        now === "gone"
          ? others
          : [...others, { name, online: now === "online" }].toSorted((a, b) =>
              a.name.localeCompare(b.name)
            );

      if (now === "gone") {
        held.projects = held.projects.filter(({ machine }) => machine !== name);
        held.databases = new Map(
          [...held.databases].filter(([machine]) => machine !== name)
        );
      }
    },
    setRole: (role: Role) => {
      held.people = held.people.map((each) =>
        each.id === YOU ? { ...each, role } : each
      );
    },
  };
};

export type ModelHub = ReturnType<typeof createModelHub>;
