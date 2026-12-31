import { z } from "zod";

import { bucketRanges } from "@/lib/buckets";
import { AGENTS, APPS, toolIdOf } from "@/lib/recipe";
import type { Role } from "@/lib/roles";
import { readOnce } from "@/lib/same";
import { refsOf } from "@/lib/skills";

const tailnetSchema = z.object({
  dns: z.string(),
  ip: z.string(),
  lastSeen: z.string().nullable(),
  online: z.boolean(),
  os: z.string(),
});

const linkSchema = z.object({
  access: z.string(),
  expiresAt: z.string(),
  status: z.string(),
  urls: z.array(z.string()),
});

const t3Schema = z.object({
  environmentId: z.string(),
  label: z.string(),
  latencyMs: z.number().nullable(),
  link: linkSchema.nullable(),
  url: z.string().nullable(),
  version: z.string().nullable(),
});

const usageSchema = z.object({
  total: z.number(),
  used: z.number(),
});

const rateSchema = z.object({
  received: z.number(),
  sent: z.number(),
});

const vitalsSchema = z.object({
  bootedAt: z.string().nullable().optional().catch(undefined),
  cores: z.number().positive().optional().catch(undefined),
  cpu: z.number().nullable().default(null),
  disk: usageSchema,
  load: z.number(),
  memory: usageSchema,
  network: rateSchema.nullable().default(null),
});

const tunnelSchema = z.object({
  url: z.string(),
});

const cloudflareSchema = z.object({
  kind: z.enum(["token", "oauth"]),
  zone: z.string(),
});

const PROGRAM_STATES = [
  "working",
  "blocked",
  "done",
  "failed",
  "idle",
] as const;

const programSchema = z.object({
  app: z.string().nullable().catch(null),
  block: z.string().optional().catch(undefined),
  name: z.string(),
  status: z.enum(PROGRAM_STATES).nullable().catch(null),
});

const rexSchema = z.object({
  dnsName: z.string().nullable().catch(null),
  sessions: z
    .array(
      z.object({
        id: z.string(),
        label: z.string().nullable().catch(null),
        programs: z.array(programSchema).catch([]),
      })
    )
    .catch([]),
  startedAt: z.string(),
  version: z.string(),
});

const readable = <Item extends z.ZodType>(item: Item) =>
  z
    .array(item.nullable().catch(null))
    .catch([])
    .transform((items) => items.filter((each) => each !== null));

const statusSchema = z
  .enum(["waiting", "running", "failed", "idle", "unknown"])
  .catch("unknown");

const threadSchema = z.object({
  account: z.string().nullable().catch(null),
  id: z.string(),
  model: z.string().nullable().catch(null),
  parent: z.string().nullable().catch(null),
  project: z.string().nullable().catch(null),
  pullRequest: z
    .object({ number: z.number(), state: z.string() })
    .nullable()
    .catch(null),
  status: statusSchema,
  title: z.string(),
  updatedAt: z.string(),
});

const countsSchema = z.record(z.string(), z.number().catch(0)).catch({});

const leftOut = (counts: Readonly<Record<string, number>>, listed: number) =>
  Math.max(
    0,
    Object.values(counts).reduce((sum, count) => sum + count, 0) - listed
  );

const t3WorkSchema = z
  .object({
    counts: countsSchema,
    threads: readable(threadSchema),
    unread: z.string().nullish().catch(null),
  })
  .transform(({ counts, threads, unread }) => ({
    counts,
    threads,
    more: leftOut(counts, threads.length),
    unread: unread ?? null,
  }));

const otherAgentSchema = z.object({
  account: z.string().nullable().catch(null),
  agent: z.string(),
  app: z.string().nullable().catch(null),
  block: z.string().optional().catch(undefined),
  id: z.string(),
  place: z.string().nullable().catch(null),
  project: z.string().nullable().catch(null),
  status: statusSchema,
  title: z.string().nullable().catch(null),
  updatedAt: z.string().nullable().catch(null),
});

const otherAgentsSchema = z
  .object({ agents: readable(otherAgentSchema), counts: countsSchema })
  .transform(({ agents, counts }) => ({
    agents,
    more: leftOut(counts, agents.length),
  }));

const sameAsSchema = z.number().int().optional().catch(undefined);

const accountSchema = z.object({
  checkedAt: z.string().nullable().catch(null),
  color: z.string().optional().catch(undefined),
  driver: z.string(),
  home: z.enum(["default", "account"]).optional().catch(undefined),
  id: z.string(),
  limits: readable(
    z.object({
      label: z.string(),
      resetsAt: z.string().nullable().catch(null),
      usedPercent: z.number(),
    })
  ),
  name: z.string(),
  plan: z.string().nullable().catch(null),
  sameAs: sameAsSchema,
  signedIn: z.boolean().nullable().catch(null),
});

const shortAccountSchema = accountSchema.pick({
  driver: true,
  id: true,
  name: true,
  sameAs: true,
  signedIn: true,
});

