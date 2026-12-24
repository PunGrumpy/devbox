import path from "node:path";

import { Effect, FileSystem, Option } from "effect";

import { AppFailed } from "./apps.ts";
import { Host } from "./host.ts";
import type { Ran } from "./host.ts";
import { Output } from "./output.ts";
import { owe, readOwed, settle } from "./owed.ts";
import { shellQuote } from "./settings.ts";
import { runSystemctl, userManagerAnswers, userManagerEnv } from "./systemd.ts";
import { STOPPED } from "./unit-scope.ts";

const CAPY_DOWNLOADS = "https://downloads.capy.ai/stable/dock";

export const CAPY_INSTALLER = `${CAPY_DOWNLOADS}/install.sh`;

/** One line, the version Capy's installer would install now. */
export const CAPY_LATEST = `${CAPY_DOWNLOADS}/latest`;

/** Where a person revokes a paired machine. */
export const CAPY_DEVICES = "https://capy.ai/settings/devices";

/** The user unit `capy dock service install` writes and enables. */
export const CAPY_UNIT = "capy-dock.service";

const FIVE_MINUTES = 300_000;

const ONE_MINUTE = 60_000;

const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?$/u;

/** Everything of Capy's: the dock, this machine's pairing, and the worktrees its threads work in. */
export const capyHome = (home: string) => path.join(home, ".capy");

/** Where Capy's installer links the `capy` it installed. */
export const capyBin = (home: string) =>
  path.join(capyHome(home), "bin", "capy");

const capyInstalls = (home: string) =>
  path.join(capyHome(home), "dock-install");

/**
 * What pairing writes. devbox only asks whether it is there, to tell a machine that waits to be
 * paired from a service that failed, and never reads it.
 */
export const capyCredential = (home: string) =>
  path.join(capyHome(home), "dock", "credential.json");

export const capyUnitFile = (home: string) =>
  path.join(home, ".config", "systemd", "user", CAPY_UNIT);

/** What taking Capy off removes or stops. */
export const capyParts = (home: string) => [
  capyBin(home),
  capyInstalls(home),
  CAPY_UNIT,
  capyUnitFile(home),
];

const said = (ran: Ran) => ran.stderr.trim() || ran.stdout.trim() || undefined;

const exited = (what: string, ran: Ran) =>
  new AppFailed({
    id: "capy",
    message: `${what} exited with ${ran.code}`,
    hint: said(ran),
  });

const restartOwed = (home: string, state: string) =>
  Effect.gen(function* () {
    const out = yield* Output;

    const restarts =
      (yield* readOwed(home)).has(CAPY_UNIT) && !STOPPED.has(state);

    if (restarts) {
      const ran = yield* runSystemctl("user", ["restart", CAPY_UNIT]);

      if (ran.code !== 0) {
        return yield* exited(`systemctl --user restart ${CAPY_UNIT}`, ran);
      }

      yield* out.check(true, `restarted ${CAPY_UNIT} on the new Capy Dock`);
    }

    yield* settle(home, CAPY_UNIT);

    return restarts;
  });

/**
 * Capy's Dock CLI, from Capy's own installer into `~/.capy`, kept running by the user unit Capy
 * writes itself. The installer runs when there is no `capy` here, and again when Capy has published
 * another version, which is how Capy updates the dock. It is told to leave the shell profile alone,
 * since devbox links that file from its checkout.
 *
 * Capy pairs a machine in a terminal and installs its service only once the machine is paired. So
 * a machine that is not paired yet gets the dock and a note that says what to run, and the next
 * `devbox up` after the pairing starts the service. Without Linux and a systemd user manager there
 * is no service, and the note says how to run the dock by hand.
 */
