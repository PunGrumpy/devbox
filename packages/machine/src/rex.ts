import path from "node:path";

import { Effect, FileSystem, Option, Schema } from "effect";

import { Host } from "./host.ts";
import type { RunOptions } from "./host.ts";
import { Output } from "./output.ts";
import { owe, readOwed, settle } from "./owed.ts";
import { shellQuote } from "./settings.ts";
import { runSystemctl, userManagerAnswers, userManagerEnv } from "./systemd.ts";
import { rexDevice } from "./vitals.ts";

export class RexFailed extends Schema.TaggedError<RexFailed>()("RexFailed", {
  message: Schema.String,
  hint: Schema.optional(Schema.String),
}) {}

/** The unit that runs Rex Server, which `rex server install` writes and its socket starts. */
export const REX_SERVICE = "rex.service";

export const REX_INSTALLER = "https://pkgs.superlogical.com/rex/install.sh";

const FIVE_MINUTES = 300_000;

export const rexKeyFile = (home: string) =>
  path.join(home, ".config", "devbox", "rex-tailscale-key");

export const rexBin = (home: string) => path.join(home, ".local", "bin", "rex");

export const rexDropInPath = (home: string) =>
  path.join(home, ".config", "systemd", "user", "rex.service.d", "devbox.conf");

export const rexDropInFile = (exec: string, device: string) =>
  [
    "[Service]",
    "ExecStart=",
    `ExecStart=${exec} --tailscale --tailscale-hostname ${device}`,
    "",
  ].join("\n");

const Tailscale = Schema.Struct({
  state: Schema.String,
  dns_name: Schema.optional(Schema.String),
  auth_url: Schema.optional(Schema.String),
  https: Schema.optional(
    Schema.Struct({ url: Schema.optional(Schema.String) })
  ),
});

type Tailscale = typeof Tailscale.Type;

const Status = Schema.fromJsonString(
  Schema.Struct({ tailscale: Schema.optional(Tailscale) })
);

interface Fragment {
  readonly path: string;
  readonly lines: readonly string[];
}

export const fragmentsOf = (text: string) => {
  const fragments: { path: string; lines: string[] }[] = [];

  for (const line of text.split("\n")) {
    const header = /^# (?<file>\/\S+\.(?:service|conf))$/u.exec(line)?.groups
      ?.file;

    if (header === undefined) {
      fragments.at(-1)?.lines.push(line);
    } else {
      fragments.push({ path: header, lines: [] });
    }
  }

  return fragments satisfies readonly Fragment[];
};

const execLines = (fragment: Fragment) =>
  fragment.lines.flatMap((line) =>
    line.startsWith("ExecStart=") ? [line.slice("ExecStart=".length)] : []
  );

export const execOf = (fragments: readonly Fragment[]) =>
  Option.filter(
    Option.fromUndefinedOr(fragments.flatMap(execLines).at(-1)),
    (exec) => exec !== ""
  );

const onTailnet = (tailscale: Option.Option<Tailscale>) =>
  Option.exists(tailscale, (t) => t.state !== "disabled");

const settling = (tailscale: Option.Option<Tailscale>) =>
  Option.exists(
    tailscale,
    (t) =>
      t.state === "starting" ||
      (t.state === "needs_login" && t.auth_url === undefined)
  );

const mustWith =
  (userEnv: Readonly<Record<string, string>>) =>
  (argv: readonly string[], options: RunOptions = {}) =>
    Effect.gen(function* () {
      const host = yield* Host;

      const r = yield* host.run(argv, {
        ...options,
        env: { ...userEnv, ...options.env },
      });

      return r.code === 0
        ? r
        : yield* new RexFailed({
            message: `${argv.join(" ")} exited with ${r.code}`,
            hint: r.stderr.trim() || undefined,
          });
    });

