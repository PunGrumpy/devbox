import path from "node:path";

import {
  ALL_INTERFACES,
  BindHost,
  HubUrl,
  machineFile,
  probeHost,
  recordUp,
} from "@devbox/machine/config.ts";
import { Host } from "@devbox/machine/host.ts";
import { Locations } from "@devbox/machine/locations.ts";
import { snapshotFlags } from "@devbox/machine/machines.ts";
import { logNews, Output } from "@devbox/machine/output.ts";
import { exists } from "@devbox/machine/paths.ts";
import {
  hasUnknownField,
  isRootOp,
  moment,
  notDone,
  PublicKey,
  unverifiedRequestOf,
} from "@devbox/machine/signed.ts";
import {
  runSystemctl,
  userManagerAnswers,
  watchStarted,
} from "@devbox/machine/systemd.ts";
import {
  HUB_UNIT,
  SPOKE_UNIT,
  WORKSPACE_UNIT,
} from "@devbox/machine/unit-names.ts";
import {
  installedHere,
  scopeInUse,
  unitFilePath,
} from "@devbox/machine/unit-scope.ts";
import type { Scope } from "@devbox/machine/unit-scope.ts";
import {
  codeRevision,
  workspaceHubFile,
  workspaceStartedFile,
  workspaceUnitFile,
} from "@devbox/machine/workspace-unit.ts";
import {
  AdoptCheck,
  AGENT_PROTOCOL,
  carriedUserFile,
  carriesThisUser,
  FromAgent,
  ToAgent,
  WORKSPACE_SOCKET,
} from "@devbox/machine/workspace.ts";
import { Effect, FileSystem, Option, Queue, Schema } from "effect";
import { Command, Flag } from "effect/cli";
import { constVoid } from "effect/Function";

import { actionsHere, NOT_DONE, refuse } from "./actions.ts";
import type { Action, Reply } from "./actions.ts";
import { storageWatch } from "./clean.ts";
import { hubJoinFile, tradedFile, writeSecret } from "./dial.ts";
import { doctorHere } from "./doctor.ts";
import { flagValue, sameOrigin, withoutHub } from "./leave.ts";
import { halfHere } from "./report.ts";
import type { HalfOptions } from "./report.ts";
import { anyRunning, runsDir } from "./runs.ts";
import { signInsHere } from "./sign-in.ts";
import { devboxHere } from "./spoke.ts";
import type { Readers } from "./spoke.ts";

/** How often the agent sends devboxd its half. */
export const HALF_MS = 60_000;

/**
 * How soon after a half the next one goes when what can be cleared changed. devboxd closes a connection
 * with two halves less than 30 s apart, and one of them may be 10 s late.
 */
export const SOONEST_HALF_MS = 40_000;

/** The longest the agent waits before it dials devboxd again. */
export const MOST_WAIT_MS = 15_000;

const FIRST_WAIT_MS = 1000;

const waitAfter = (attempt: number) =>
  Math.min(MOST_WAIT_MS, FIRST_WAIT_MS * 2 ** attempt);

const HELLO = Schema.encodeSync(FromAgent)({
  kind: "hello",
  protocol: AGENT_PROTOCOL,
});

type Event =
  | { readonly kind: "line"; readonly text: string }
  | { readonly kind: "closed" };

interface Line {
  readonly send: (text: string) => void;
  readonly close: () => void;
}

const connectLines = (socket: string, offer: (event: Event) => void) =>
  Effect.tryPromise(async () => {
    const decoder = new TextDecoder();
    let buffered = "";
    let pending = Buffer.alloc(0);
    let closed = false;

    const flush = (to: Bun.Socket) => {
      if (pending.length > 0) {
        pending = pending.subarray(Math.max(to.write(pending), 0));
      }
    };

    const ended = () => {
      closed = true;
      offer({ kind: "closed" });
    };

    const connection = await Bun.connect({
      unix: socket,
      socket: {
        data: (_, chunk) => {
          buffered += decoder.decode(chunk, { stream: true });
          const lines = buffered.split("\n");
          buffered = lines.pop() ?? "";

          for (const text of lines) {
            offer({ kind: "line", text });
          }
        },
        drain: flush,
        end: (from) => {
          from.end();
          ended();
        },
        close: ended,
        error: ended,
      },
    });

    return {
      send: (text) => {
        if (!closed) {
          pending = Buffer.concat([pending, Buffer.from(`${text}\n`)]);
          flush(connection);
        }
      },
      close: () => {
        connection.end();
      },
    } satisfies Line;
  });

