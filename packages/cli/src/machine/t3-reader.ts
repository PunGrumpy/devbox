import path from "node:path";

import { MOST_THREADS } from "@devbox/daemon/t3-reader.ts";
import type {
  AccountPlace,
  T3Accounts,
  T3Reader,
} from "@devbox/daemon/t3-reader.ts";
import {
  AccountColor,
  accountHome,
  HOME_VARIABLES,
  isAccountDriver,
} from "@devbox/machine/accounts.ts";
import type { AccountDriver } from "@devbox/machine/accounts.ts";
import { absolutePath } from "@devbox/machine/paths.ts";
import { recordedServer } from "@devbox/machine/t3-process.ts";
import { T3Thread } from "@devbox/machine/vitals.ts";
import type { Account, AccountHome, T3Work } from "@devbox/machine/vitals.ts";
import { Effect, FileSystem, Option, Schema } from "effect";
import { SqlClient } from "effect/sql";

import { assertSchema, databaseLayer, Tables } from "../migrate/database.ts";
import type { SchemaRequirement } from "../migrate/database.ts";

const KNOWN = {
  [Tables.projects]: ["project_id", "title", "deleted_at"],
  [Tables.threads]: [
    "thread_id",
    "project_id",
    "title",
    "updated_at",
    "archived_at",
    "deleted_at",
    "active_provider_thread_id",
    "provider_instance_id",
    "payload_json",
  ],
  [Tables.runs]: [
    "thread_id",
    "ordinal",
    "status",
    "requested_at",
    "payload_json",
  ],
  [Tables.runtimeRequests]: ["thread_id", "status"],
  [Tables.turnItems]: ["thread_id", "type", "status", "updated_at"],
  [Tables.nodes]: ["thread_id", "run_id", "kind", "status"],
  [Tables.providerThreads]: ["provider_thread_id", "payload_json"],
} satisfies SchemaRequirement;

const Row = Schema.Struct({
  ...T3Thread.fields,
  pullRequest: Schema.NullOr(
    Schema.fromJsonString(
      Schema.Struct({ number: Schema.Number, state: Schema.String })
    )
  ),
  waiting: Schema.Number,
  running: Schema.Number,
  failed: Schema.Number,
  idle: Schema.Number,
});