const joinAtStart = (
  device: string,
  home: string,
  userEnv: Readonly<Record<string, string>>
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;
    const must = mustWith(userEnv);
    const unit = yield* must(["systemctl", "--user", "cat", "rex.service"]);

    const dropIn = rexDropInPath(home);
    const theirs = fragmentsOf(unit.stdout).filter((f) => f.path !== dropIn);
    const exec = execOf(theirs);

    if (Option.isNone(exec)) {
      return yield* new RexFailed({
        message: "rex.service has no ExecStart",
        hint: "run `systemctl --user cat rex.service` to see it",
      });
    }

    const own = theirs.slice(1).find((f) => execLines(f).length > 0);

    if (exec.value.split(/\s+/u).includes("--tailscale")) {
      yield* out.log("rex.service already starts Rex Server with --tailscale");

      return 0;
    }

    if (own !== undefined) {
      yield* out.note(
        `skipped ${dropIn}: ${own.path} sets ExecStart, so add --tailscale --tailscale-hostname ${device} there to keep Tailscale on after a restart`
      );

      return 0;
    }

    const content = rexDropInFile(exec.value, device);
    const current = yield* fs.readFileString(dropIn).pipe(Effect.option);

    if (Option.contains(current, content)) {
      return 0;
    }

    yield* fs.makeDirectory(path.dirname(dropIn), { recursive: true });
    yield* fs.writeFileString(dropIn, content);
    yield* must(["systemctl", "--user", "daemon-reload"]);
    yield* out.check(
      true,
      `wrote ${dropIn}, so Rex Server joins the tailnet each time it starts`
    );

    return 1;
  });

export const ensureRex = (name: string, home: string) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;
    const device = rexDevice(name);
    const userEnv = yield* userManagerEnv;

    const run = (argv: readonly string[], options: RunOptions = {}) =>
      host.run(argv, { ...options, env: { ...userEnv, ...options.env } });

    const exists = (file: string) =>
      fs.exists(file).pipe(Effect.orElseSucceed(() => false));

    const must = mustWith(userEnv);

    const skip = (why: string) =>
      Effect.as(out.note(`skipped Rex Server: ${why}`), 0);

    if (host.platform !== "linux") {
      return yield* skip(
        `devbox sets it up on Linux, and this is ${host.platform}`
      );
    }

    if ((yield* run(["systemctl", "--user", "show-environment"])).code !== 0) {
      return yield* skip(
        `no systemd user manager answers here. Run \`rex server start --tailscale --tailscale-hostname ${device}\` yourself`
      );
    }

    const locate = Effect.gen(function* () {
      if (yield* host.which("rex")) {
        return Option.some("rex");
      }

      return (yield* exists(rexBin(home)))
        ? Option.some(rexBin(home))
        : Option.none<string>();
    });

    let changes = 0;
    let found = yield* locate;

    if (Option.isNone(found)) {
      const script = yield* must(["curl", "-fsSL", REX_INSTALLER]);
      yield* must(["sh", "-s", "--", "--user"], {
        stdin: script.stdout,
        timeoutMs: FIVE_MINUTES,
      });
      found = yield* locate;
      changes += 1;
      yield* out.check(true, `installed Rex in ${path.dirname(rexBin(home))}`);
    }

    if (Option.isNone(found)) {
      return yield* new RexFailed({
        message: `Rex's installer ran, and there is no rex on PATH or in ${rexBin(home)}`,
      });
    }

    const rex = found.value;

    const status = Effect.map(run([rex, "server", "status", "--json"]), (r) =>
      Option.flatMap(
        r.code === 0
          ? Schema.decodeUnknownOption(Status)(r.stdout)
          : Option.none(),
        (s) => Option.fromUndefinedOr(s.tailscale)
      )
    );

    const before = yield* status;

    if (!onTailnet(before) || (yield* readOwed(home)).has(REX_SERVICE)) {
      yield* owe(home, REX_SERVICE);

      const enabled = yield* Effect.forEach(
        ["rex.socket", "rex.service"],
        (unit) =>
          Effect.map(
            run(["systemctl", "--user", "is-enabled", unit]),
            (r) => r.stdout.trim() === "enabled"
          )
      );

      if (!enabled.includes(true)) {
        yield* must([rex, "server", "install"]);
        changes += 1;
        yield* out.check(
          true,
          "set Rex Server to start at boot with `rex server install`"
        );
      }

      if (!onTailnet(before)) {
        const key = rexKeyFile(home);

        yield* must([
          rex,
          "server",
          "tailscale",
          "on",
          "--hostname",
          device,
          ...((yield* exists(key)) ? ["--auth-key-file", key] : []),
        ]);
        changes += 1;
        yield* out.check(
          true,
          `turned on Tailscale in Rex Server as ${device}`
        );
      }

      changes += yield* joinAtStart(device, home, userEnv);
      yield* settle(home, REX_SERVICE);
    }

    let after = yield* status;

    for (let i = 0; i < 10 && settling(after); i += 1) {
      yield* Effect.sleep("500 millis");
      after = yield* status;
    }

    yield* Option.match(after, {
      onNone: () => out.warn("Rex Server does not answer `rex server status`"),
      onSome: (t) => {
        if (t.state === "running") {
          return out.log(
            `rex: ${device} is on the tailnet at ${t.https?.url ?? t.dns_name ?? device}`
          );
        }

        if (t.state === "needs_login" && t.auth_url !== undefined) {
          return out.note(`sign Rex Server in to Tailscale at ${t.auth_url}`);
        }

        if (t.state === "needs_machine_approval") {
          return out.note(
            `a tailnet admin must approve ${device} before Rex answers on the tailnet`
          );
        }

        return out.note(
          `Rex Server is ${t.state} on Tailscale. \`rex server status\` shows its sign-in link`
        );
      },
    });

    return changes;
  }).pipe(
    Effect.catchTag("PlatformError", (error) =>
      Effect.fail(new RexFailed({ message: error.message }))
    )
  );