const keepHubKey = (home: string, key: string) =>
  writeSecret(workspaceHubFile(home), `${key}\n`);

const Forwarded = Schema.fromJsonString(Schema.Struct({ id: Schema.String }));

const answered = (id: string, replied: Reply) =>
  Schema.encodeSync(FromAgent)({
    id,
    status: replied.status,
    body: JSON.stringify(replied.body),
  });

const refusalOf = (request: Option.Option<{ readonly do: string }>) => {
  if (Option.isNone(request)) {
    return refuse(400, "the body is not a signed request");
  }

  return isRootOp(request.value.do)
    ? refuse(404, notDone(request.value.do))
    : refuse(400, NOT_DONE);
};

const hubKeyHere = (home: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const kept = yield* fs
      .readFileString(workspaceHubFile(home))
      .pipe(Effect.option);

    let known = Option.flatMap(kept, (text) =>
      Schema.decodeUnknownOption(PublicKey)(text.trim())
    );

    return {
      known: () => Option.getOrUndefined(known),
      learn: (key: string) =>
        Effect.gen(function* () {
          if (!Option.contains(known, key)) {
            known = Option.some(key);
            yield* Effect.ignore(keepHubKey(home, key));
          }
        }),
    };
  });

const answerOf = (
  actions: ReadonlyMap<string, Action>,
  text: string,
  asks: (key: string) => Effect.Effect<void, never, FileSystem.FileSystem>
) =>
  Effect.gen(function* () {
    const read = Schema.decodeUnknownOption(ToAgent)(text);

    if (Option.isNone(read)) {
      return Option.map(Schema.decodeUnknownOption(Forwarded)(text), ({ id }) =>
        answered(
          id,
          refuse(
            400,
            "the workspace agent cannot read the request devboxd forwarded"
          )
        )
      );
    }

    const asked = read.value;
    yield* asks(asked.key);
    const request = unverifiedRequestOf(asked.body);
    const action = Option.flatMapNullishOr(request, (r) => actions.get(r.do));

    const replied =
      Option.isNone(request) || Option.isNone(action)
        ? refusalOf(request)
        : yield* action.value({
            fields: request.value.fields,
            hasMore: hasUnknownField(asked.body),
            key: asked.key,
            via: "socket",
            hubUrl: Option.some(asked.hubUrl),
          });

    return Option.some(answered(asked.id, replied));
  });

/** Why `devbox workspace` stopped, or its `adopt` or `release` changed nothing or stopped partway. */
export class WorkspaceFailed extends Schema.TaggedError<WorkspaceFailed>()(
  "WorkspaceFailed",
  {
    message: Schema.String,
    hint: Schema.optional(Schema.String),
  }
) {}

const isTheUnit = Effect.gen(function* () {
  const host = yield* Host;
  const fs = yield* FileSystem.FileSystem;

  const groups = yield* fs
    .readFileString(path.join(host.rootDir, "proc", "self", "cgroup"))
    .pipe(Effect.orElseSucceed(() => ""));

  return groups.split("\n").some((line) => line.endsWith(`/${WORKSPACE_UNIT}`));
});

const CONNECTED = /^\S+: \S+ \S+ \S+ \S+ 03 +\d+ (?<path>.+)$/u;

const isHeld = (socket: string) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const fs = yield* FileSystem.FileSystem;

    const sockets = yield* fs
      .readFileString(path.join(host.rootDir, "proc", "net", "unix"))
      .pipe(Effect.orElseSucceed(() => ""));

    return sockets
      .split("\n")
      .some((line) => CONNECTED.exec(line)?.groups?.path === socket);
  });

/** What `devbox workspace` runs: the half it reads, and the socket devboxd listens on. */
export interface AgentOptions extends Omit<HalfOptions, "doctor"> {
  readonly socket: string;
}

