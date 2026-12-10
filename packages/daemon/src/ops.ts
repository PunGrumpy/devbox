import { journalReadOf, restartOf } from "@devbox/machine/fields.ts";
import type { JournalRead, Restart } from "@devbox/machine/fields.ts";
import { Host, TIMED_OUT } from "@devbox/machine/host.ts";
import type { Ran } from "@devbox/machine/host.ts";
import {
  NO_PACKAGE_MANAGER,
  NO_UNATTENDED,
  notRunning,
  RESTART_UNFINISHED,
  UPDATES_RUNNING,
} from "@devbox/machine/signed.ts";
import type { Fields, RootOp } from "@devbox/machine/signed.ts";
import { UPDATES_UNIT } from "@devbox/machine/unit-names.ts";
import { MAX_FRAME_BYTES } from "@devbox/machine/wire.ts";
import { Effect, Option, Result, Semaphore } from "effect";

/**
 * How long devboxd gives systemctl to restart a unit before it answers that the restart did not
 * finish. With `STATE_MS` it stays under the 30 s the hub waits for a restart's answer.
 */
export const RESTART_MS = 25_000;

const STATE_MS = 3000;

/** How long devboxd waits, once it has answered a reboot, before it asks systemd for one. */
export const REBOOT_AFTER_MS = 2000;

const JOURNAL_MS = 15_000;

const START_MS = 15_000;

/** The most characters of one journal line an answer carries. */
export const MAX_LINE_CHARS = 1000;

/**
 * The most bytes a journal read's answer takes inside the frame that carries it, which leaves room
 * in `MAX_FRAME_BYTES` for the frame's id, of up to 200 bytes, and its status.
 */
export const MAX_JOURNAL_BYTES = MAX_FRAME_BYTES - 256;

const RESTART_FAILED = "systemctl could not restart that unit";

const JOURNAL_FAILED = "journalctl could not read that unit's journal";

const UPDATES_FAILED = "systemd-run could not start the security updates";

const UPDATES_UNKNOWN =
  "systemctl did not say whether security updates already run, so devboxd started none";

/** The last lines of a unit's journal, and whether any were left out or shortened to fit. */
export interface Journal {
  readonly unit: string;
  readonly lines: readonly string[];
  readonly cut: boolean;
}

export type Body =
  | { readonly error: string }
  | { readonly restarted: string }
  | { readonly rebooting: true }
  | { readonly started: string }
  | Journal;

/**
 * How an op went: the status and body devboxd answers with, what the action log keeps of it, which
 * is never a journal's text, and what runs once the answer is sent, saying how that went.
 */
export interface Done {
  readonly status: number;
  readonly body: Body;
  readonly said: string;
  readonly after?: Effect.Effect<string, never, Host>;
}

const failed = (status: number, error: string, said = error) =>
  ({ status, said, body: { error } }) satisfies Done;

const firstLine = (ran: Ran) => {
  if (ran.code === TIMED_OUT) {
    return "did not finish in time";
  }

  const [first = ""] = ran.stderr.trim().split("\n");

  return first === "" ? `exit ${ran.code}` : first;
};

const activeState = (unit: string) =>
  Effect.gen(function* () {
    const host = yield* Host;

    const ran = yield* host.run(
      ["systemctl", "show", "--property=ActiveState", "--value", "--", unit],
      { timeoutMs: STATE_MS }
    );

    const state = ran.stdout.trim();

    return ran.code === 0 && /^[a-z-]+$/u.test(state)
      ? Option.some(state)
      : Option.none<string>();
  });

/**
 * How devboxd restarts a unit in each state, and so which states it restarts at all. A unit that
 * runs, or is starting or reloading, gets `try-restart`, which never starts a stopped unit, so one
 * that stops after the state is read stays stopped. A failed unit gets `restart`, the one case that
 * starts a unit: systemd marks a unit failed only once this machine ran it, and a crashed service is
 * what a person most often restarts from the page. Any other state starts nothing, so a hub cannot
 * start a unit such as `systemd-poweroff.service`. That covers a unit systemd does not know, which
 * it says is inactive, and one whose state systemctl did not say in time.
 */
export const RESTART_VERB: ReadonlyMap<string, "try-restart" | "restart"> =
  new Map([
    ["active", "try-restart"],
    ["reloading", "try-restart"],
    ["activating", "try-restart"],
    ["failed", "restart"],
  ]);

const restartUnit = ({ unit }: Restart) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const state = Option.getOrElse(yield* activeState(unit), () => "unknown");
    const verb = RESTART_VERB.get(state);

    if (verb === undefined) {
      return failed(
        409,
        notRunning(unit),
        `started nothing, since ${unit} is ${state}`
      );
    }

    const ran = yield* host.run(["systemctl", verb, "--", unit], {
      timeoutMs: RESTART_MS,
    });

    if (ran.code === TIMED_OUT) {
      return failed(504, RESTART_UNFINISHED);
    }

    return ran.code === 0
      ? ({
          status: 200,
          body: { restarted: unit },
          said: `ran systemctl ${verb} on ${unit}, which was ${state}`,
        } satisfies Done)
      : failed(502, RESTART_FAILED, firstLine(ran));
  });

const reboot = () =>
  Effect.succeed({
    status: 202,
    body: { rebooting: true },
    said: `answered, and asks systemd to reboot in ${REBOOT_AFTER_MS} ms`,
    after: Effect.gen(function* () {
      const host = yield* Host;
      yield* Effect.sleep(REBOOT_AFTER_MS);
      const ran = yield* host.run(["systemctl", "reboot"]);

      return ran.code === 0
        ? "ran systemctl reboot"
        : `systemctl reboot failed: ${firstLine(ran)}`;
    }),
  } satisfies Done);

