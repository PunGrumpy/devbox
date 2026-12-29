import { z } from "zod";

import { DATABASE_STEPS, DATABASE_VERSIONS } from "@/lib/databases";
import type { DatabaseStep } from "@/lib/databases";
import type { Database } from "@/lib/machines";

import type { Dataset } from "./datasets";
import {
  ago,
  BACKUP_MS,
  demoName,
  LONG_PROJECT,
  putAddress,
  takeAddress,
} from "./projects";
import { refuse } from "./refuse";

const SECOND = 1000;
const STEP_MS = 3 * SECOND;

const HTTP_OK = 200;
const HTTP_ACCEPTED = 202;
const HTTP_BAD_REQUEST = 400;
const HTTP_NOT_FOUND = 404;
const HTTP_CONFLICT = 409;

/** What a hub may ask of a machine's databases. */
export const DATABASE_OPS = ["database", "backup-database", "remove-database"];

const hash = (seed: string) =>
  new Bun.CryptoHasher("sha256").update(seed).digest("hex");

const imageOf = (version: string) => {
  const digest = hash(`postgresql-${version}`);

  return `sha256:${digest}`;
};

const volumeOf = (name: string) => `devbox--db-${name}`;

const TODAY = Array.from({ length: 24 }, (_, index) => index + 1);

const KEPT_HOURS = [9, 21, 33, 57, 81, 105, 129, 153, 177, 345, 513, 681, 1420];

const dumpsOf = (name: string, hours: readonly number[] = KEPT_HOURS) =>
  hours.map((before) => ({ at: ago(before), id: hash(`${name}-${before}`) }));

const NEVER = {
  dumps: [],
  last: { last: "never" },
  running: false,
} satisfies Database["backup"];

const settledAt = (hours: number) =>
  ({
    askedAt: ago(hours),
    askedBy: "made-up-user",
    endedAt: ago(hours - 0.01),
    outcome: "settled",
    step: null,
    why: null,
  }) satisfies Database["last"];

const failedAt = (hours: number, step: string, why: string) =>
  ({
    ...settledAt(hours),
    outcome: "failed",
    step,
    why,
  }) satisfies Database["last"];

const made = (name: string, over: Partial<Database> = {}) =>
  ({
    backup: {
      dumps: dumpsOf(name),
      last: { at: ago(9), last: "ok" },
      running: false,
    },
    engine: "postgresql",
    from: null,
    image: imageOf("18"),
    last: settledAt(200),
    name,
    projects: [],
    running: true,
    version: "18",
    volume: volumeOf(name),
    ...over,
  }) satisfies Database;

const connection = (project: string, env: string, connected = true) => ({
  connected,
  env,
  project,
});

const older = (
  database: Database,
  unknown: readonly ("backup" | "from" | "projects")[]
) => {
  const reported = { ...database };

  for (const field of unknown) {
    Reflect.deleteProperty(reported, field);
  }

  return reported;
};

const DOCKER_WHY =
  "docker could not start the container: driver failed programming external connectivity: address already in use";

const from = (
  database: string,
  before: number,
  without: readonly string[] = []
) => ({ database, dump: hash(`${database}-${before}`), without: [...without] });

const noDumpWhy = (database: string) =>
  `the repository has no dump of ${database}`;

const UNREAD_WHY =
  "devboxd could not read the dumps of docs, so leave them out to get the others: the archive is damaged";