/**
 * Holds one connection to devboxd for as long as it runs: its hello first, then its half at once
 * and each minute after, or sooner when a look or a clear begins or ends, and an answer to each request
 * devboxd forwards, which keeps going when the connection drops before it is sent. A connection that
 * cannot be made or drops is made again after 1 s, then 2, 4, 8 and at most 15, and after 1 s again once
 * one lasted a minute.
 *
 * devboxd gives its socket to whoever connects last, so one that `WORKSPACE_UNIT` did not start
 * stops with `WorkspaceFailed` when `/proc/net/unix` shows that another holds it. The unit's own
 * never looks: its restart takes the socket over at once, from whoever has it.
 */
export const agent = (options: AgentOptions) =>
  Effect.gen(function* () {
    const answers = yield* Effect.scope;
    const doctor = yield* doctorHere;

    const all = yield* actionsHere({
      cleanReader: options.cleanReader,
      skillsReader: options.skillsReader,
      home: options.home,
      who: "workspace",
      untrust: constVoid,
    });

    const hubKey = yield* hubKeyHere(options.home);

    const { signIn, t3ReaderFor } = yield* signInsHere({
      home: options.home,
      who: "workspace",
      t3Reader: options.t3Reader,
    });

    const actions: ReadonlyMap<string, Action> = new Map([
      ...[...all].filter(([name]) => name !== "leave"),
      ["sign-in", signIn],
    ]);

    const say = yield* logNews;
    const t3Reader = t3ReaderFor(hubKey.known);

    const sendHalf = (line: Line) =>
      Effect.flatMap(halfHere({ ...options, doctor, t3Reader }), (half) =>
        Option.match(half, {
          onNone: () =>
            say(
              "workspace: the half is longer than devboxd takes even without its runs, so it sent none"
            ),
          onSome: (text) =>
            Effect.sync(() => {
              line.send(text);
            }),
        })
      );

    const session = Effect.gen(function* () {
      const events = yield* Queue.unbounded<Event>();

      const line = yield* Effect.acquireRelease(
        connectLines(options.socket, (event) => {
          Queue.offerUnsafe(events, event);
        }),
        (opened) => Effect.sync(opened.close)
      );

      const openedAt = (yield* moment).steady;
      line.send(HELLO);
      yield* say(`workspace: connected to devboxd at ${options.socket}`);

      const { changed, told } = yield* storageWatch(
        options.cleanReader,
        options.home,
        SOONEST_HALF_MS
      );

      yield* Effect.forkScoped(
        Effect.forever(
          told.pipe(
            Effect.andThen(sendHalf(line)),
            Effect.andThen(Effect.raceFirst(Effect.sleep(HALF_MS), changed))
          )
        )
      );

      for (;;) {
        const event = yield* Queue.take(events);

        if (event.kind === "closed") {
          return (yield* moment).steady - openedAt;
        }

        yield* answerOf(actions, event.text, hubKey.learn).pipe(
          Effect.flatMap((text) =>
            Effect.sync(() => {
              Option.map(text, line.send);
            })
          ),
          Effect.forkIn(answers)
        );
      }
    }).pipe(Effect.scoped, Effect.option);

    const byUnit = yield* isTheUnit;
    let attempt = 0;

    return yield* Effect.forever(
      Effect.gen(function* () {
        if (!byUnit && (yield* isHeld(options.socket))) {
          return yield* new WorkspaceFailed({
            message: `another workspace agent holds devboxd's socket at ${options.socket}, so this one leaves it alone`,
            hint: `${WORKSPACE_UNIT} runs the agent here, and it needs no second one`,
          });
        }

        const lasted = yield* session;

        if (Option.exists(lasted, (ms) => ms >= HALF_MS)) {
          attempt = 0;
        }

        yield* say(
          Option.isSome(lasted)
            ? `workspace: lost devboxd at ${options.socket}, dialing again`
            : `workspace: cannot reach devboxd at ${options.socket}, dialing again`
        );
        yield* Effect.sleep(waitAfter(attempt));
        attempt += 1;
      })
    );
  }).pipe(Effect.scoped);

const Recorded = Schema.fromJsonString(
  Schema.Struct({
    data: Schema.String,
    baseDir: Schema.String,
    port: Schema.Number,
    t3: Schema.String,
    host: Schema.optional(Schema.String),
    up: Schema.optional(Schema.Array(Schema.String)),
  })
);