const updater = Effect.gen(function* () {
  const host = yield* Host;

  if (yield* host.which("apt-get")) {
    return (yield* host.which("unattended-upgrade"))
      ? Result.succeed(["unattended-upgrade"])
      : Result.fail(failed(409, NO_UNATTENDED));
  }

  if (yield* host.which("dnf")) {
    return Result.succeed(["dnf", "-y", "upgrade", "--security"]);
  }

  return Result.fail(failed(409, NO_PACKAGE_MANAGER));
});

const ENDED = new Set(["inactive", "failed"]);

const updating = Semaphore.makeUnsafe(1);

const updates = () =>
  updating.withPermits(1)(
    Effect.gen(function* () {
      const host = yield* Host;
      const state = yield* activeState(UPDATES_UNIT);

      if (Option.isNone(state)) {
        return failed(502, UPDATES_UNKNOWN);
      }

      if (!ENDED.has(state.value)) {
        return failed(409, UPDATES_RUNNING);
      }

      const command = yield* updater;

      if (Result.isFailure(command)) {
        return command.failure;
      }

      const started = yield* host.run(
        [
          "systemd-run",
          `--unit=${UPDATES_UNIT}`,
          "--description=Security updates a devbox hub asked for",
          "--collect",
          "--quiet",
          "--setenv=DEBIAN_FRONTEND=noninteractive",
          "--",
          ...command.success,
        ],
        { timeoutMs: START_MS }
      );

      return started.code === 0
        ? ({
            status: 202,
            body: { started: UPDATES_UNIT },
            said: `started ${command.success.join(" ")} in ${UPDATES_UNIT}`,
          } satisfies Done)
        : failed(502, UPDATES_FAILED, firstLine(started));
    })
  );

const inFrame = (json: string) =>
  new TextEncoder().encode(JSON.stringify(json)).length - 2;

const shortened = (line: string) => line.slice(0, MAX_LINE_CHARS);

/**
 * The newest of `printed`'s lines that fit in `MAX_JOURNAL_BYTES`, each at most `MAX_LINE_CHARS`
 * long, and whether any was left out or shortened. A line costs its bytes as the frame carries
 * them and one for the comma after it, which counts one comma more than there is.
 */
export const journalOf = (unit: string, printed: string) => {
  const all = printed.split("\n");
  const lines = all.at(-1) === "" ? all.slice(0, -1) : all;
  const kept = lines.map(shortened);
  const costs = kept.map((line) => inFrame(JSON.stringify(line)) + 1);
  let bytes = inFrame(JSON.stringify({ unit, lines: [], cut: true }));
  let from = 0;

  for (const cost of costs) {
    bytes += cost;
  }

  while (from < kept.length && bytes > MAX_JOURNAL_BYTES) {
    bytes -= costs[from] ?? 0;
    from += 1;
  }

  return {
    unit,
    lines: kept.slice(from),
    cut: from > 0 || kept.some((line, i) => line !== lines[i]),
  } satisfies Journal;
};

const journal = ({ unit, lines }: JournalRead) =>
  Effect.gen(function* () {
    const host = yield* Host;

    const ran = yield* host.run(
      [
        "journalctl",
        "-u",
        unit,
        "-n",
        String(lines),
        "--no-pager",
        "-o",
        "short-iso",
      ],
      { timeoutMs: JOURNAL_MS }
    );

    if (ran.code !== 0) {
      return failed(502, JOURNAL_FAILED, firstLine(ran));
    }

    const read = journalOf(unit, ran.stdout);

    return {
      status: 200,
      body: read,
      said: `read ${read.lines.length} lines${read.cut ? ", cut to fit" : ""}`,
    } satisfies Done;
  });

const NO_PARAMS: Readonly<Record<string, never>> = {};

const noParams = () => Result.succeed(NO_PARAMS);

interface ParamsOf {
  readonly "restart-unit": Restart;
  readonly reboot: typeof NO_PARAMS;
  readonly updates: typeof NO_PARAMS;
  readonly journal: JournalRead;
}

/**
 * One op a hub may ask for: who it runs as, its parameters from a signed request or why they are
 * refused, and what it runs.
 */
export interface Op<P> {
  /** Every op runs as root. The workspace will add ops that run as its user. */
  readonly as: "root";
  readonly params: (fields: Fields) => Result.Result<P, string>;
  readonly run: (params: P) => Effect.Effect<Done, never, Host>;
}

/** Every op, by name, with its parameters and what it runs. */
export type OpTable = { readonly [K in RootOp]: Op<ParamsOf[K]> };

/**
 * The whole of what a hub may ask devboxd to do. Nothing outside this table runs, and a machine runs
 * only the ops its daemon.json allows. Security updates run in `UPDATES_UNIT`, a unit of their own,
 * so they outlive a restart of devboxd, their output is that unit's journal, and one runs at a time.
 */
export const OPS: OpTable = {
  "restart-unit": { as: "root", params: restartOf, run: restartUnit },
  reboot: { as: "root", params: noParams, run: reboot },
  updates: { as: "root", params: noParams, run: updates },
  journal: { as: "root", params: journalReadOf, run: journal },
};

/** The op `name` with its parameters from `fields`, ready to run, or why they are refused. */
export const opOf = <K extends RootOp>(name: K, fields: Fields) => {
  const op: Op<ParamsOf[K]> = OPS[name];

  return Result.map(op.params(fields), (params) => ({
    params,
    run: op.run(params),
  }));
};