const REX_UNITS = ["rex.socket", REX_SERVICE] as const;

const rexUserUnit = (home: string, unit: string) =>
  path.join(home, ".config", "systemd", "user", unit);

const rexServerParts = (home: string) =>
  REX_UNITS.flatMap((unit) => [unit, rexUserUnit(home, unit)]);

/** What taking Rex off removes or stops, besides what is devbox's alone. */
export const rexParts = (home: string) => [
  rexBin(home),
  ...rexServerParts(home),
];

/**
 * Takes Rex Server off a machine that no longer chooses it: stops its units and turns off their
 * start at boot, deletes devbox's drop-in, and deletes the Rex and the units its installer put in
 * `~/.local/bin` and `~/.config/systemd/user`. A Rex from a package stays installed and stopped.
 * The Tailscale key devbox keeps for it stays, with a line that says how to delete it. Each step
 * runs only when what it removes is there and not in `own`. Returns how many things changed.
 */
export const removeRex = (home: string, own: ReadonlySet<string>) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;

    if (host.platform !== "linux") {
      return 0;
    }

    const exists = (file: string) =>
      fs.exists(file).pipe(Effect.orElseSucceed(() => false));

    const ownServer = rexServerParts(home).some((part) => own.has(part));

    const files = [
      rexDropInPath(home),
      ...(ownServer ? [] : REX_UNITS.map((unit) => rexUserUnit(home, unit))),
    ];

    const present = yield* Effect.filter(files, exists);
    const installed = !own.has(rexBin(home)) && (yield* exists(rexBin(home)));
    let changes = 0;

    if (yield* userManagerAnswers()) {
      const userEnv = yield* userManagerEnv;

      const on = yield* Effect.forEach(REX_UNITS, (unit) =>
        Effect.map(
          Effect.all([
            runSystemctl("user", ["is-enabled", unit]),
            runSystemctl("user", ["is-active", unit]),
          ]),
          ([enabled, active]) =>
            enabled.stdout.trim() === "enabled" ||
            active.stdout.trim() === "active"
        )
      );

      if (!ownServer && on.includes(true)) {
        const argv = ["systemctl", "--user", "disable", "--now", ...REX_UNITS];
        const ran = yield* host.run(argv, { env: userEnv });

        if (ran.code !== 0) {
          return yield* new RexFailed({
            message: `${argv.join(" ")} exited with ${ran.code}`,
            hint: ran.stderr.trim() || undefined,
          });
        }

        changes += 1;
        yield* out.check(true, "stopped Rex Server and its start at boot");
      }
    } else if (present.length > 0) {
      return yield* new RexFailed({
        message:
          "no systemd user manager answers here, so devbox cannot stop Rex Server",
        hint: "Rex stays until a devbox up that reaches the user manager",
      });
    }

    if (present.length > 0) {
      for (const file of present) {
        yield* fs.remove(file);
      }

      yield* runSystemctl("user", ["daemon-reload"]);
      changes += 1;
      yield* out.check(true, `removed ${present.join(", ")}`);
    }

    if (installed) {
      yield* fs.remove(rexBin(home));
      changes += 1;
      yield* out.check(true, `removed Rex from ${path.dirname(rexBin(home))}`);
    }

    if (yield* exists(rexKeyFile(home))) {
      yield* out.note(
        `kept Rex's Tailscale key in ${rexKeyFile(home)}. \`rm ${shellQuote(rexKeyFile(home))}\` deletes it`
      );
    }

    return changes;
  }).pipe(
    Effect.catchTag("PlatformError", (error) =>
      Effect.fail(new RexFailed({ message: error.message }))
    )
  );