type Recorded = typeof Recorded.Type;

const recordHere = (home: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const text = yield* fs
      .readFileString(machineFile(home))
      .pipe(Effect.option);

    return Option.flatMap(text, Schema.decodeUnknownOption(Recorded));
  });

const boundTo = (recorded: Recorded) =>
  probeHost(recorded.host ?? ALL_INTERFACES);

const isLoopback = (address: string) =>
  address === "localhost" || address === "::1" || address.startsWith("127.");

const valuesOf = (up: readonly string[], flag: string) =>
  up.flatMap((_, i) => {
    const found = flagValue(up, flag, i);

    return found === undefined ? [] : [found.value];
  });

interface Spoke {
  readonly hubUrl: string | undefined;
  readonly trust: readonly string[];
  readonly host: string;
  readonly hubHere: boolean;
}

const spokeOf = (recorded: Recorded, hubUnit: boolean) => {
  const up = recorded.up ?? [];

  return up.includes("--spoke")
    ? Option.some<Spoke>({
        hubUrl: valuesOf(up, "--hub-url")[0],
        trust: valuesOf(up, "--trust"),
        host: boundTo(recorded),
        hubHere: hubUnit || up.includes("--hub"),
      })
    : Option.none<Spoke>();
};

const whySpokeStays = (spoke: Spoke, hub: string, trust: readonly string[]) => {
  if (spoke.hubUrl === undefined) {
    return Option.some(
      "the spoke here answers a hub on a machine, which reads it over HTTP"
    );
  }

  if (spoke.hubHere) {
    return Option.some(
      "a hub runs on this machine, and reads the spoke here over loopback"
    );
  }

  if (!sameOrigin(spoke.hubUrl, hub)) {
    return Option.some(
      `the spoke here reports to the hub at ${spoke.hubUrl}, not ${hub}`
    );
  }

  if (!isLoopback(spoke.host)) {
    return Option.some(
      `the spoke here listens on ${spoke.host}, where a hub on another machine reads it over HTTP`
    );
  }

  const other = spoke.trust.find((key) => !trust.includes(key));

  return other === undefined
    ? Option.none<string>()
    : Option.some(
        `the spoke here trusts the hub key ${other}, which --trust does not name`
      );
};

const SCOPES = ["user", "system"] as const;

const unitAnywhere = (unit: string) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const { home } = yield* Locations;

    const found = yield* Effect.forEach(SCOPES, (scope) =>
      exists(unitFilePath(scope, unit, { etc: host.etc, home }))
    );

    return found.includes(true);
  });

const sudoAnswers = Effect.flatMap(Host, (host) =>
  Effect.map(host.run(["sudo", "-n", "true"]), (ran) => ran.code === 0)
);

const scopeHere = (baseDir: string) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const { home } = yield* Locations;

    const inUse = scopeInUse(
      yield* installedHere({ etc: host.etc, home }, baseDir)
    );

    if (Option.isSome(inUse)) {
      return inUse.value;
    }

    const scope: Scope =
      host.systemd && (yield* sudoAnswers) ? "system" : "user";

    return scope;
  });

const unitsWritable = (scope: Scope) =>
  Effect.gen(function* () {
    const host = yield* Host;

    if (scope === "user") {
      return yield* userManagerAnswers();
    }

    return host.systemd && (yield* sudoAnswers);
  });

const CANNOT_WRITE: Record<Scope, WorkspaceFailed> = {
  user: new WorkspaceFailed({
    message:
      "this user's systemd manager does not answer, so devbox cannot write the workspace agent's user unit",
    hint: "turn lingering on for this user with loginctl enable-linger, then run this again",
  }),
  system: new WorkspaceFailed({
    message:
      "devbox runs this machine's units as system units, and this user has lost the passwordless sudo they need",
    hint: "give this user passwordless sudo again, then run this again",
  }),
};

const RUNNING = new WorkspaceFailed({
  message: "a run the spoke started is still going",
  hint: "run this again when the run ends",
});

const UNRECORDED = new WorkspaceFailed({
  message: `devboxd cannot take this machine over: ${SPOKE_UNIT} is here, and devbox up's record does not say which hub it answers`,
  hint: "run devbox up as this user, then run this again",
});

