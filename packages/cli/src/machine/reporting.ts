import path from "node:path";

import { hubConnectedIn } from "@devbox/daemon/agent-socket.ts";
import {
  hubJoinFile,
  readToken,
  sha256,
  tradedFile,
  tradeOf,
  writeSecret,
} from "@devbox/daemon/dial.ts";
import { sameOrigin } from "@devbox/daemon/leave.ts";
import { mayTakeOver } from "@devbox/daemon/workspace.ts";
import type { MachineConfig, UpFlags } from "@devbox/machine/config.ts";
import { LocalUser } from "@devbox/machine/daemon-config.ts";
import { UsageError } from "@devbox/machine/errors.ts";
import { checkoutOf, Host } from "@devbox/machine/host.ts";
import { Output } from "@devbox/machine/output.ts";
import { exists } from "@devbox/machine/paths.ts";
import { WORKSPACE_ENTRY } from "@devbox/machine/signed.ts";
import {
  carriedUserFile,
  WORKSPACE_SOCKET,
} from "@devbox/machine/workspace.ts";
import { Effect, FileSystem, Option, Schema } from "effect";

import type { AskedFlags } from "./last-flags.ts";

const JOIN_VARIABLE = "DEVBOX_JOIN";

const AS_A_USER =
  "make a user with `adduser dev && adduser dev sudo`, sign in as dev, and run the same command there";

const LEAVE_OUT_ROOT = "run this again without --root";

const CANNOT = {
  "no-hub": {
    message:
      "devboxd reports to a hub on Cloudflare alone, and this run names none",
    hint: "name the hub with --spoke --hub-url and --trust, as the command on its page does",
  },
  "not-linux": {
    message: "devboxd runs on Linux alone",
    hint: LEAVE_OUT_ROOT,
  },
  "no-systemd": {
    message: "devboxd needs systemd, and it does not run here",
    hint: LEAVE_OUT_ROOT,
  },
  arch: {
    message: "devboxd is built for x86_64 and aarch64 alone",
    hint: LEAVE_OUT_ROOT,
  },
  "is-root": {
    message:
      "this is root, and the user devboxd carries is one who is not, since T3 Code and every agent run as them",
    hint: AS_A_USER,
  },
  "user-name": {
    message:
      "devboxd carries a user whose name has only a-z, 0-9, _ and - in it, and this one's has more",
    hint: "run this again without --root, or as another user",
  },
  taken: {
    message: "devboxd carries another user of this machine, and carries one",
    hint: LEAVE_OUT_ROOT,
  },
  "no-key": {
    message:
      "devboxd takes requests from a hub whose key it trusts, and this run names none",
    hint: "name the key with --trust, as the command on the hub's page does",
  },
  "no-checkout": {
    message:
      "this devbox does not run from a checkout, so it has no daemon.sh to install devboxd with",
    hint: "install devbox with install.sh, then run this again",
  },
  "no-code": {
    message:
      "devboxd joins the hub with a one-time code, and this run has none that is not spent",
    hint: `make a code for this machine on the hub's page, and give it in ${JOIN_VARIABLE}`,
  },
  "no-sudo": {
    message:
      "only root installs devboxd, and sudo is not here, or needs a password and has no terminal to ask on",
    hint: "run this again on a terminal, as a user who may use sudo",
  },
} as const;

type Cannot = keyof typeof CANNOT;

/**
 * Why a machine reports by its spoke, which sees and does what its user may, and not by devboxd:
 * `--no-root` asked for it, the person said no, the machine was set up so and nobody was there to
 * ask, devboxd would not take it over as it is, or root cannot be here.
 */
export type Why = "asked" | "declined" | "held" | "kept" | Cannot;

const Wanted = Schema.Struct({
  codeSha256: Schema.String,
  hub: Schema.String,
  trust: Schema.Array(Schema.String),
  name: Schema.String,
  ops: Schema.String,
});

type Wanted = typeof Wanted.Type;

const AskedOfRoot = Schema.fromJsonString(
  Schema.Struct({ wanted: Wanted, done: Schema.Boolean })
);

type AskedOfRoot = typeof AskedOfRoot.Type;

/**
 * How this machine reports to its hub. `carried` is a machine whose devboxd carries this user
 * already, where there is nothing to do.
 */
export type Reporting =
  | { readonly kind: "carried" }
  | {
      readonly kind: "root";
      readonly ask: "sudo" | "password";
      readonly wanted: Wanted;
      readonly code: string;
    }
  | { readonly kind: "user"; readonly why: Why };