const machines = new Map<string, Map<string, Database>>(
  Object.entries({
    "core-4": [
      made("blog-db", {
        backup: null,
        projects: [connection("blog", "DATABASE_URL")],
      }),
      made("sessions", {
        backup: null,
        engine: "valkey",
        last: { ...settledAt(30), outcome: "paused", step: "warm-up" },
        version: "9.1",
      }),
    ],
    "edge-7": [
      made("shop-db", { projects: [connection("shop", "DATABASE_URL")] }),
      made("api-db", {
        backup: {
          dumps: dumpsOf("api-db", [33, 57, 81, 105]),
          last: { at: ago(9), last: "failed", workedAt: ago(33) },
          running: false,
        },
        projects: [
          connection("api", "DATABASE_URL"),
          connection("docs", "API_DATABASE_URL"),
        ],
      }),
      made("api-restored", {
        backup: NEVER,
        from: from("api-db", 33),
        image: null,
        last: failedAt(2, "restore", UNREAD_WHY),
        running: false,
      }),
      made("analytics", {
        backup: NEVER,
        image: null,
        last: {
          askedAt: ago(0.02),
          askedBy: "sam",
          endedAt: null,
          outcome: "settling",
          step: "pull",
          why: null,
        },
        running: false,
        version: "19",
      }),
      made("legacy", {
        last: settledAt(700),
        running: false,
      }),
      made("reports", {
        last: failedAt(
          5,
          "check",
          "the database took no connection for 60 seconds"
        ),
        projects: [connection("sandbox", "REPORTS_URL", false)],
      }),
      made("scratch", { backup: NEVER, last: settledAt(1) }),
      made("orders", {
        backup: NEVER,
        from: { database: "oders", dump: "latest", without: [] },
        image: null,
        last: failedAt(3, "restore", noDumpWhy("oders")),
        running: false,
      }),
      made("shop-before", {
        from: from("shop-db", 57, ["docs"]),
        last: settledAt(50),
      }),
      made("search", {
        backup: NEVER,
        image: null,
        last: failedAt(26, "start", DOCKER_WHY),
        running: false,
      }),
    ],
    "lab-3": [
      made("inbox-db", { projects: [connection("inbox", "DATABASE_URL")] }),
    ],
    "node-8": [
      older(made("status-db"), ["backup", "from"]),
      older(made("metrics"), ["backup", "from", "projects"]),
    ],
    "node-11": [
      older(made("stock"), ["from"]),
      older(
        made("stock-restored", {
          backup: NEVER,
          image: null,
          last: failedAt(4, "restore", UNREAD_WHY),
          running: false,
        }),
        ["from"]
      ),
    ],
  } satisfies Record<string, readonly Database[]>).map(([machine, each]) => [
    machine,
    new Map(each.map((database) => [database.name, database])),
  ])
);

interface Kept {
  readonly unread?: string;
  readonly version: string;
}

const LOST = {
  main: { version: "18" },
  orders: { version: "19" },
  wiki: { unread: "docs", version: "18" },
} satisfies Record<string, Kept>;

const REPOSITORIES = new Map<string, ReadonlyMap<string, Kept>>([
  [
    "edge-7",
    new Map<string, Kept>([
      ...Object.entries(LOST),
      ["api-db", { unread: "docs", version: "18" }],
    ]),
  ],
  ["node-9", new Map<string, Kept>(Object.entries(LOST))],
  ["node-11", new Map<string, Kept>()],
]);

interface Job {
  readonly at: number;
  readonly failsAt: DatabaseStep | null;
  readonly steps: readonly DatabaseStep[];
  readonly why: string;
}

const jobs = new Map<string, Job>();
const dumping = new Map<string, number>();

const keyOf = (machine: string, name: string) => `${machine}/${name}`;

const isFirst = (step: DatabaseStep, isRestore: boolean) =>
  step !== "stop" && (step !== "restore" || isRestore);

const moved = (machine: string, database: Database) => {
  const key = keyOf(machine, database.name);
  const job = jobs.get(key);

  if (job === undefined) {
    return database;
  }

  const index = Math.floor((Date.now() - job.at) / STEP_MS);
  const step = job.steps[index];
  const endedAt = new Date().toISOString();

  const last =
    job.failsAt === null
      ? job.steps.length - 1
      : job.steps.indexOf(job.failsAt);

  if (step !== undefined && index <= last) {
    return { ...database, last: { ...database.last, step } } satisfies Database;
  }

  jobs.delete(key);

  return (
    job.failsAt === null
      ? {
          ...database,
          image: imageOf(database.version),
          last: { ...database.last, endedAt, outcome: "settled", step: null },
          running: true,
        }
      : {
          ...database,
          last: {
            ...database.last,
            endedAt,
            outcome: "failed",
            step: job.failsAt,
            why: job.why,
          },
        }
  ) satisfies Database;
};

const FAILS_TO_DUMP = "api-db";

const backedUp = (machine: string, database: Database) => {
  const key = keyOf(machine, database.name);
  const at = dumping.get(key);
  const { backup } = database;

  if (
    at === undefined ||
    backup === null ||
    backup === undefined ||
    Date.now() - at < BACKUP_MS
  ) {
    return database;
  }

  dumping.delete(key);

  const now = new Date().toISOString();

  return (
    database.name === FAILS_TO_DUMP
      ? {
          ...database,
          backup: {
            ...backup,
            last: {
              at: now,
              last: "failed",
              workedAt: backup.dumps.at(0)?.at ?? null,
            },
            running: false,
          },
        }
      : {
          ...database,
          backup: {
            dumps:
              (database.projects ?? []).length === 0
                ? backup.dumps
                : [{ at: now, id: hash(now) }, ...backup.dumps],
            last: { at: now, last: "ok" },
            running: false,
          },
        }
  ) satisfies Database;
};