const gate = (hub: string, trust: readonly string[]) =>
  Effect.gen(function* () {
    const { home } = yield* Locations;
    const recorded = yield* recordHere(home);

    const scope = yield* scopeHere(
      Option.match(recorded, {
        onNone: () => home,
        onSome: (r) => r.baseDir,
      })
    );

    if (!(yield* unitsWritable(scope))) {
      return yield* CANNOT_WRITE[scope];
    }

    const data = Option.match(recorded, {
      onNone: () => home,
      onSome: (r) => r.data,
    });

    if (yield* anyRunning(runsDir(data))) {
      return yield* RUNNING;
    }

    const hubUnit = yield* unitAnywhere(HUB_UNIT);
    const spoke = Option.flatMap(recorded, (r) => spokeOf(r, hubUnit));

    if (Option.isNone(spoke) && (yield* unitAnywhere(SPOKE_UNIT))) {
      return yield* UNRECORDED;
    }

    const stays = Option.flatMap(spoke, (s) => whySpokeStays(s, hub, trust));

    if (Option.isSome(stays)) {
      return yield* new WorkspaceFailed({
        message: `devboxd cannot take this machine over: ${stays.value}`,
        hint: "run devbox up so the spoke answers this hub alone, or with no --spoke, then run this again",
      });
    }

    return {
      recorded,
      scope,
      spoke: Option.isSome(spoke),
      tookHub: Option.exists(spoke, (s) => s.trust.length > 0),
    };
  });

/**
 * Fails with what `devboxd enroll --workspace` would refuse this machine for, so that nobody is
 * asked for root, and nothing is written, on the way to a no.
 */
export const mayTakeOver = (hub: string, trust: readonly string[]) =>
  Effect.asVoid(gate(hub, trust));

const carriesMe = Effect.gen(function* () {
  const host = yield* Host;

  if (yield* carriesThisUser) {
    return;
  }

  return yield* new WorkspaceFailed({
    message: `devboxd does not carry this user: ${carriedUserFile(host.etc)} does not name ${host.user}`,
    hint: `devboxd enroll --workspace ${host.user}, run as root, runs this once devboxd carries this user`,
  });
});

const systemctlMust = (scope: Scope, args: readonly string[]) =>
  Effect.flatMap(runSystemctl(scope, args), (ran) =>
    ran.code === 0
      ? Effect.void
      : Effect.fail(
          new WorkspaceFailed({
            message: `systemctl ${args.join(" ")} exited with ${ran.code}`,
            hint: ran.stderr.trim() || undefined,
          })
        )
  );

const writeUnit = (scope: Scope, file: string, text: string) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const fs = yield* FileSystem.FileSystem;

    if (scope === "system") {
      const ran = yield* host.run(["sudo", "-n", "tee", file], { stdin: text });

      return ran.code === 0
        ? undefined
        : yield* new WorkspaceFailed({ message: `cannot write ${file}` });
    }

    yield* fs.makeDirectory(path.dirname(file), { recursive: true });
    yield* fs.writeFileString(file, text);
  }).pipe(
    Effect.catchTag("PlatformError", () =>
      Effect.fail(new WorkspaceFailed({ message: `cannot write ${file}` }))
    )
  );

const stopUnit = (scope: Scope, unit: string) =>
  systemctlMust(scope, ["disable", "--now", unit]);

const deleteUnitFile = (scope: Scope, file: string) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const fs = yield* FileSystem.FileSystem;
    const failed = new WorkspaceFailed({ message: `cannot delete ${file}` });

    if (scope === "system") {
      const ran = yield* host.run(["sudo", "-n", "rm", "-f", file]);

      if (ran.code !== 0) {
        return yield* failed;
      }
    } else {
      yield* fs
        .remove(file, { force: true })
        .pipe(Effect.mapError(() => failed));
    }

    yield* systemctlMust(scope, ["daemon-reload"]);
  });