/** Why devboxd is not installed as root here, before anything changed or after it began. */
export class RootFailed extends Schema.TaggedError<RootFailed>()("RootFailed", {
  message: Schema.String,
  hint: Schema.optional(Schema.String),
}) {}

const isOnSpoke = (up: readonly string[]) => up.includes("--spoke");

const hubHearsDevboxd = Effect.gen(function* () {
  const host = yield* Host;
  const runtime = path.join(host.rootDir, path.dirname(WORKSPACE_SOCKET));

  return yield* exists(hubConnectedIn(runtime));
});

const askedFile = (home: string) =>
  path.join(home, ".config", "devbox", "devboxd-asked");

/** What a run with this very join code asked root for, which `devbox up` records nowhere else. */
export const askedOfRoot = (home: string, join: Option.Option<string>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const text = yield* fs.readFileString(askedFile(home)).pipe(Effect.option);

    return Option.filter(
      Option.flatMap(text, Schema.decodeUnknownOption(AskedOfRoot)),
      ({ wanted }) =>
        Option.exists(join, (code) => sha256(code) === wanted.codeSha256)
    );
  });

/**
 * `flags` with the hub the run before named with the same code. A machine devboxd carries records
 * no hub, so a command that left it to the record, and was cut off, still finishes.
 */
export const forTheSameHub = (
  flags: UpFlags,
  before: Option.Option<AskedOfRoot>
) =>
  Option.match(before, {
    onNone: () => flags,
    onSome: ({ wanted }) =>
      ({
        ...flags,
        spoke: true,
        hubUrl: Option.orElse(flags.hubUrl, () => Option.some(wanted.hub)),
        trust: [...new Set([...wanted.trust, ...flags.trust])],
      }) satisfies UpFlags,
  });

const whyNotHere = (asked: Run["asked"]) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const fs = yield* FileSystem.FileSystem;
    const checkout = checkoutOf(host.self);

    const carried = yield* fs
      .readFileString(carriedUserFile(host.etc))
      .pipe(Effect.option);

    const scriptIsHere = Option.isSome(checkout)
      ? yield* exists(path.join(checkout.value, "daemon.sh"))
      : false;

    const checks: readonly (readonly [Cannot, boolean])[] = [
      ["no-hub", Option.isNone(asked.hubUrl)],
      ["not-linux", host.platform !== "linux"],
      ["no-systemd", !host.systemd],
      ["arch", host.arch !== "x64" && host.arch !== "arm64"],
      ["is-root", host.uid === 0],
      ["user-name", !Schema.is(LocalUser)(host.user)],
      ["taken", Option.exists(carried, (text) => text.trim() !== host.user)],
      ["no-key", asked.trust.length === 0],
      ["no-checkout", !scriptIsHere],
    ];

    return Option.map(
      Option.fromUndefinedOr(checks.find(([, isSo]) => isSo)),
      ([why]) => why
    );
  });

const sudoAsks = Effect.gen(function* () {
  const host = yield* Host;
  const out = yield* Output;

  if (!(yield* host.which("sudo"))) {
    return Option.none<"sudo" | "password">();
  }

  if ((yield* host.run(["sudo", "-n", "true"])).code === 0) {
    return Option.some<"sudo" | "password">("sudo");
  }

  return out.interactive
    ? Option.some<"sudo" | "password">("password")
    : Option.none<"sudo" | "password">();
});

const sameWanted = Schema.toEquivalence(Wanted);

const mayInstall = (
  { hub, ops }: Wanted,
  ask: "sudo" | "password",
  asks: boolean
) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const out = yield* Output;

    yield* out.note(
      `devboxd runs as root here, so that ${hub} sees this machine's services, ports and updates. T3 Code and the agents run as ${host.user}, not as root`
    );
    yield* out.line(
      `  It writes /usr/local/bin/devboxd, /etc/devbox, /var/lib/devbox, /var/log/devbox and devboxd.service. The hub may ask it for: ${ops}`
    );

    if (!asks) {
      return true;
    }

    if (!out.interactive) {
      yield* out.log(
        "no terminal to ask on, and sudo needs no password, so this run installs it. --no-root leaves it out"
      );

      return true;
    }

    return yield* out.confirm(
      ask === "password"
        ? "Install devboxd as root? sudo then asks for your password"
        : "Install devboxd as root?",
      "yes"
    );
  });

interface Run {
  readonly home: string;
  readonly given: Pick<AskedFlags, "join" | "ops" | "root">;
  /** What this run sets up, with the spoke it has without devboxd. */
  readonly asked: Pick<MachineConfig, "hubUrl" | "name" | "trust">;
  readonly before: Option.Option<AskedOfRoot>;
  /** The flags of the last run, none on a machine that is not set up. */
  readonly up: readonly string[];
  readonly carried: boolean;
  readonly byHub: boolean;
}