const EMPTY_MACHINES = new Set(["node-9", "node-10", "node-12"]);

/** The databases of the demo's machine `machine`, as they are now, or undefined where it has none to report. */
export const databasesOf = (machine: string) => {
  const held = machines.get(machine);

  for (const database of held?.values() ?? []) {
    held?.set(database.name, backedUp(machine, moved(machine, database)));
  }

  if (held === undefined) {
    return EMPTY_MACHINES.has(machine) ? [] : undefined;
  }

  return [...held.values()];
};

/** What the worst case calls the shop's database, as long as a database's name can be. */
export const LONG_DATABASE = "customer-onboarding-eu-west-1-db";

const LONG_ENV =
  "CUSTOMER_ONBOARDING_PRIMARY_READ_WRITE_DATABASE_CONNECTION_URL_1";

const LONG_PERSON = "aleksandra-wisniewska-kowalczyk-dev-ops";

const LONG_WHY = `${DOCKER_WHY} while mounting /var/lib/docker/volumes/${"nested/".repeat(12)}_data`;

const UNREAD = ["docs", "api", "sandbox", LONG_PROJECT];

const LONG_UNREAD = `devboxd could not read the dumps of ${UNREAD.join(", ")}, so leave them out to get the others: ${UNREAD.join(": the archive is damaged; ")}: the archive is damaged`;

const LONG_WHYS = new Map<string | null, string>([
  [DOCKER_WHY, LONG_WHY],
  [UNREAD_WHY, LONG_UNREAD],
]);

const worst = (database: Database) => {
  const isLong = database.name === "shop-db";
  const name = isLong ? LONG_DATABASE : database.name;

  return {
    ...database,
    last: {
      ...database.last,
      askedBy: LONG_PERSON,
      why: LONG_WHYS.get(database.last.why) ?? database.last.why,
    },
    backup:
      isLong && database.backup !== null && database.backup !== undefined
        ? {
            ...database.backup,
            dumps: dumpsOf(
              database.name,
              [...new Set([...TODAY, ...KEPT_HOURS])].toSorted((a, b) => a - b)
            ),
          }
        : database.backup,
    name,
    projects: database.projects?.map((each) => ({
      ...each,
      env: isLong ? LONG_ENV : each.env,
      project: each.project === "shop" ? LONG_PROJECT : each.project,
    })),
    volume: volumeOf(name),
  } satisfies Database;
};

/** What `dataset` shows of `databases`, which are those of the machine it calls `machine`. */
export const databasesIn = (
  dataset: Dataset,
  machine: string,
  databases: readonly Database[]
) => {
  if (dataset === "few" || dataset === "yours") {
    return [];
  }

  if (dataset === "worst") {
    return databases.map(worst);
  }

  if (dataset === "one") {
    return databases.slice(0, 1).map((database) => ({
      ...database,
      backup:
        database.backup === null || database.backup === undefined
          ? database.backup
          : { ...database.backup, dumps: database.backup.dumps.slice(0, 1) },
    }));
  }

  return dataset === "many"
    ? databases.map((database) => ({
        ...database,
        projects: database.projects?.slice(0, 1).map((each) => ({
          ...each,
          project: machine.replace("node", "project"),
        })),
      }))
    : databases;
};

const demoDatabase = (name: string) =>
  name === LONG_DATABASE ? "shop-db" : name;

const databaseName = z
  .string()
  .regex(/^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/u);

const engine = z.literal("postgresql");
const version = z.enum(DATABASE_VERSIONS);

const askSchema = z.discriminatedUnion("act", [
  z.object({ act: z.literal("make"), database: databaseName, engine, version }),
  z.object({ act: z.literal("update"), database: databaseName }),
  z.object({
    act: z.literal("connect"),
    database: databaseName,
    env: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,63}$/u),
    project: z.string(),
    replace: z.boolean().optional(),
  }),
  z.object({
    act: z.literal("disconnect"),
    database: databaseName,
    project: z.string(),
  }),
  z.object({ act: z.literal("dump"), database: databaseName }),
  z.object({
    engine,
    version,
    act: z.literal("restore"),
    database: databaseName,
    dump: z.string().regex(/^(?:latest|[0-9a-f]{8,64})$/u),
    from: databaseName,
    without: z.array(z.string()).optional(),
  }),
]);

type Asked = z.infer<typeof askSchema>;

type AskedTo<Act extends Asked["act"]> = Extract<Asked, { act: Act }>;