const startAgent = (scope: Scope, recorded: Recorded) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;
    const { home } = yield* Locations;
    const file = unitFilePath(scope, WORKSPACE_UNIT, { etc: host.etc, home });

    const text = workspaceUnitFile(scope, {
      user: host.user,
      self: host.self,
      data: recorded.data,
      t3: recorded.t3,
      t3Port: recorded.port,
      t3Host: boundTo(recorded),
      revision: yield* codeRevision,
    });

    const before = yield* fs.readFileString(file).pipe(Effect.option);

    const started = yield* fs
      .readFileString(workspaceStartedFile(home))
      .pipe(Effect.option);

    const state = yield* runSystemctl(scope, ["is-active", WORKSPACE_UNIT]);

    const runsThis =
      Option.getOrUndefined(before) === text &&
      Option.getOrUndefined(started) === text &&
      state.stdout.trim() === "active";

    if (Option.getOrUndefined(before) !== text) {
      yield* writeUnit(scope, file, text);
    }

    if (!runsThis) {
      yield* systemctlMust(scope, ["daemon-reload"]);
    }

    yield* systemctlMust(scope, ["enable", WORKSPACE_UNIT]);

    if (!runsThis) {
      yield* systemctlMust(scope, ["restart", WORKSPACE_UNIT]);
    }

    const watched = yield* watchStarted(
      scope,
      WORKSPACE_UNIT,
      3,
      Effect.succeed(false)
    );

    if (watched._tag === "Down") {
      return yield* new WorkspaceFailed({
        message: `${WORKSPACE_UNIT} did not stay running, and is ${watched.state}`,
        hint: `read why with journalctl${scope === "user" ? " --user" : ""} -u ${WORKSPACE_UNIT}`,
      });
    }

    yield* fs.writeFileString(workspaceStartedFile(home), text).pipe(
      Effect.mapError(
        () =>
          new WorkspaceFailed({
            message: `cannot record that ${WORKSPACE_UNIT} runs its unit file`,
          })
      )
    );
    yield* out.log(`workspace: ${WORKSPACE_UNIT} runs`);
  });

const retireSpoke = (
  recorded: Recorded,
  hub: string,
  trust: readonly string[]
) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;
    const { home } = yield* Locations;
    const where = { etc: host.etc, home };

    const spokes = yield* Effect.filter(SCOPES, (scope) =>
      exists(unitFilePath(scope, SPOKE_UNIT, where))
    );

    for (const scope of spokes) {
      yield* stopUnit(scope, SPOKE_UNIT);
    }

    if (yield* anyRunning(runsDir(recorded.data))) {
      return yield* RUNNING;
    }

    yield* fs.remove(hubJoinFile(home), { force: true }).pipe(
      Effect.andThen(fs.remove(tradedFile(hubJoinFile(home)), { force: true })),
      Effect.mapError(
        () =>
          new WorkspaceFailed({
            message: "cannot delete the spoke's join token",
          })
      )
    );

    for (const scope of spokes) {
      yield* deleteUnitFile(scope, unitFilePath(scope, SPOKE_UNIT, where));
      yield* out.log(`workspace: removed ${SPOKE_UNIT}`);
    }

    const up = recorded.up ?? [];
    let kept = up;

    for (const key of trust) {
      kept = withoutHub(kept, { key, hubUrl: Option.some(hub) });
    }

    if (kept.length !== up.length) {
      yield* recordUp(home, kept).pipe(
        Effect.mapError(
          () =>
            new WorkspaceFailed({
              message: "cannot change what devbox up recorded",
            })
        )
      );
      yield* out.log(
        "workspace: devbox up records this machine's flags without --spoke, --trust and --hub-url now"
      );
    }
  });