const appSchema = z.object({
  id: z.string(),
  judged: z.boolean().optional().catch(undefined),
  running: z.boolean(),
  version: z.string().nullable().catch(null),
});

const idsOf = <Id extends string>(items: readonly { id: Id }[]) => {
  const known = new Map<string, Id>(items.map(({ id }) => [id, id]));

  return z
    .array(z.string().nullable().catch(null))
    .catch([])
    .transform((ids) =>
      ids.flatMap((id) => {
        const found = id === null ? undefined : known.get(id);

        return found === undefined ? [] : [found];
      })
    );
};

const toolsSchema = z
  .array(z.string().nullable().catch(null))
  .catch([])
  .transform((ids) =>
    ids.flatMap((id) => (id === null ? [] : (toolIdOf(id) ?? [])))
  );

const copyingSchema = z.object({
  off: readable(z.string()),
  rest: readable(shortAccountSchema).optional(),
  signsIn: z.boolean().optional().catch(undefined),
  unlisted: z.number().int().nonnegative().catch(0),
});

const chosenSchema = z
  .object({
    agents: idsOf(AGENTS),
    apps: idsOf(APPS),
    anyTool: z.boolean().optional().catch(undefined),
    tools: toolsSchema,
    skillRefs: z.array(z.string().nullable().catch(null)).nullish().catch(null),
  })
  .transform(({ skillRefs, ...chosen }) => ({
    ...chosen,
    skills:
      skillRefs === null || skillRefs === undefined
        ? null
        : refsOf(skillRefs.filter((text) => text !== null)),
  }));

const installedSchema = z.object({
  agents: idsOf(AGENTS),
  tools: toolsSchema.nullable(),
});

const installingSchema = z.object({
  agents: z.array(z.string()).catch([]),
  apps: z.array(z.string()).catch([]),
  host: z.string(),
  jump: z.string().nullable().catch(null),
  name: z.string(),
  port: z.number().int(),
  tools: z.array(z.string()).catch([]),
  skills: z.array(z.string()).catch([]),
  user: z.string(),
});

const runSchema = z.object({
  endedAt: z.string().nullable().catch(null),
  id: z.string(),
  install: installingSchema.nullish().catch(null),
  startedAt: z.string(),
  status: z.string(),
  tail: z.array(z.string()).catch([]),
  what: z.string(),
});

export type Run = z.infer<typeof runSchema>;

const unitSchema = z.object({
  active: z.string(),
  restarts: z.number().nonnegative().catch(0),
  unit: z.string(),
});

export const backupSchema = z.discriminatedUnion("last", [
  z.object({ last: z.literal("never") }),
  z.object({ at: z.string(), last: z.literal("ok") }),
  z.object({
    at: z.string(),
    last: z.literal("failed"),
    workedAt: z.string().nullable(),
  }),
]);

const backupSetupSchema = z.object({
  off: z.boolean(),
  place: z.string().nullable(),
  running: z.boolean(),
  sealTo: z.string().optional(),
  snapshots: z.array(
    z.object({
      at: z.string(),
      bytes: z.number().nonnegative().nullable(),
      id: z.string(),
    })
  ),
  takes: z.array(z.string()),
  timer: z.string(),
  why: z.string().nullable(),
});

const devboxSchema = z.object({
  commit: z.string().nullable().catch(null),
  version: z.string(),
});

const daemonSchema = z.object({
  version: z.string(),
});

const halfSchema = z.object({
  passedOver: z.string().nullable(),
  receivedAt: z.string().nullable(),
});

const workspaceSchema = z.object({
  heardAt: z.string().nullable(),
  missing: z.string().nullable(),
  user: z.string(),
});

const databaseSchema = z.object({
  backup: z
    .object({
      dumps: z.array(z.object({ at: z.string(), id: z.string() })),
      last: backupSchema,
      running: z.boolean(),
    })
    .nullable()
    .optional(),
  engine: z.string(),
  from: z
    .object({
      database: z.string(),
      dump: z.string(),
      without: z.array(z.string()),
    })
    .nullable()
    .optional()
    .catch(undefined),
  image: z.string().nullable(),
  last: z.object({
    askedAt: z.string(),
    askedBy: z.string(),
    endedAt: z.string().nullable(),
    outcome: z.string(),
    step: z.string().nullable(),
    why: z.string().nullable(),
  }),
  name: z.string(),
  projects: z
    .array(
      z.object({
        connected: z.boolean(),
        env: z.string(),
        project: z.string(),
      })
    )
    .optional(),
  running: z.boolean(),
  version: z.string(),
  volume: z.string(),
});

const osSchema = z.object({
  id: z.string(),
  name: z.string(),
  t3os: z.string().optional().catch(undefined),
  version: z.string().nullable(),
});

const doctorSchema = z.object({
  checkedAt: z.string(),
  failed: z.array(
    z.object({ check: z.string(), detail: z.string(), status: z.string() })
  ),
});

const countSchema = z.number().int().nonnegative().catch(0);