const settling = () =>
  ({
    askedAt: new Date().toISOString(),
    askedBy: "made-up-user",
    endedAt: null,
    outcome: "settling",
    step: "find",
    why: null,
  }) satisfies Database["last"];

const begin = (
  machine: string,
  held: Map<string, Database>,
  database: Database,
  job: Omit<Job, "at">
) => {
  jobs.set(keyOf(machine, database.name), { ...job, at: Date.now() });
  held.set(database.name, { ...database, last: settling() });

  return Response.json({ database: database.name }, { status: HTTP_ACCEPTED });
};

const FAILS = "broken";
const CHECK_WHY = "the database took no connection for 60 seconds";

const NO_DATABASE = (machine: string) =>
  `${machine} has no database of that name.`;

const TAKEN = (machine: string) =>
  `${machine} already has a database of that name. Choose another name.`;

const BUSY = (machine: string) =>
  `${machine} still works on what was last asked of that database. Try again once that ends.`;

const BACKING_UP = (machine: string) =>
  `${machine} is backing that database up now. Try again once that ends.`;

const DOWN = (machine: string) =>
  `That database does not run on ${machine} now. Try again once it does.`;

const NO_BACKUPS = (machine: string) =>
  `${machine} has no backups set up. Root on ${machine} sets them up once.`;

const make = (
  machine: string,
  held: Map<string, Database>,
  asked: AskedTo<"make">
) =>
  held.has(asked.database)
    ? refuse(HTTP_CONFLICT, TAKEN(machine))
    : begin(
        machine,
        held,
        made(asked.database, {
          backup: NEVER,
          image: null,
          running: false,
          version: asked.version,
        }),
        {
          failsAt: asked.database.includes(FAILS) ? "check" : null,
          steps: DATABASE_STEPS.filter((step) => isFirst(step, false)),
          why: CHECK_WHY,
        }
      );

const restoreWhy = (
  machine: string,
  source: Database | undefined,
  { dump: id, from: named, version: to, without = [] }: AskedTo<"restore">
) => {
  const kept =
    REPOSITORIES.get(machine)?.get(demoDatabase(named)) ??
    (source === undefined ? undefined : { version: source.version });

  if (kept === undefined) {
    return noDumpWhy(named);
  }

  const isKnown =
    id === "latest" ||
    source === undefined ||
    (source.backup?.dumps ?? []).some((each) => each.id === id);

  if (!isKnown) {
    return `${id} is no dump of ${named}`;
  }

  if (Number(kept.version) > Number(to)) {
    return `devboxd could not read the dumps of shop: its dump is of version ${kept.version}, and a database of version ${to} cannot take it`;
  }

  return kept.unread === undefined || without.includes(kept.unread)
    ? null
    : UNREAD_WHY;
};

const restore = (
  machine: string,
  held: Map<string, Database>,
  asked: AskedTo<"restore">
) => {
  const { database, dump: id, from: named, version: to, without = [] } = asked;

  if (held.has(database)) {
    return refuse(HTTP_CONFLICT, TAKEN(machine));
  }

  const isSetUp =
    held.size === 0
      ? REPOSITORIES.has(machine)
      : [...held.values()].some(({ backup }) => (backup ?? null) !== null);

  if (!isSetUp) {
    return refuse(HTTP_CONFLICT, NO_BACKUPS(machine));
  }

  const source = held.get(demoDatabase(named));
  const why = restoreWhy(machine, source, asked);

  const found =
    id === "latest" && why !== noDumpWhy(named)
      ? (source?.backup?.dumps.at(0)?.id ?? hash(`${named}-9`))
      : id;

  return begin(
    machine,
    held,
    made(database, {
      backup: NEVER,
      from: { database: named, dump: found, without: [...without] },
      image: null,
      running: false,
      version: to,
    }),
    {
      failsAt: why === null ? null : "restore",
      steps: DATABASE_STEPS.filter((step) => isFirst(step, true)),
      why: why ?? "",
    }
  );
};

const update = (
  machine: string,
  held: Map<string, Database>,
  database: Database
) => {
  if (database.last.outcome === "settling") {
    return refuse(HTTP_CONFLICT, BUSY(machine));
  }

  if (database.backup?.running === true) {
    return refuse(HTTP_CONFLICT, BACKING_UP(machine));
  }

  const isNew = database.image === null;
  const again = database.last.step === "restore";

  return begin(machine, held, database, {
    failsAt: again ? "restore" : null,
    steps: isNew
      ? DATABASE_STEPS.filter((step) => isFirst(step, again))
      : ["find", "check", "settle"],
    why: again ? (database.last.why ?? UNREAD_WHY) : CHECK_WHY,
  });
};