const adopt = Command.make(
  "adopt",
  {
    check: Flag.Boolean("check").pipe(
      Flag.withDescription(
        "change nothing: print the protocol this devbox speaks, whether its spoke took requests from the hub, whether it has a spoke, and whether devbox up recorded this machine, as one JSON line, or refuse"
      ),
      Flag.withDefault(false)
    ),
    hub: Flag.String("hub").pipe(
      Flag.withDescription("the hub devboxd reports to"),
      Flag.withSchema(HubUrl),
      Flag.map((url) => url.replace(/\/$/u, ""))
    ),
    trust: Flag.String("trust").pipe(
      Flag.withDescription("a hub key devboxd trusts (repeatable)"),
      Flag.withSchema(PublicKey),
      Flag.atLeast(1)
    ),
  },
  ({ check, hub, trust }) =>
    Effect.gen(function* () {
      const out = yield* Output;
      const gated = yield* gate(hub, trust);

      if (check) {
        yield* out.stdout(
          `${Schema.encodeSync(Schema.fromJsonString(AdoptCheck))({
            protocol: AGENT_PROTOCOL,
            spokeTookHub: gated.tookHub,
            spoke: gated.spoke,
            recorded: Option.isSome(gated.recorded),
          })}\n`
        );

        return;
      }

      yield* carriesMe;

      if (Option.isNone(gated.recorded)) {
        return yield* new WorkspaceFailed({
          message: "devbox up has not recorded how it set this machine up",
          hint: "run devbox up as this user first, then run this again",
        });
      }

      const [key, ...others] = trust;

      if (key !== undefined && others.length === 0) {
        yield* Effect.ignore(keepHubKey((yield* Locations).home, key));
      }

      yield* startAgent(gated.scope, gated.recorded.value);
      yield* retireSpoke(gated.recorded.value, hub, trust);
    })
).pipe(
  Command.withDescription(
    "Hand this user's side of the machine to devboxd: start the workspace agent, then stop and delete the spoke and forget its hub, refusing while a run goes or while another hub may reach the spoke"
  )
);

const USER_LINE = /^User=(?<user>.+)$/mu;

const runsAsAnother = (unit: string, user: string) => {
  const named = USER_LINE.exec(unit)?.groups?.user;

  return named !== undefined && named.trim() !== user;
};

const release = Command.make("release", {}, () =>
  Effect.gen(function* () {
    const host = yield* Host;
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;
    const { home } = yield* Locations;
    let removed = false;

    for (const scope of SCOPES) {
      const file = unitFilePath(scope, WORKSPACE_UNIT, { etc: host.etc, home });

      const unit = yield* fs.readFileString(file).pipe(Effect.option);

      if (Option.exists(unit, (text) => runsAsAnother(text, host.user))) {
        return yield* new WorkspaceFailed({
          message: `${file} runs the agent of another user, so this leaves it as it is. Run devbox workspace release as that user`,
        });
      }

      if (Option.isSome(unit)) {
        yield* stopUnit(scope, WORKSPACE_UNIT);
        yield* deleteUnitFile(scope, file);
        removed = true;
      }
    }

    yield* fs
      .remove(workspaceHubFile(home), { force: true })
      .pipe(Effect.ignore);

    yield* fs.remove(workspaceStartedFile(home), { force: true }).pipe(
      Effect.mapError(
        () =>
          new WorkspaceFailed({
            message: `cannot delete ${workspaceStartedFile(home)}`,
          })
      )
    );

    yield* out.log(
      removed
        ? `workspace: stopped and removed ${WORKSPACE_UNIT}`
        : `workspace: there is no ${WORKSPACE_UNIT} here`
    );
  })
).pipe(
  Command.withDescription(
    "Stop and remove the workspace agent's unit, to undo adopt once devboxd is gone"
  )
);

/** `devbox workspace`, which reports `version` as the devbox it runs. */
export const workspace = (version: string, readers: Readers) =>
  Command.make(
    "workspace",
    {
      t3: snapshotFlags.t3,
      t3Port: snapshotFlags.t3Port,
      t3Host: Flag.String("t3-host").pipe(
        Flag.withDescription(
          "address T3 Code answers on here (default 127.0.0.1)"
        ),
        Flag.withSchema(BindHost),
        Flag.withDefault("127.0.0.1")
      ),
      socket: Flag.String("socket").pipe(
        Flag.withDescription(
          `the socket devboxd takes the workspace on (default ${WORKSPACE_SOCKET})`
        ),
        Flag.withDefault(WORKSPACE_SOCKET)
      ),
    },
    ({ t3, t3Port, t3Host, socket }) =>
      Effect.gen(function* () {
        const { home } = yield* Locations;
        const devbox = yield* devboxHere(version);

        return yield* agent({
          socket,
          home,
          devbox,
          t3,
          t3Port,
          t3Host,
          ...readers,
        });
      })
  ).pipe(
    Command.withDescription(
      "Answer devboxd for this user: send it what only this user can read each minute, and take the requests it forwards from a hub it verified"
    ),
    Command.withSubcommands([adopt, release])
  );