const dotfilesSchema = z.object({
  changed: z.array(z.string()),
  hash: z.string(),
  hub: z.string().nullable(),
  later: z.boolean(),
  more: countSchema,
  own: readable(z.object({ lines: countSchema, path: z.string() })),
  set: z.string(),
  version: countSchema,
});

const skillsHereSchema = z.object({
  aside: z.number().int().nonnegative().optional(),
  broken: z.number().int().nonnegative(),
  count: z.number().int().nonnegative(),
  repos: z.number().int().nonnegative().nullable(),
  rev: z.string(),
  unlisted: z.number().int().nonnegative(),
  unread: z.number().int().nonnegative(),
  unseen: z.record(z.string(), z.number().int().nonnegative()),
  unsourced: z.number().int().nonnegative().nullable(),
});

const userSchema = z.object({
  admin: z.boolean(),
  lastLogin: z.iso.datetime().optional().catch(undefined),
  name: z.string(),
});

const keysSchema = z.object({
  listed: readable(
    z.object({
      comment: z.string().nullable().catch(null),
      fingerprint: z.string(),
      type: z.string(),
    })
  ),
  more: countSchema,
});

const usersSchema = z.object({
  more: countSchema,
  others: readable(userSchema),
  own: userSchema.extend({ keys: keysSchema.optional().catch(undefined) }),
});

const hostSchema = z.object({
  databases: readOnce(
    z
      .array(databaseSchema.nullable().catch(null))
      .transform((databases) => databases.filter((each) => each !== null))
  )
    .optional()
    .catch(undefined),
  disks: z.array(
    z.object({
      device: z.string(),
      fs: z.string(),
      mount: z.string(),
      total: z.number().nonnegative(),
      used: z.number().nonnegative(),
    })
  ),
  ports: readOnce(
    z.array(
      z.object({
        address: z.string(),
        port: z.number().int(),
        process: z.string().nullable(),
        protocol: z.string(),
      })
    )
  ),
  processes: z.array(
    z.object({
      cpu: z.number().nonnegative(),
      memory: z.number().nonnegative(),
      name: z.string(),
      pid: z.number().int(),
      user: z.string(),
    })
  ),
  hardware: z
    .object({
      product: z.string().nullable(),
      vendor: z.string().nullable(),
    })
    .optional()
    .catch(undefined),
  ops: z.array(z.string().catch("")).optional().catch(undefined),
  os: osSchema.optional().catch(undefined),
  receivedAt: z.string(),
  root: z.boolean(),
  services: z.array(
    z.object({
      active: z.string(),
      cpu: z.number().nonnegative().nullable().optional().catch(undefined),
      description: z.string(),
      memory: z.number().nonnegative().nullable().optional().catch(undefined),
      pid: z.number().int().nullable().optional().catch(undefined),
      ports: z
        .array(z.object({ port: z.number().int(), protocol: z.string() }))
        .optional()
        .catch(undefined),
      restarts: z.number(),
      since: z.string().nullable(),
      sub: z.string(),
      unit: z.string(),
    })
  ),
  swap: usageSchema.nullable(),
  unread: z.array(z.string().catch("")).optional().catch(undefined),
  updates: z
    .object({
      checkedAt: z.string(),
      pending: z.number().int().nonnegative(),
      rebootRequired: z.boolean(),
      security: z.number().int().nonnegative(),
    })
    .nullable(),
});

const bytesSchema = z.number().nonnegative();

const clearedSchema = z.object({
  back: bytesSchema.nullable(),
  count: bytesSchema,
  kind: z.string(),
});

const storageSchema = z.object({
  at: z.string().nullable(),
  back: bytesSchema,
  goes: z.array(clearedSchema),
  last: z
    .object({
      at: z.string(),
      back: bytesSchema,
      run: z.string(),
      stayed: z.array(
        z.object({ kind: z.string(), name: z.string(), why: z.string() })
      ),
      stayedCount: bytesSchema,
      went: z.array(clearedSchema),
    })
    .nullable()
    .catch(null),
  list: z.string().nullable(),
  partial: z.boolean(),
  state: z.string(),
  stays: z.array(
    z.object({
      count: bytesSchema,
      kind: z.string(),
      reasons: z.array(z.object({ count: bytesSchema, why: z.string() })),
      size: bytesSchema.nullable(),
    })
  ),
});