const dump = (
  machine: string,
  held: Map<string, Database>,
  database: Database
) => {
  const { backup, last, name, running } = database;

  if (backup === null || backup === undefined) {
    return refuse(HTTP_CONFLICT, NO_BACKUPS(machine));
  }

  if (last.outcome === "settling") {
    return refuse(HTTP_CONFLICT, BUSY(machine));
  }

  if (!running) {
    return refuse(HTTP_CONFLICT, DOWN(machine));
  }

  if (backup.running) {
    return refuse(HTTP_CONFLICT, BACKING_UP(machine));
  }

  dumping.set(keyOf(machine, name), Date.now());
  held.set(name, { ...database, backup: { ...backup, running: true } });

  return Response.json({ database: name }, { status: HTTP_ACCEPTED });
};

const join = (
  machine: string,
  held: Map<string, Database>,
  database: Database,
  { env, project: named, replace = false }: AskedTo<"connect">
) => {
  const project = demoName(named);
  const projects = database.projects ?? [];
  const before = projects.find((each) => each.project === project);

  if (before?.connected === true) {
    return refuse(
      HTTP_CONFLICT,
      "That project is already connected to that database. For a new password, disconnect it and connect it again."
    );
  }

  if (database.last.outcome === "settling") {
    return refuse(HTTP_CONFLICT, BUSY(machine));
  }

  if (!database.running) {
    return refuse(HTTP_CONFLICT, DOWN(machine));
  }

  if (!putAddress(project, env, replace)) {
    return refuse(
      HTTP_CONFLICT,
      "That project already has a value of that name. Choose another name, or say that this may replace it."
    );
  }

  held.set(database.name, {
    ...database,
    projects: [
      ...projects.filter((each) => each !== before),
      connection(project, env),
    ],
  });

  return Response.json({ database: database.name }, { status: HTTP_OK });
};

const part = (
  held: Map<string, Database>,
  database: Database,
  named: string
) => {
  const project = demoName(named);
  const projects = database.projects ?? [];
  const gone = projects.find((each) => each.project === project);

  if (gone === undefined) {
    return refuse(
      HTTP_CONFLICT,
      "That project is not connected to that database."
    );
  }

  takeAddress(project, gone.env);
  held.set(database.name, {
    ...database,
    projects: projects.filter((each) => each !== gone),
  });

  return Response.json({ database: database.name }, { status: HTTP_OK });
};

const remove = (
  machine: string,
  held: Map<string, Database>,
  database: Database | undefined
) => {
  if (database === undefined) {
    return refuse(HTTP_NOT_FOUND, NO_DATABASE(machine));
  }

  if (database.last.outcome === "settling") {
    return refuse(HTTP_CONFLICT, BUSY(machine));
  }

  if ((database.projects ?? []).length > 0) {
    return refuse(
      HTTP_CONFLICT,
      "A project is connected to that database. Disconnect it first, then remove the database."
    );
  }

  held.delete(database.name);

  return Response.json({ removed: database.name });
};

/** Whether a database on `machine` is connected to `project`, which holds the project's removal back. */
export const isConnected = (machine: string, project: string) =>
  (databasesOf(machine) ?? []).some(({ projects }) =>
    (projects ?? []).some((each) => each.project === demoName(project))
  );

/** What a machine's devboxd answers to an op on its databases, as the hub words it. */
export const databaseOp = async (
  request: Request,
  url: URL,
  machine: string
) => {
  databasesOf(machine);

  const held = machines.get(machine) ?? new Map<string, Database>();

  machines.set(machine, held);

  if (request.method === "DELETE") {
    const named = url.searchParams.get("database") ?? "";

    return remove(machine, held, held.get(demoDatabase(named)));
  }

  const body: unknown = await request.json().catch(() => null);
  const asked = askSchema.safeParse(body);

  if (!asked.success) {
    return refuse(HTTP_BAD_REQUEST, "That is not an act on a database.");
  }

  const { data } = asked;

  if (data.act === "make") {
    return make(machine, held, data);
  }

  if (data.act === "restore") {
    return restore(machine, held, data);
  }

  const database = held.get(demoDatabase(data.database));

  if (database === undefined) {
    return refuse(HTTP_NOT_FOUND, NO_DATABASE(machine));
  }

  switch (data.act) {
    case "connect": {
      return join(machine, held, database, data);
    }

    case "disconnect": {
      return part(held, database, data.project);
    }

    case "dump": {
      return dump(machine, held, database);
    }

    case "update": {
      return update(machine, held, database);
    }

    default: {
      return data satisfies never;
    }
  }
};