const joiningOf = ({ asked, before, given, home }: Run) =>
  Effect.gen(function* () {
    if (Option.isNone(asked.hubUrl) || Option.isNone(given.join)) {
      return Option.none<{ code: string; wanted: Wanted }>();
    }

    const hub = asked.hubUrl.value;
    const code = given.join.value;
    const codeSha256 = sha256(code);
    const file = hubJoinFile(home);
    const { traded } = yield* tradeOf(tradedFile(file), yield* readToken(file));

    const isSpent = Option.exists(
      traded,
      (record) =>
        sameOrigin(record.hub, hub) && record.codeSha256 === codeSha256
    );

    const ops = Option.orElse(given.ops, () =>
      Option.map(before, ({ wanted }) => wanted.ops)
    );

    return isSpent
      ? Option.none<{ code: string; wanted: Wanted }>()
      : Option.some({
          code,
          wanted: {
            hub,
            codeSha256,
            trust: asked.trust,
            name: asked.name,
            ops: Option.getOrElse(ops, () => WORKSPACE_ENTRY),
          } satisfies Wanted,
        });
  });

interface Reason {
  readonly message: string;
  readonly hint?: string | undefined;
}

const refusalOf = (
  { hint, message }: Reason,
  { carried, must }: { readonly carried: boolean; readonly must: boolean }
) => {
  if (carried) {
    const instead = `leave out --join and ${JOIN_VARIABLE}`;

    return Option.some(
      new RootFailed({
        message: `devboxd carries this machine, so only root can spend this join code, and ${message}. Nothing changed`,
        hint:
          hint === undefined || hint === LEAVE_OUT_ROOT
            ? instead
            : `${hint}, or ${instead}`,
      })
    );
  }

  return must
    ? Option.some(
        new RootFailed({ hint, message: `${message}. Nothing changed` })
      )
    : Option.none<RootFailed>();
};

const warnOnTheSpoke = (why: Why, { message }: Reason) =>
  Effect.gen(function* () {
    const out = yield* Output;

    if (why === "held") {
      yield* out.warn(message);
    }

    if (why === "is-root") {
      yield* out.warn(
        `this is root, so T3 Code and every agent would run as root. To run them as a user, stop this now, ${AS_A_USER}`
      );
    }
  });

const heldBack = ({ hub, trust }: Wanted) =>
  mayTakeOver(hub, trust).pipe(Effect.flip, Effect.option);

/**
 * How this machine reports to its hub, asked and decided before the run changes anything. A person's
 * yes or `--root` alone moves a machine off its spoke. With neither flag, a machine that reports
 * nowhere yet gets devboxd where root can be, and hears so when there is no terminal to ask on.
 */
export const howToReport = (run: Run) =>
  Effect.gen(function* () {
    const { asked, before, byHub, carried, given, up } = run;
    const out = yield* Output;
    const must = Option.contains(given.root, true);

    const stays = (why: Why) =>
      Effect.gen(function* () {
        if (!carried) {
          return { why, kind: "user" } satisfies Reporting;
        }

        if (isOnSpoke(up) && !(yield* hubHearsDevboxd)) {
          return yield* new RootFailed({
            message:
              "devboxd was not installed all the way, and no hub hears from it yet, so this run leaves the spoke as it is",
            hint: `run the command that began it again, with its code in ${JOIN_VARIABLE}`,
          });
        }

        return { kind: "carried" } satisfies Reporting;
      });

    if (Option.isSome(given.ops) && Option.isNone(asked.hubUrl)) {
      return yield* new UsageError({
        message: "--ops needs --hub-url",
        hint: "on a machine devboxd carries, `sudo devboxd enroll --ops` changes them",
      });
    }

    if (byHub) {
      return yield* stays("kept");
    }

    if (Option.contains(given.root, false)) {
      return yield* stays("asked");
    }

    const joining = yield* joiningOf(run);

    const isDone = Option.isNone(joining)
      ? true
      : Option.exists(
          before,
          ({ done, wanted }) => done && sameWanted(wanted, joining.value.wanted)
        );

    if (carried && isDone) {
      if (Option.isNone(joining) && Option.isSome(given.ops)) {
        yield* out.warn(
          "devboxd carries this machine, and what the hub may ask it stays as it is without a join code. `sudo devboxd enroll --ops` changes it"
        );
      }

      return yield* stays("kept");
    }

    const refuse = (why: Why, reason: Reason) =>
      Option.match(refusalOf(reason, { carried, must }), {
        onNone: () => Effect.andThen(warnOnTheSpoke(why, reason), stays(why)),
        onSome: (refusal) => Effect.fail(refusal),
      });

    const cannot = (why: Cannot) => refuse(why, CANNOT[why]);

    const here = yield* whyNotHere(asked);

    if (Option.isSome(here)) {
      return yield* cannot(here.value);
    }

    if (Option.isNone(joining)) {
      return yield* cannot("no-code");
    }

    const ask = yield* sudoAsks;

    if (Option.isNone(ask)) {
      return yield* cannot("no-sudo");
    }

    if (!must && !carried && isOnSpoke(up) && !out.interactive) {
      return yield* stays("kept");
    }

    const held = yield* heldBack(joining.value.wanted);

    if (Option.isSome(held)) {
      return yield* refuse("held", held.value);
    }

    return (yield* mayInstall(joining.value.wanted, ask.value, !must))
      ? ({ ...joining.value, kind: "root", ask: ask.value } satisfies Reporting)
      : yield* stays("declined");
  });