const machineSchema = z.object({
  accounts: readable(accountSchema).optional(),
  apps: z
    .array(appSchema.nullable().catch(null))
    .catch([])
    .transform((apps) => apps.filter((app) => app !== null)),
  backup: backupSchema.nullish().catch(null),
  backupSetup: backupSetupSchema.optional().catch(undefined),
  chosen: chosenSchema.nullable().catch(null),
  copying: copyingSchema.optional().catch(undefined),
  daemon: daemonSchema.optional().catch(undefined),
  devbox: devboxSchema.nullable().catch(null),
  doctor: doctorSchema.optional().catch(undefined),
  dotfiles: dotfilesSchema.nullable().optional().catch(undefined),
  half: halfSchema.optional().catch(undefined),
  here: z.boolean(),
  host: hostSchema.optional().catch(undefined),
  hostPassedOver: z.string().optional().catch(undefined),
  installed: installedSchema.nullable().catch(null),
  kind: z
    .enum(["mac", "windows", "wsl", "vm", "computer", "remote"])
    .catch("computer"),
  lastHeard: z.string().nullish().catch(null),
  latencyMs: z.number().nonnegative().nullable().optional().catch(undefined),
  name: z.string(),
  os: osSchema.optional().catch(undefined),
  otherAgents: otherAgentsSchema.optional().catch(undefined),
  rex: rexSchema.nullable().catch(null),
  runs: z
    .array(runSchema.nullable().catch(null))
    .nullable()
    .catch(null)
    .transform((runs) => runs?.filter((run) => run !== null) ?? null),
  settingUp: z.boolean().optional().catch(undefined),
  skills: skillsHereSchema.optional().catch(undefined),
  spoke: z.enum(["trusted", "untrusted"]).nullable().default(null),
  state: z
    .enum(["t3", "online", "offline"])
    .transform((state) => (state === "t3" ? "online" : state)),
  storage: storageSchema.optional().catch(undefined),
  t3: t3Schema.nullable(),
  t3Work: t3WorkSchema.optional().catch(undefined),
  tailscale: tailnetSchema.nullable(),
  tunnel: tunnelSchema.nullable().default(null),
  units: z
    .array(unitSchema.nullable().catch(null))
    .nullable()
    .catch(null)
    .transform((units) => units?.filter((unit) => unit !== null) ?? null),
  vitals: vitalsSchema.nullable().default(null),
  users: usersSchema.optional().catch(undefined),
  workspace: workspaceSchema.optional().catch(undefined),
});

const onlineOnly = (line: string) => line.replaceAll("2", "1");

const seriesSchema = z.custom<(number | null)[]>(
  (series) =>
    Array.isArray(series) &&
    series.every((value) => value === null || Number.isFinite(value))
);

const usageHistorySchema = z.object({
  cpu: seriesSchema.default([]),
  disk: seriesSchema,
  load: seriesSchema,
  memory: seriesSchema,
  network: seriesSchema.default([]),
});

const outageSchema = z.object({
  machine: z.string(),
  since: z.string(),
  until: z.string().nullable(),
});

// WARNING: A plain object answers for a machine named "constructor" with what every object inherits.
const projectTroubleSchema = z.discriminatedUnion("trouble", [
  z.object({
    project: z.string(),
    since: z.string(),
    trouble: z.literal("down"),
    why: z.string().nullable(),
  }),
  z.object({
    live: z.string().nullable(),
    project: z.string(),
    release: z.string(),
    trouble: z.literal("failed"),
  }),
  z.object({
    at: z.string().nullable(),
    project: z.string(),
    trouble: z.literal("backup"),
    workedAt: z.string().nullable(),
  }),
  z.object({
    project: z.string(),
    trouble: z.literal("stale"),
    workedAt: z.string().nullable(),
  }),
]);

const byName = <S extends z.ZodType>(each: S) =>
  z.record(z.string(), each).transform((record) => {
    Object.setPrototypeOf(record, null);

    return record;
  });

export const snapshotSchema = z.object({
  /**
   * What the hub finds wrong with each machine's backups, for the machines where something is.
   * Undefined from a hub too old to judge them.
   */
  backupTroubles: readOnce(byName(z.enum(["failed", "stale"])))
    .optional()
    .catch(undefined),
  cloudflare: cloudflareSchema.nullable().default(null),
  enroll: z.boolean().default(false),
  generatedAt: z.string(),
  history: z.object({
    latency: byName(seriesSchema).prefault({}),
    /** What names the newest sample, for `lib/history.ts`. Undefined from a hub too old to give it. */
    mark: z.string().optional().catch(undefined),
    /** How many samples the hub holds of each machine, however many it sent. */
    samples: z.number().optional().catch(undefined),
    sampleSeconds: z.number().positive(),
    /** The mark these samples follow, or undefined when they are all the hub holds. */
    since: z.string().optional().catch(undefined),
    startedAt: z.string(),
    states: byName(z.string().transform(onlineOnly)),
    vitals: byName(readOnce(usageHistorySchema)).prefault({}),
  }),
  key: z.string().nullable().default(null),
  latest: z
    .object({
      t3: z.string().nullable(),
      t3os: z.string().nullable().default(null),
    })
    .catch({ t3: null, t3os: null }),
  looping: readOnce(byName(z.array(z.string()))).catch({}),
  machines: z.array(readOnce(machineSchema)),
  /**
   * The outages of the last 30 days, open ones first, newest first. Undefined from a hub too old to
   * keep them, which is not the same as none.
   */
  outages: readOnce(z.array(outageSchema)).optional().catch(undefined),
  /**
   * What the hub finds wrong with each machine's projects, for the machines where something is.
   * Undefined from a hub too old to judge them.
   */
  projectTroubles: readOnce(byName(z.array(projectTroubleSchema)))
    .optional()
    .catch(undefined),
  tailscale: z.boolean(),
  /**
   * Every hostname the hub made at Cloudflare and has not taken down, with the machine it was made
   * for. Undefined from a hub too old to list them.
   */
  tunnels: z
    .array(z.object({ name: z.string(), url: z.string() }))
    .optional()
    .catch(undefined),
  /**
   * Since when the hub has watched each machine for outages, by the machine's name. Undefined from
   * a hub too old to send it, which cannot tell a day it did not watch from a day with no outage.
   */
  watched: readOnce(byName(z.string())).optional().catch(undefined),
});