const threadsNow = Effect.gen(function* () {
  yield* assertSchema(KNOWN);

  const sql = yield* SqlClient.SqlClient;

  const rows = yield* sql`
    WITH listed AS (
      SELECT t.thread_id, t.title, t.updated_at, t.provider_instance_id,
        t.active_provider_thread_id, p.title AS project,
        CASE WHEN json_valid(t.payload_json) THEN t.payload_json ELSE '{}' END AS payload
      FROM ${sql(Tables.threads)} t
      LEFT JOIN ${sql(Tables.projects)} p ON p.project_id = t.project_id
      WHERE t.deleted_at IS NULL AND t.archived_at IS NULL AND p.deleted_at IS NULL
    ),
    judged AS (
      SELECT t.*, CASE
        WHEN EXISTS (
          SELECT 1 FROM ${sql(Tables.runtimeRequests)} r
          WHERE r.thread_id = t.thread_id AND r.status = 'pending'
        ) OR EXISTS (
          SELECT 1 FROM ${sql(Tables.turnItems)} i
          WHERE i.thread_id = t.thread_id AND i.type = 'secret_request' AND i.status = 'waiting'
        ) OR EXISTS (
          SELECT 1 FROM ${sql(Tables.turnItems)} i
          WHERE i.thread_id = t.thread_id AND i.type = 'link_request' AND i.status = 'waiting'
            AND NOT EXISTS (
              SELECT 1 FROM ${sql(Tables.runs)} later
              WHERE later.thread_id = t.thread_id AND later.status = 'completed'
                AND later.requested_at > i.updated_at
            )
        ) THEN 'waiting'
        WHEN EXISTS (
          SELECT 1 FROM ${sql(Tables.runs)} r
          WHERE r.thread_id = t.thread_id AND (
            r.status IN ('preparing', 'starting', 'running') OR (
              r.status = 'queued' AND CASE WHEN json_valid(r.payload_json)
                THEN json_extract(r.payload_json, '$.queueHeld') END IS NOT 1
            )
          )
        ) OR EXISTS (
          SELECT 1 FROM ${sql(Tables.nodes)} n
          WHERE n.thread_id = t.thread_id AND n.kind = 'root_turn' AND n.run_id IS NULL
            AND n.status IN ('pending', 'starting', 'running', 'waiting')
        ) OR EXISTS (
          SELECT 1 FROM ${sql(Tables.turnItems)} i
          WHERE i.thread_id = t.thread_id AND i.type = 'subagent'
            AND i.status IN ('pending', 'running', 'waiting')
        ) OR EXISTS (
          SELECT 1 FROM ${sql(Tables.providerThreads)} own, json_each(
            CASE WHEN json_valid(own.payload_json) THEN own.payload_json ELSE '{}' END,
            '$.pendingBackgroundTasks'
          ) task
          WHERE own.provider_thread_id = t.active_provider_thread_id AND (
            json_extract(task.value, '$.kind') IN ('subagent', 'background_task')
            OR json_extract(task.value, '$.awaited') = 1
          )
        ) THEN 'running'
        WHEN (
          SELECT r.status FROM ${sql(Tables.runs)} r
          WHERE r.thread_id = t.thread_id AND r.status <> 'queued' AND NOT (
            r.status = 'cancelled' AND CASE WHEN json_valid(r.payload_json)
              THEN json_extract(r.payload_json, '$.startedAt') END IS NULL
          )
          ORDER BY r.ordinal DESC LIMIT 1
        ) = 'failed' THEN 'failed'
        ELSE 'idle'
      END AS status
      FROM listed t
      WHERE json_extract(t.payload, '$.settledOverride') IS NOT 'settled'
        AND json_extract(t.payload, '$.lineage.sideChat') IS NOT 1
    )
    SELECT j.thread_id AS id, j.title, j.project, j.status, j.updated_at AS updatedAt,
      coalesce(json_extract(j.payload, '$.modelSelection.instanceId'), j.provider_instance_id) AS account,
      json_extract(j.payload, '$.modelSelection.model') AS model,
      (
        SELECT json_object(
          'number', json_extract(pr.value, '$.number'),
          'state', coalesce(json_extract(pr.value, '$.snapshot.state'), 'unknown')
        )
        FROM json_each(j.payload, '$.pullRequests') pr
        WHERE json_type(pr.value, '$.number') = 'integer'
        ORDER BY json_extract(pr.value, '$.snapshot.state') IS 'open' DESC,
          json_extract(pr.value, '$.linkedAt') DESC
        LIMIT 1
      ) AS pullRequest,
      CASE json_extract(j.payload, '$.lineage.relationshipToParent')
        WHEN 'subagent' THEN json_extract(j.payload, '$.lineage.parentThreadId')
        ELSE coalesce(
          json_extract(j.payload, '$.launchedFrom.threadId'),
          json_extract(j.payload, '$.delegatedFrom.threadId')
        )
      END AS parent,
      count(*) FILTER (WHERE j.status = 'waiting') OVER () AS waiting,
      count(*) FILTER (WHERE j.status = 'running') OVER () AS running,
      count(*) FILTER (WHERE j.status = 'failed') OVER () AS failed,
      count(*) FILTER (WHERE j.status = 'idle') OVER () AS idle
    FROM judged j
    ORDER BY CASE j.status WHEN 'waiting' THEN 0 WHEN 'running' THEN 1 WHEN 'failed' THEN 2 ELSE 3 END,
      j.updated_at DESC, j.thread_id
    LIMIT ${MOST_THREADS}`;

  const read = yield* Schema.decodeUnknownEffect(Schema.Array(Row))(rows);
  const [first] = read;

  return {
    counts: {
      waiting: first?.waiting ?? 0,
      running: first?.running ?? 0,
      failed: first?.failed ?? 0,
      idle: first?.idle ?? 0,
    },
    threads: read.map(
      ({
        account,
        id,
        model,
        parent,
        project,
        pullRequest,
        status,
        title,
        updatedAt,
      }) =>
        ({
          id,
          title,
          project,
          status,
          account,
          model,
          updatedAt,
          pullRequest,
          parent,
        }) satisfies T3Thread
    ),
  } satisfies T3Work;
});

const unread = (why: "unknown-database" | "unreadable") =>
  Effect.succeed({ threads: [], counts: {}, unread: why } satisfies T3Work);

