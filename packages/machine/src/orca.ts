import { createHash } from "node:crypto";
import path from "node:path";

import { Effect, FileSystem, Option } from "effect";

import { AppFailed } from "./apps.ts";
import { Host } from "./host.ts";
import type { RunOptions } from "./host.ts";
import { Output } from "./output.ts";
import {
  runSystemctl,
  Started,
  userManagerAnswers,
  userManagerEnv,
  watchStarted,
} from "./systemd.ts";

export const ORCA_RELEASES =
  "https://github.com/stablyai/orca/releases/latest/download";

export const ORCA_SUMS = "orca-server-sha256sums.txt";

/** The user unit `orca-ide serve service install` writes and enables. */
export const ORCA_UNIT = "orca-serve.service";

const FIVE_MINUTES = 300_000;

const LOOKS_AFTER_START = 4;

const ARCHES: ReadonlyMap<string, string> = new Map([
  ["x64", "x64"],
  ["arm64", "arm64"],
]);

export const orcaDir = (data: string) =>
  path.join(data, ".local", "opt", "orca-server");

const orcaUnpackDir = (data: string) => `${orcaDir(data)}.new`;

export const orcaBin = (data: string) =>
  path.join(orcaDir(data), "bin", "orca-ide");

export const orcaTarball = (arch: string) => `orca-server-linux-${arch}.tar.gz`;

/** The sum `sha256sum` printed for `file`, from a file of its lines. */
export const sumOf = (sums: string, file: string) =>
  Option.fromUndefinedOr(
    sums
      .split("\n")
      .map((line) => line.trim().split(/\s+/u))
      .find((words) => words.at(-1)?.replace(/^\*/u, "") === file)?.[0]
      ?.toLowerCase()
  );

/**
 * Orca's headless server, from its release tarball into `<data>/.local/opt/orca-server`, kept
 * running by the user unit Orca writes itself. Orca does not update this copy; deleting the
 * directory and running `devbox up` again fetches the latest. It unpacks beside that directory,
 * always under one name, so what a killed run left there goes in the next.
 */
export const ensureOrca = (data: string) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;
    const bin = orcaBin(data);

    const must = (argv: readonly string[], options?: RunOptions) =>
      Effect.flatMap(host.run(argv, options), (r) =>
        r.code === 0
          ? Effect.succeed(r)
          : Effect.fail(
              new AppFailed({
                id: "orca",
                message: `${argv.join(" ")} exited with ${r.code}`,
                hint: r.stderr.trim() || undefined,
              })
            )
      );

    const skip = (why: string) =>
      Effect.as(out.note(`skipped Orca: ${why}`), 0);

    if (host.platform !== "linux") {
      return yield* skip(
        `devbox sets up its server on Linux, and this is ${host.platform}`
      );
    }

    const arch = ARCHES.get(host.arch);

    if (arch === undefined) {
      return yield* skip(`Orca ships no Linux server for ${host.arch}`);
    }

    if (!(yield* userManagerAnswers())) {
      return yield* skip(
        `no systemd user manager answers here, and Orca's server runs as a user unit`
      );
    }

    let changes = 0;

    if (!(yield* fs.exists(bin))) {
      const tarball = orcaTarball(arch);

      yield* Effect.scoped(
        Effect.gen(function* () {
          const tmp = yield* fs.makeTempDirectoryScoped();
          const archive = path.join(tmp, tarball);
          const sums = path.join(tmp, ORCA_SUMS);

          for (const [file, name] of [
            [archive, tarball],
            [sums, ORCA_SUMS],
          ] as const) {
            yield* must(
              ["curl", "-fsSL", "-o", file, `${ORCA_RELEASES}/${name}`],
              { timeoutMs: FIVE_MINUTES }
            );
          }

          const expected = sumOf(yield* fs.readFileString(sums), tarball);

          const actual = createHash("sha256")
            .update(yield* fs.readFile(archive))
            .digest("hex");

          if (!Option.contains(expected, actual)) {
            return yield* new AppFailed({
              id: "orca",
              message: `${tarball} does not match its sum in ${ORCA_SUMS}`,
              hint: "nothing was unpacked. Run devbox up again to download it again",
            });
          }

          const unpacked = orcaUnpackDir(data);

          yield* fs.remove(unpacked, { force: true, recursive: true });
          yield* Effect.acquireRelease(
            fs.makeDirectory(unpacked, { recursive: true }),
            () =>
              fs
                .remove(unpacked, { force: true, recursive: true })
                .pipe(Effect.ignore)
          );
          yield* must([
            "tar",
            "-xzf",
            archive,
            "-C",
            unpacked,
            "--strip-components=1",
          ]);
          yield* fs.remove(orcaDir(data), { force: true, recursive: true });
          yield* fs.rename(unpacked, orcaDir(data));
        })
      );

      if (!(yield* fs.exists(bin))) {
        return yield* new AppFailed({
          id: "orca",
          message: `the release unpacked, and there is no ${bin}`,
        });
      }

      changes += 1;
      yield* out.check(true, `installed Orca's server in ${orcaDir(data)}`);
    }

    const enabled = yield* runSystemctl("user", ["is-enabled", ORCA_UNIT]);

    if (enabled.stdout.trim() !== "enabled") {
      yield* must([bin, "serve", "service", "install", "--command", bin], {
        env: yield* userManagerEnv,
      });
      changes += 1;
      yield* out.check(
        true,
        `set Orca's server to start at boot as ${ORCA_UNIT}`
      );

      return changes;
    }

    const active = yield* runSystemctl("user", ["is-active", ORCA_UNIT]);

    if (active.stdout.trim() !== "active") {
      yield* must(["systemctl", "--user", "start", ORCA_UNIT], {
        env: yield* userManagerEnv,
      });

      const started = yield* watchStarted(
        "user",
        ORCA_UNIT,
        LOOKS_AFTER_START,
        Effect.succeed(false)
      );

      if (Started.$is("Down")(started)) {
        return yield* new AppFailed({
          id: "orca",
          message: `Orca's server did not stay up: ${ORCA_UNIT} is ${started.state} right after it started`,
          hint: `its log is in \`journalctl --user -u ${ORCA_UNIT}\``,
        });
      }

      changes += 1;
      yield* out.check(true, `started Orca's server, ${ORCA_UNIT}`);
    }

    return changes;
  }).pipe(
    Effect.catchTag("PlatformError", (error) =>
      Effect.fail(new AppFailed({ id: "orca", message: error.message }))
    )
  );