export type Cloudflare = z.infer<typeof cloudflareSchema>;

export type Vitals = z.infer<typeof vitalsSchema>;

export type Machine = z.infer<typeof machineSchema> & {
  /** The role of whoever reads the page, which the page adds to what the hub sends. */
  readonly role?: Role;
};

/**
 * A machine's latest inventory, with when the hub received it. A machine has none when its agent
 * has sent none, from a hub too old to keep one, and in a shape this page does not know. While the
 * inventories it sends are longer than the hub reads, this is the last one that was not, and
 * `hostPassedOver` is when the hub passed over the first that was.
 */
export type Host = z.infer<typeof hostSchema>;

/**
 * A database as its machine reports it, as `Database` in packages/machine/src/database.ts shapes it.
 * `projects` is absent from a devboxd that connects none, and `backup` from one that makes none. It
 * is null where root has set no backups up. `from` is the dump it was made from, null for one that
 * began empty, and absent from a devboxd that does not say.
 */
export type Database = z.infer<typeof databaseSchema>;

/** How a machine's backups stand, by the last run that ended. */
export type Backup = z.infer<typeof backupSchema>;

/**
 * How a machine backs up what its agents remember, absent from one whose devbox is too old to say.
 * `sealTo` is what new settings are sealed to, and `snapshots` are the newest ones, newest first.
 */
export type BackupSetup = z.infer<typeof backupSetupSchema>;

/**
 * What a machine could clear, as it last looked, and how its last clear ended. Absent from a devbox
 * too old to look. `back` is as `Storage` in packages/machine/src/storage.ts has it: for the whole
 * what clearing everything gives, and for one kind what the whole loses without it.
 */
export type Storage = z.infer<typeof storageSchema>;

/**
 * How many skills a machine has, whoever put them there. Absent from a devbox too old to look. The
 * fields are as `SkillsHere` in packages/machine/src/vitals.ts has them.
 */
export type SkillsHere = z.infer<typeof skillsHereSchema>;

export type Rex = z.infer<typeof rexSchema>;

export type App = z.infer<typeof appSchema>;

/** One thread in a machine's T3 Code. `status` is `unknown` for one this page cannot read. */
export type T3Thread = z.infer<typeof threadSchema>;

/**
 * The threads in a machine's T3 Code that are not settled. `more` is how many the machine left out of
 * `threads`, and `unread` why it could not read any, or null when it could.
 */
export type T3Work = z.infer<typeof t3WorkSchema>;

/**
 * The coding agents on a machine that T3 Code does not run. `more` is how many the machine left out of
 * `agents`, which has those that wait for a person first.
 */
export type OtherAgents = z.infer<typeof otherAgentsSchema>;

/**
 * An agent account in a machine's T3 Code. `home` is where it signs in: the agent's own place, or one
 * that devbox made for the account. It is absent for any other place, and from an older devbox.
 */
export type Account = z.infer<typeof accountSchema>;

/** Who can log in to a machine: the user devbox runs as, with the keys that let them in, then the others. */
export type Users = z.infer<typeof usersSchema>;

/** Where T3 Code's own page opens a thread, or null for a machine whose T3 Code did not say its id. */
export const threadLink = ({ t3 }: Machine, { id }: Pick<T3Thread, "id">) =>
  t3 === null
    ? null
    : `https://app.t3.codes/threads/${encodeURIComponent(t3.environmentId)}/${encodeURIComponent(id)}`;

export type MachineState = Machine["state"];

export type MachineKind = Machine["kind"];

/** A time a machine was offline, from when the hub said it was until it said it was back, or null while it still is. */
export type Outage = z.infer<typeof outageSchema>;

export type Snapshot = z.infer<typeof snapshotSchema>;

export type BarState = MachineState | "unknown";

/** A peer known only from Tailscale, not a machine the hub has heard from or linked. */
export const isTailscaleOnly = (machine: Machine) => {
  if (
    machine.tailscale === null ||
    machine.here ||
    machine.apps.length > 0 ||
    machine.settingUp === true
  ) {
    return false;
  }

  return [
    machine.spoke,
    machine.lastHeard,
    machine.host,
    machine.hostPassedOver,
    machine.half,
    machine.daemon,
    machine.workspace,
    machine.devbox,
    machine.chosen,
    machine.installed,
    machine.runs,
    machine.units,
    machine.tunnel,
    machine.vitals,
    machine.t3,
    machine.t3Work,
    machine.otherAgents,
    machine.accounts,
    machine.users,
    machine.rex,
    machine.backup,
    machine.storage,
  ].every((report) => report === null || report === undefined);
};