export const ensureCapy = (home: string) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;
    const bin = capyBin(home);

    const versionHere = Effect.gen(function* () {
      if (!(yield* fs.exists(bin))) {
        return Option.none<string>();
      }

      const ran = yield* host.run([bin, "dock", "version"]);

      return Option.some(ran.code === 0 ? ran.stdout.trim() : "");
    });

    const latest = Effect.map(host.run(["curl", "-fsSL", CAPY_LATEST]), (ran) =>
      Option.filter(
        Option.some(ran.stdout.trim()),
        (version) => ran.code === 0 && VERSION.test(version)
      )
    );

    const before = yield* versionHere;

    const stale = yield* Option.match(before, {
      onNone: () => Effect.succeed(true),
      onSome: (version) =>
        Effect.map(
          latest,
          (published) => Option.isSome(published) && published.value !== version
        ),
    });

    let changes = 0;

    if (stale) {
      const script = yield* host.run(["curl", "-fsSL", CAPY_INSTALLER]);

      if (script.code !== 0) {
        return yield* exited(`curl ${CAPY_INSTALLER}`, script);
      }

      yield* owe(home, CAPY_UNIT);

      const ran = yield* host.run(["sh", "-s", "--", "--no-modify-path"], {
        stdin: script.stdout,
        timeoutMs: FIVE_MINUTES,
      });

      if (ran.code !== 0) {
        return yield* exited("Capy Dock's installer", ran);
      }

      const after = yield* versionHere;

      if (Option.isNone(after)) {
        return yield* new AppFailed({
          id: "capy",
          message: `Capy Dock's installer ran, and there is no ${bin}`,
        });
      }

      changes += 1;
      yield* out.check(
        true,
        Option.match(before, {
          onNone: () =>
            `installed Capy Dock ${after.value} in ${capyHome(home)}`,
          onSome: (version) =>
            `updated Capy Dock from ${version} to ${after.value}`,
        })
      );
    }

    if (host.platform !== "linux" || !(yield* userManagerAnswers())) {
      if (!(yield* fs.exists(capyUnitFile(home)))) {
        yield* settle(home, CAPY_UNIT);
      }

      yield* out.note(
        `nothing keeps Capy Dock running here, since its service needs Linux and a systemd user manager. \`${shellQuote(bin)} dock\` pairs this machine and runs the dock in a terminal`
      );

      return changes;
    }

    const [enabled, active] = yield* Effect.all([
      runSystemctl("user", ["is-enabled", CAPY_UNIT]),
      runSystemctl("user", ["is-active", CAPY_UNIT]),
    ]);

    const serving = active.stdout.trim() === "active";

    if (enabled.stdout.trim() !== "enabled" || !serving) {
      const ran = yield* host.run([bin, "dock", "service", "install"], {
        env: yield* userManagerEnv,
        timeoutMs: ONE_MINUTE,
      });

      if (ran.code !== 0 && !(yield* fs.exists(capyCredential(home)))) {
        yield* out.note(
          `Capy Dock is installed, and this machine is not paired with Capy yet. Run \`${shellQuote(bin)} dock\` in a terminal here, approve the code it shows, and stop it with Ctrl-C. The next devbox up then keeps it running as ${CAPY_UNIT}`
        );

        return changes;
      }

      if (ran.code !== 0) {
        return yield* exited(`${bin} dock service install`, ran);
      }

      changes += 1;
      yield* out.check(true, `set Capy Dock to start at boot as ${CAPY_UNIT}`);
    }

    if ((yield* restartOwed(home, active.stdout.trim())) && !stale) {
      changes += 1;
    }

    return changes;
  }).pipe(
    Effect.catchTag("PlatformError", (error) =>
      Effect.fail(new AppFailed({ id: "capy", message: error.message }))
    )
  );

/**
 * Has Capy stop its service and delete the unit it wrote, then deletes the dock. Each step runs
 * only when what it removes is there. The machine's pairing and the worktrees of its threads stay,
 * and a note says how to revoke the one and delete both. The unit is a user unit, so a machine
 * whose user manager does not answer this run keeps the dock, and the next run tries again.
 */
export const removeCapy = (home: string, own: ReadonlySet<string>) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;
    const bin = capyBin(home);
    let changes = 0;

    const ownService = [CAPY_UNIT, capyUnitFile(home)].some((part) =>
      own.has(part)
    );

    if (
      !ownService &&
      (yield* fs.exists(bin)) &&
      (yield* fs.exists(capyUnitFile(home)))
    ) {
      if (!(yield* userManagerAnswers())) {
        return yield* new AppFailed({
          id: "capy",
          message: `no systemd user manager answers here, so devbox cannot stop ${CAPY_UNIT}`,
          hint: "Capy Dock stays installed until a devbox up that reaches the user manager",
        });
      }

      const ran = yield* host.run([bin, "dock", "service", "uninstall"], {
        env: yield* userManagerEnv,
        timeoutMs: ONE_MINUTE,
      });

      if (ran.code !== 0) {
        return yield* exited(`${bin} dock service uninstall`, ran);
      }

      changes += 1;
      yield* out.check(true, `stopped Capy Dock and removed ${CAPY_UNIT}`);
    }

    const installed = [bin, capyInstalls(home)].filter(
      (target) => !own.has(target)
    );

    let removed = false;

    for (const target of installed) {
      if (yield* fs.exists(target)) {
        yield* fs.remove(target, { recursive: true });
        removed = true;
      }
    }

    if (removed) {
      changes += 1;
      yield* out.check(true, `removed Capy Dock from ${capyHome(home)}`);
    }

    if (changes > 0) {
      yield* out.note(
        `kept this machine's pairing with Capy and its threads' worktrees in ${capyHome(home)}. Revoke the device at ${CAPY_DEVICES}, and \`rm -rf ${shellQuote(capyHome(home))}\` deletes them`
      );
    }

    return changes;
  }).pipe(
    Effect.catchTag("PlatformError", (error) =>
      Effect.fail(new AppFailed({ id: "capy", message: error.message }))
    )
  );