const work = (baseDir: string) =>
  Effect.gen(function* () {
    const userdata = path.join(baseDir, "userdata");

    const server = yield* recordedServer(
      path.join(userdata, "server-runtime.json")
    );

    if (Option.isNone(server)) {
      return Option.none<T3Work>();
    }

    const file = absolutePath(path.join(userdata, "statev2.sqlite"));

    const read: T3Work = yield* threadsNow.pipe(
      Effect.provide(databaseLayer(file, "read")),
      Effect.catchTags({
        DatabaseNotFound: () => unread("unknown-database"),
        SchemaMismatch: () => unread("unknown-database"),
      }),
      Effect.catch(() => unread("unreadable")),
      Effect.catchDefect(() => unread("unreadable"))
    );

    return Option.some(read);
  });

const Settings = Schema.fromJsonString(
  Schema.Struct({
    providerInstances: Schema.optional(
      Schema.Record(Schema.String, Schema.Unknown)
    ),
  })
);

const Instance = Schema.Struct({
  driver: Schema.String,
  enabled: Schema.optional(Schema.Boolean),
  displayName: Schema.optional(Schema.NullOr(Schema.String)),
  accentColor: Schema.optional(Schema.Unknown),
  config: Schema.optional(Schema.Unknown),
  environment: Schema.optional(Schema.Unknown),
});

type Instance = typeof Instance.Type;

const Homes = Schema.Struct({
  homePath: Schema.optional(Schema.NullOr(Schema.String)),
  shadowHomePath: Schema.optional(Schema.NullOr(Schema.String)),
});

const Variables = Schema.Array(Schema.Struct({ name: Schema.String }));

const variableOf = (driver: string) =>
  isAccountDriver(driver) ? HOME_VARIABLES[driver] : null;

const HOME_OF = {
  account: { home: "account" },
  default: { home: "default" },
  own: {},
} as const satisfies Record<
  AccountHome | "own",
  { readonly home?: AccountHome }
>;

const pathOf = (named: string | null | undefined) => named?.trim() ?? "";

const homeOf = (
  id: string,
  { config = {}, driver, environment = [] }: Instance
) => {
  const homes = Schema.decodeUnknownOption(Homes)(config);
  const variables = Schema.decodeUnknownOption(Variables)(environment);
  const variable = variableOf(driver);

  if (
    variable === null ||
    Option.isNone(homes) ||
    pathOf(homes.value.shadowHomePath) !== ""
  ) {
    return "own";
  }

  const homePath = pathOf(homes.value.homePath);

  if (homePath !== "") {
    return homePath === accountHome(id) ? "account" : "own";
  }

  return Option.exists(
    variables,
    (all) => !all.some(({ name }) => name === variable)
  )
    ? "default"
    : "own";
};

const Text = Schema.optional(Schema.NullOr(Schema.String));

const Checked = Schema.fromJsonString(
  Schema.Struct({
    driver: Schema.String,
    enabled: Schema.optional(Schema.Boolean),
    installed: Schema.optional(Schema.Boolean),
    displayName: Text,
    checkedAt: Text,
    auth: Schema.optional(
      Schema.Struct({ status: Text, type: Text, label: Text })
    ),
    usageLimits: Schema.optional(
      Schema.NullOr(
        Schema.Struct({
          checkedAt: Text,
          windows: Schema.optional(Schema.Array(Schema.Unknown)),
        })
      )
    ),
  })
);

type Checked = typeof Checked.Type;

const Window = Schema.Struct({
  label: Schema.String,
  usedPercent: Schema.Number,
  resetsAt: Text,
});

const signedIn = (status: string | null | undefined) => {
  if (status === "authenticated") {
    return true;
  }

  return status === "unauthenticated" ? false : null;
};

const limitsOf = ({ usageLimits }: Checked) =>
  (usageLimits?.windows ?? []).flatMap((window) =>
    Option.match(Schema.decodeUnknownOption(Window)(window), {
      onNone: () => [],
      onSome: ({ label, resetsAt, usedPercent }) => [
        {
          label,
          usedPercent: Math.max(0, usedPercent),
          resetsAt: resetsAt ?? null,
        },
      ],
    })
  );

const accountOf = (id: string, instance: Instance, checked: Checked | null) => {
  const { accentColor, displayName, driver } = instance;

  const coloured = Option.match(
    Schema.decodeUnknownOption(AccountColor)(accentColor),
    { onNone: () => ({}), onSome: (color) => ({ color }) }
  );

  return {
    id,
    driver,
    name:
      [displayName, checked?.displayName]
        .map((name) => name?.trim() ?? "")
        .find((name) => name !== "") ?? driver,
    ...coloured,
    ...HOME_OF[homeOf(id, instance)],
    plan: checked?.auth?.label ?? checked?.auth?.type ?? null,
    signedIn: signedIn(checked?.auth?.status),
    limits: checked === null ? [] : limitsOf(checked),
    checkedAt: checked?.usageLimits?.checkedAt ?? checked?.checkedAt ?? null,
  } satisfies Account;
};