/**
 * How many machines there are, in all and in each state, and how many `others`: devices known from
 * Tailscale alone, which are no machine of the fleet. Every page that says how many counts here, so
 * no two of them differ.
 */
export const machineCounts = (machines: readonly Machine[]) => {
  const own = machines.filter((machine) => !isTailscaleOnly(machine));
  const offline = own.filter(({ state }) => state === "offline").length;

  return {
    all: own.length,
    online: own.length - offline,
    others: machines.length - own.length,
    offline,
  };
};

/** The machine the hub knows by `name`. The hub tells names apart without their case, so this does too. */
export const machineNamed = <Named extends Machine>(
  machines: readonly Named[],
  name: string
) =>
  machines.find(
    (machine) => machine.name.toLowerCase() === name.toLowerCase()
  ) ?? null;

export type Made = NonNullable<Snapshot["tunnels"]>[number];

/** The hostname in a tunnel's address. */
export const hostnameIn = ({ url }: Made) => url.replace("https://", "");

/**
 * The hostnames that may still answer on the internet and that no machine's page can take down as
 * things are: no machine shows as public there, or the hub has no Cloudflare login.
 */
export const strayTunnels = ({
  cloudflare,
  machines,
  tunnels = [],
}: Pick<Snapshot, "cloudflare" | "machines" | "tunnels">) =>
  tunnels.filter(
    ({ name }) =>
      cloudflare === null ||
      (machineNamed(machines, name)?.tunnel ?? null) === null
  );

const SECOND = 1000;
const MINUTE = 60;
const HOUR = 60;
const TWO_DAYS_IN_HOURS = 48;
const DAY = 24;

export const span = (milliseconds: number) => {
  const seconds = Math.max(0, Math.round(milliseconds / SECOND));

  if (seconds < MINUTE) {
    return `${seconds}s`;
  }

  const minutes = Math.round(seconds / MINUTE);

  if (minutes < HOUR) {
    return `${minutes}m`;
  }

  const hours = Math.round(minutes / HOUR);

  if (hours < TWO_DAYS_IN_HOURS) {
    return `${hours}h`;
  }

  return `${Math.round(hours / DAY)}d`;
};

/**
 * The system a machine runs: what its devboxd read, else what the devbox of its own user did. An
 * older devboxd names Ubuntu alone on a machine with t3os, so there the user's still says t3os.
 */
export const osOf = ({ host, os }: Pick<Machine, "host" | "os">) => {
  const read = host?.os ?? os;

  return read === undefined
    ? undefined
    : { ...read, t3os: read.t3os ?? os?.t3os };
};

export const ago = (iso: string, now: number) =>
  `${span(now - Date.parse(iso))} ago`;

/** When the last backup that worked ended, or null when none has. */
export const workedAt = (backup: Backup) => {
  if (backup.last === "never") {
    return null;
  }

  return backup.last === "ok" ? backup.at : backup.workedAt;
};

export const BAR_COUNT = 48;

const SAMPLE = {
  offline: "0",
  online: "1",
  unknown: " ",
} satisfies Record<BarState, string>;

export const STATES = [
  "online",
  "offline",
] as const satisfies readonly MachineState[];

/** What the page calls each state. Whether T3 Code answers is in the machine's app marks. */
export const STATE_LABEL = {
  offline: "Offline",
  online: "Online",
} satisfies Record<MachineState, string>;

/** Whether a machine says that it takes a tool outside devbox's own list. */
export const takesOthers = ({ chosen }: Pick<Machine, "chosen">) =>
  chosen?.anyTool === true;

const isWithoutT3 = ({ chosen, t3 }: Machine) =>
  chosen !== null && !chosen.apps.includes("t3") && t3 === null;

/**
 * Whether T3 Code answers on a machine: it answered the hub's last check, or its link reaches it.
 * The hub's own `stateOf` reads the same two facts.
 */
export const t3Answers = ({ state, t3 }: Machine) =>
  state === "online" &&
  t3 !== null &&
  (t3.latencyMs !== null || t3.link?.status === "reachable");

const isOnline = (state: BarState) => state === "online";

const wholeMs = (ms: number | null) => (ms === null ? null : Math.round(ms));

/**
 * How long a machine that is online and its hub take to reach each other, in whole milliseconds,
 * as its hub timed it. A hub too old to say gives T3 Code's answer time instead. Null when
 * nothing timed it, and for a machine that is not online.
 */
export const latencyOf = ({ latencyMs, state, t3 }: Machine) => {
  if (!isOnline(state)) {
    return null;
  }

  return wholeMs(latencyMs === undefined ? (t3?.latencyMs ?? null) : latencyMs);
};

/**
 * When a machine was last seen: the later of when the hub last heard from it and when the
 * tailnet last saw it, or null when neither says.
 */