/**
 * Stops Orca's server and has Orca delete the unit it wrote, then deletes the server's directory.
 * Each step runs only when what it removes is there. Orca's unit is a user unit, so a machine
 * whose user manager does not answer this run keeps it, and the next run tries again.
 */
export const removeOrca = (data: string, own: ReadonlySet<string>) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;
    const bin = orcaBin(data);

    if (host.platform !== "linux") {
      return 0;
    }

    const installed = yield* fs.exists(bin);
    let changes = 0;

    if (installed && !(yield* userManagerAnswers())) {
      return yield* new AppFailed({
        id: "orca",
        message: `no systemd user manager answers here, so devbox cannot stop ${ORCA_UNIT}`,
        hint: "Orca stays installed until a devbox up that reaches the user manager",
      });
    }

    const serving = Effect.map(
      Effect.all([
        runSystemctl("user", ["is-enabled", ORCA_UNIT]),
        runSystemctl("user", ["is-active", ORCA_UNIT]),
      ]),
      ([enabled, active]) =>
        enabled.stdout.trim() === "enabled" || active.stdout.trim() === "active"
    );

    if (installed && !own.has(ORCA_UNIT) && (yield* serving)) {
      const ran = yield* host.run([bin, "serve", "service", "uninstall"], {
        env: yield* userManagerEnv,
      });

      if (ran.code !== 0) {
        return yield* new AppFailed({
          id: "orca",
          message: `${bin} serve service uninstall exited with ${ran.code}`,
          hint: ran.stderr.trim() || undefined,
        });
      }

      changes += 1;
      yield* out.check(true, `stopped Orca's server and removed ${ORCA_UNIT}`);
    }

    yield* fs.remove(orcaUnpackDir(data), { force: true, recursive: true });

    if (yield* fs.exists(orcaDir(data))) {
      yield* fs.remove(orcaDir(data), { recursive: true });
      changes += 1;
      yield* out.check(true, `removed Orca's server from ${orcaDir(data)}`);
    }

    return changes;
  }).pipe(
    Effect.catchTag("PlatformError", (error) =>
      Effect.fail(new AppFailed({ id: "orca", message: error.message }))
    )
  );