const NO_NAMES: readonly string[] = [];

const isOn = ({ instance }: { readonly instance: Instance }) =>
  instance.enabled !== false;

interface Kept {
  readonly id: string;
  readonly instance: Instance;
  readonly checked: Checked | null;
}

interface KeptAccounts {
  readonly on: readonly Kept[];
  readonly off: readonly string[];
}

const kept = (baseDir: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const caches = path.join(baseDir, "caches");

    const settings = yield* fs
      .readFileString(path.join(baseDir, "userdata", "settings.json"))
      .pipe(Effect.option);

    const cached = yield* fs
      .readDirectory(caches)
      .pipe(Effect.orElseSucceed(() => NO_NAMES));

    if (Option.isNone(settings) && cached.length === 0) {
      return Option.none<KeptAccounts>();
    }

    const checkedOf = (id: string) =>
      cached.includes(`${id}.json`)
        ? fs
            .readFileString(path.join(caches, `${id}.json`))
            .pipe(
              Effect.flatMap(Schema.decodeUnknownEffect(Checked)),
              Effect.option
            )
        : Effect.succeed(Option.none<Checked>());

    const named = Object.entries(
      Option.getOrUndefined(
        Option.flatMap(settings, Schema.decodeUnknownOption(Settings))
      )?.providerInstances ?? {}
    );

    const instances = named.flatMap(([id, raw]) =>
      Option.match(Schema.decodeUnknownOption(Instance)(raw), {
        onNone: () => [],
        onSome: (instance) => [{ id, instance }],
      })
    );

    const setUp = yield* Effect.forEach(
      instances.filter(isOn),
      ({ id, instance }) =>
        Effect.gen(function* () {
          const checked = Option.filter(
            yield* checkedOf(id),
            ({ driver }) => driver === instance.driver
          );

          return {
            id,
            instance,
            checked: Option.getOrNull(checked),
          } satisfies Kept;
        })
    );

    const inSettings = new Set(named.map(([id]) => id));

    const builtIn = yield* Effect.forEach(
      cached.flatMap((file) => {
        const id = path.basename(file, ".json");

        return file.endsWith(".json") && !inSettings.has(id) ? [id] : [];
      }),
      (id) =>
        Effect.map(checkedOf(id), (found) =>
          Option.match(found, {
            onNone: () => [],
            onSome: (checked) =>
              checked.driver === id &&
              checked.enabled === true &&
              checked.installed === true
                ? [{ id, checked, instance: { driver: id } } satisfies Kept]
                : [],
          })
        )
    );

    return Option.some<KeptAccounts>({
      on: [...setUp, ...builtIn.flat()],
      off: instances.flatMap((each) => (isOn(each) ? [] : [each.id])),
    });
  });

const accounts = (baseDir: string) =>
  Effect.map(
    kept(baseDir),
    Option.map(
      ({ off, on }) =>
        ({
          off,
          on: on.map(({ checked, id, instance }) =>
            accountOf(id, instance, checked)
          ),
        }) satisfies T3Accounts
    )
  );

const Program = Schema.Struct({
  binaryPath: Schema.optional(Schema.NullOr(Schema.String)),
});

const PROGRAMS = {
  claudeAgent: "claude",
  codex: "codex",
} as const satisfies Record<AccountDriver, string>;

const placeOf = ({ id, instance }: Kept) => {
  const { config = {}, driver } = instance;

  if (!isAccountDriver(driver)) {
    return [];
  }

  const homes = Schema.decodeUnknownOption(Homes)(config);
  const program = Schema.decodeUnknownOption(Program)(config);

  return [
    {
      id,
      driver,
      home: homeOf(id, instance),
      dir: pathOf(Option.getOrUndefined(homes)?.homePath) || null,
      program:
        pathOf(Option.getOrUndefined(program)?.binaryPath) || PROGRAMS[driver],
    } satisfies AccountPlace,
  ];
};

const places = (baseDir: string) =>
  Effect.map(
    kept(baseDir),
    Option.match({
      onNone: () => [],
      onSome: ({ on }) => on.flatMap(placeOf),
    })
  );

/** Reads T3 Code's threads from its database and its accounts from its settings, and writes neither. */
export const t3Reader: T3Reader = { work, accounts, places };