const NOT_YET = "has not run devbox up yet";

/**
 * Runs the checkout's `daemon.sh` through sudo, which installs devboxd for this user and moves the
 * machine's name to it. Run again after it stopped anywhere, it finishes, and spends the code once.
 * `-k` has sudo keep no password: with one kept, the rest of this run would take this user for one
 * whom sudo never asks, and set up system units that no later run could change.
 */
export const installDevboxd = (
  { ask, code, wanted }: Extract<Reporting, { kind: "root" }>,
  home: string
) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const out = yield* Output;
    const checkout = Option.getOrElse(checkoutOf(host.self), () => "");
    const file = askedFile(home);

    const note = (done: boolean) =>
      writeSecret(file, Schema.encodeSync(AskedOfRoot)({ wanted, done })).pipe(
        Effect.mapError(
          () =>
            new RootFailed({
              message: `cannot write ${file}, so devboxd was not installed`,
            })
        )
      );

    yield* note(false);

    const run = host.run(
      [
        "sudo",
        ask === "sudo" ? "-n" : "-k",
        `--preserve-env=${JOIN_VARIABLE}`,
        "sh",
        path.join(checkout, "daemon.sh"),
        "--hub",
        wanted.hub,
        ...wanted.trust.map((key) => `--trust=${key}`),
        "--workspace",
        host.user,
        "--name",
        wanted.name,
        "--ops",
        wanted.ops,
      ],
      { env: { [JOIN_VARIABLE]: code } }
    );

    const ran = yield* ask === "sudo"
      ? out.step("installing devboxd as root", run)
      : Effect.andThen(out.log("installing devboxd as root"), run);

    for (const line of ran.stderr.split("\n")) {
      if (line.includes(NOT_YET)) {
        yield* out.log(
          `devbox up sets up ${host.user}'s side now, and starts the workspace agent`
        );
      } else if (line.trim() !== "") {
        yield* out.line(line);
      }
    }

    if (ran.code !== 0) {
      return yield* new RootFailed({
        message:
          "devboxd is not installed all the way, and what is above says why. This run stops here, and T3 Code and the agents are as they were",
        hint: "run the same command again once that is fixed: it goes on from where this stopped, and spends no code twice. --no-root sets up the spoke instead",
      });
    }

    yield* note(true);
  });

/** What a hub misses on a machine that reports by its spoke. The hub's page says it with the same words. */
export const WITHOUT_ROOT =
  "devbox runs here as one user, so the hub cannot see this machine's services, ports and updates, or run projects and databases on it.";

const NOTHING_TO_ADD = new Set<Why>([
  "no-hub",
  "not-linux",
  "no-systemd",
  "arch",
  "user-name",
  "taken",
]);

/** Says what the hub misses on a machine that ended without devboxd, and the command that adds it. */
export const noteWithoutRoot = (reporting: Reporting, name: string) =>
  Effect.gen(function* () {
    if (reporting.kind !== "user" || NOTHING_TO_ADD.has(reporting.why)) {
      return;
    }

    const out = yield* Output;

    const fix =
      reporting.why === "is-root"
        ? AS_A_USER
        : `make a code for ${name} on the hub's page, and run \`${JOIN_VARIABLE}=<code> devbox up --root\`. --ops says what else the hub may do here then`;

    yield* out.warn(`${WITHOUT_ROOT} To add that, ${fix}`);
  });