export const lastSeenAt = ({ lastHeard, tailscale }: Machine) => {
  const heard = lastHeard ?? null;
  const seen = tailscale?.lastSeen ?? null;

  if (heard === null || seen === null) {
    return heard ?? seen;
  }

  return Date.parse(seen) > Date.parse(heard) ? seen : heard;
};

/** What the hub knows of T3 Code on a machine, which the page says at two lengths. */
export type T3Status =
  | { kind: "answered"; ms: number; version: string | null }
  | { kind: "link" }
  | { kind: "without" }
  | { kind: "missing" }
  | { kind: "silent" }
  | { kind: "offline" };

export const t3Status = (machine: Machine) => {
  const { state, t3 } = machine;
  const answers = t3Answers(machine);
  const answered = wholeMs(answers ? (t3?.latencyMs ?? null) : null);

  if (answered !== null) {
    return {
      kind: "answered",
      ms: answered,
      version: t3?.version ?? null,
    } satisfies T3Status;
  }

  if (answers) {
    return { kind: "link" } satisfies T3Status;
  }

  if (state !== "online") {
    return { kind: "offline" } satisfies T3Status;
  }

  if (isWithoutT3(machine)) {
    return { kind: "without" } satisfies T3Status;
  }

  return (
    t3 === null ? { kind: "missing" } : { kind: "silent" }
  ) satisfies T3Status;
};

/**
 * How long a machine that is online has been up since it booted, such as `Up 12d`, or null when it
 * is not online or its spoke does not say when it booted.
 */
export const upFor = ({ state, vitals }: Machine, now: number) => {
  const booted = Date.parse(vitals?.bootedAt ?? "");

  return isOnline(state) && Number.isFinite(booted)
    ? `Up ${span(now - booted)}`
    : null;
};

/** How long ago an offline machine was last seen, as `lastSeenAt` has it, such as `10h ago`, or null. */
export const lastSeen = (machine: Machine, now: number) => {
  const seen = lastSeenAt(machine);

  return machine.state === "offline" && seen !== null ? ago(seen, now) : null;
};

export const waiting = (failing: boolean) =>
  failing ? "The hub is not answering." : "Asking the hub for its machines.";

const OS_LABELS = new Map([
  ["freebsd", "FreeBSD"],
  ["linux", "Linux"],
  ["macos", "macOS"],
  ["windows", "Windows"],
]);

const OS_ORDER = ["macos", "windows", "linux", "freebsd"];
const ELSEWHERE = "elsewhere";

const rank = (key: string) => {
  if (key === ELSEWHERE) {
    return OS_ORDER.length + 1;
  }

  const index = OS_ORDER.indexOf(key);

  return index === -1 ? OS_ORDER.length : index;
};

const osKey = (machine: Machine) =>
  machine.tailscale?.os.toLowerCase() ?? ELSEWHERE;

const labelOf = (key: string) =>
  key === ELSEWHERE ? "Elsewhere" : (OS_LABELS.get(key) ?? key);

export const osLabel = (machine: Machine) => labelOf(osKey(machine));

export const groupByOs = (machines: readonly Machine[]) => {
  const groups = new Map<string, Machine[]>();

  for (const machine of machines) {
    const key = osKey(machine);
    groups.set(key, [...(groups.get(key) ?? []), machine]);
  }

  return [...groups.entries()]
    .toSorted(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
    .map(([key, members]) => ({
      key,
      label: labelOf(key),
      machines: members,
    }));
};

const PERCENT = 100;

/** Whether a machine's line of samples holds any state, so the hub has some of its history. */
export const isSampled = (states: string) =>
  states.replaceAll(SAMPLE.unknown, "") !== "";

/** What a chart says in place of its drawing before the hub has a sample of what it charts. */
export const NO_HISTORY =
  "No history yet. The hub's next check starts this chart.";

type Silence = "unsampled" | "untimed" | "offline";

const silenceOf = (
  { latency, sampleSeconds, states }: Snapshot["history"],
  names: readonly string[],
  bar?: number
) => {
  let seen = false;

  for (const name of names) {
    const line = states[name] ?? "";
    const times = latency[name] ?? [];
    const offset = times.length - line.length;

    const [start, end] =
      bar === undefined
        ? [0, line.length]
        : (bucketRanges(line.length, sampleSeconds, BAR_COUNT)[bar] ?? [0, 0]);

    for (let at = start; at < end; at += 1) {
      const sample = line[at] ?? SAMPLE.unknown;

      if (sample === SAMPLE.online && (times[at + offset] ?? null) === null) {
        return "untimed" satisfies Silence;
      }

      seen ||= sample !== SAMPLE.unknown;
    }
  }

  return (seen ? "offline" : "unsampled") satisfies Silence;
};

const LATENCY_NOTE = {
  offline: "Offline for the last 24 hours, so nothing was timed.",
  unsampled: NO_HISTORY,
  untimed:
    "Not timed in the last 24 hours. Its devbox is too old to time the hub, or it is reached only through a T3 Code link.",
} satisfies Record<Silence, string>;

const LATENCY_GAP = {
  offline: "Offline",
  unsampled: "No sample",
  untimed: "Online, but not timed",
} satisfies Record<Silence, string>;

/**
 * What a latency chart over the named machines says when it has no line: before the hub has a
 * sample, that it has no history yet; when a machine was online but nothing timed it, that it has
 * no latency and why; otherwise, that it was offline.
 */
export const latencyNote = (
  history: Snapshot["history"],
  names: readonly string[]
) => LATENCY_NOTE[silenceOf(history, names)];

/** What one bar of a latency chart over the named machines says when it has no answer time. */
export const latencyGap = (
  history: Snapshot["history"],
  names: readonly string[],
  bar: number
) => LATENCY_GAP[silenceOf(history, names, bar)];

const GIBIBYTE = 1024 ** 3;
const TENTHS = 10;
const WHOLE_GB = 10;

/** Bytes of memory in gibibytes, as the page writes them: one decimal under 10, whole from there. */
export const formatGb = (bytes: number) => {
  const gb = Math.max(0, bytes) / GIBIBYTE;
  const rounded = Math.round(gb * TENTHS) / TENTHS;

  return rounded < WHOLE_GB ? rounded.toFixed(1) : String(Math.round(gb));
};

const WARN_PERCENT = 80;
const HIGH_PERCENT = 95;

/** The readings among a machine's vitals. When it booted and how many cores it has are not. */
export type VitalKey = Exclude<keyof Vitals, "bootedAt" | "cores">;

type MeterKey = Exclude<VitalKey, "network">;

/** How worrying a reading is, beside the plain `ok`. */
export type Level = "ok" | "warning" | "high";

/**
 * The page's one rule for a reading, by the percent it shows: 80% and above warns, and 95% and
 * above is high. Load is the one-minute load average for each core, so 100% is all the machine's
 * cores and load is high only past that.
 */
export const levelOf = (key: MeterKey, percent: number) => {
  let level: Level = "ok";

  if (percent >= WARN_PERCENT) {
    level = "warning";
  }

  if (key === "load" ? percent > PERCENT : percent >= HIGH_PERCENT) {
    level = "high";
  }

  return level;
};

/** The rule `levelOf` keeps for a reading, in words. */
export const levelRule = (key: MeterKey) =>
  key === "load"
    ? `Warning from ${WARN_PERCENT}%, high past ${PERCENT}%`
    : `Warning from ${WARN_PERCENT}%, high from ${HIGH_PERCENT}%`;

/** The word that says a level without colour, or null for `ok`. */
export const LEVEL_WORD = {
  high: "high",
  ok: null,
  warning: "warning",
} satisfies Record<Level, string | null>;

type Usage = Vitals["disk"];

const LABELS = {
  cpu: "CPU",
  disk: "Disk",
  load: "Load",
  memory: "Memory",
  network: "Network",
} satisfies Record<VitalKey, string>;

const BYTE_UNITS = ["B", "kB", "MB", "GB", "TB"] as const;
const THOUSAND = 1000;
const WHOLE_RATE = 10;

/**
 * Bytes in the largest unit that keeps the number at 1 or more, in thousands, with one decimal
 * under 10: `0 B`, `57 kB`, `1.2 MB`.
 */
export const formatBytes = (bytes: number) => {
  let value = Math.max(0, bytes);
  let unit = 0;

  while (Math.round(value) >= THOUSAND && unit < BYTE_UNITS.length - 1) {
    value /= THOUSAND;
    unit += 1;
  }

  const rounded = Math.round(value * TENTHS) / TENTHS;

  return `${unit > 0 && rounded < WHOLE_RATE ? rounded.toFixed(1) : String(Math.round(value))} ${BYTE_UNITS[unit]}`;
};

/** Bytes a second as `formatBytes` has them, in thousands as network speeds are counted. */
export const formatRate = (bytesPerSecond: number) =>
  `${formatBytes(bytesPerSecond)}/s`;

/**
 * One sample of a usage series as the page says it: a whole percent, or for network a rate, which
 * the history keeps in whole kilobytes a second.
 */
export const usageText = (key: VitalKey, value: number) =>
  key === "network" ? formatRate(value * THOUSAND) : `${Math.round(value)}%`;

/** A reading as a meter shows it: its fill, its level, the percent, and `size` or the percent as its value. */
export const meter = (key: MeterKey, share: number, size?: string) => {
  const percent = Math.max(0, Math.round(share * PERCENT));

  return {
    key,
    fill: Math.min(PERCENT, percent),
    label: LABELS[key],
    level: levelOf(key, percent),
    percent: `${percent}%`,
    value: size ?? `${percent}%`,
  };
};

/** How much of `usage` is used, from 0 to 1, or 0 when it has no size. */
export const shareOf = ({ total, used }: Usage) =>
  total > 0 ? used / total : 0;

/**
 * How much of a machine's memory or swap is used and how much there is, in GiB: `12 of 32 GiB`. A disk
 * is said in GB, as it is sold, by `usedText`.
 */
export const sizeOf = ({ total, used }: Usage) =>
  `${formatGb(used)} of ${formatGb(total)} GiB`;
