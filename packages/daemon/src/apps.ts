import { agentBrowserBin } from "@devbox/machine/agent-browser.ts";
import {
  BOARD_UNIT,
  boardPackageJson,
  boardUnitPath,
} from "@devbox/machine/board.ts";
import { CAPY_UNIT, capyBin } from "@devbox/machine/capy.ts";
import { lastSetUp } from "@devbox/machine/config.ts";
import { herdrBin } from "@devbox/machine/herdr.ts";
import { Host } from "@devbox/machine/host.ts";
import { ORCA_UNIT, orcaBin } from "@devbox/machine/orca.ts";
import { rexBin } from "@devbox/machine/rex.ts";
import { runSystemctl, userManagerAnswers } from "@devbox/machine/systemd.ts";
import type { AppStatus, Rex } from "@devbox/machine/vitals.ts";
import { Effect, FileSystem, Option, Schema } from "effect";

const VERSION = /^v?\d+\.\d/u;

/** The first version-like word on the first line `<bin> --version` prints, or null. */
export const versionIn = (text: string) => {
  const word = (text.trim().split("\n")[0] ?? "")
    .split(/\s+/u)
    .find((w) => VERSION.test(w));

  return word === undefined ? null : word.replace(/^v/u, "");
};

/**
 * Whether a unit is active, or null when its systemd manager does not answer this spoke, which
 * then cannot tell, and a `devbox up` it starts cannot start the unit either.
 */
type Active = boolean | null;

/** What the probes below found. Rex's own answer comes from `rexHere`, which runs beside them. */
export interface Probed {
  readonly rexBinary: boolean;
  /** Whether the user's systemd manager, which keeps Rex Server running, answers this spoke. */
  readonly userManager: boolean;
  /** herdr's version (null when it printed none), when herdr is installed. */
  readonly herdr: Option.Option<string | null>;
  /** Whether Orca's unit is active, when Orca is installed. */
  readonly orca: Option.Option<Active>;
  /** agent-browser's version (null when it printed none), when it is installed. */
  readonly agentBrowser: Option.Option<string | null>;
  /** Board's version and whether its unit is active, when Board is installed. */
  readonly board: Option.Option<ServerProbe>;
  /** Capy Dock's version and whether its unit is active, when the dock is installed. */
  readonly capy: Option.Option<ServerProbe>;
}

interface ServerProbe {
  /** Null when the app names none. */
  readonly version: string | null;
  readonly running: Active;
}

const Package = Schema.fromJsonString(
  Schema.Struct({ version: Schema.String })
);

export const PROBE_MS = 1000;

/**
 * The apps' binaries and units, probed at once and each cut short at PROBE_MS, well inside the 2 s
 * the hub waits for `GET /api/spoke`.
 */
export const probeApps = (home: string) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const fs = yield* FileSystem.FileSystem;

    const exists = (file: string) =>
      fs.exists(file).pipe(Effect.orElseSucceed(() => false));

    const located = (bin: string, file: string) =>
      Effect.gen(function* () {
        if (yield* host.which(bin)) {
          return Option.some(bin);
        }

        return (yield* exists(file)) ? Option.some(file) : Option.none();
      });

    const data = Option.match(yield* lastSetUp(home), {
      onNone: () => home,
      onSome: (setUp) => setUp.data,
    });

    const rexBinary = Effect.map(located("rex", rexBin(home)), Option.isSome);

    const versionOf = (bin: string, file: string) =>
      Effect.flatMap(located(bin, file), (found) =>
        Option.match(found, {
          onNone: () => Effect.succeed(Option.none<string | null>()),
          onSome: (run) =>
            Effect.map(
              host.run([run, "--version"], { timeoutMs: PROBE_MS }),
              (ran) =>
                Option.some(ran.code === 0 ? versionIn(ran.stdout) : null)
            ),
        })
      );

    const herdr = versionOf("herdr", herdrBin(home));
    const agentBrowser = versionOf("agent-browser", agentBrowserBin(data));

    const userManager = yield* Effect.cached(
      userManagerAnswers({ timeoutMs: PROBE_MS })
    );

    const active = (unit: string, scope: "system" | "user" = "user") =>
      Effect.gen(function* () {
        if (scope === "user" && !(yield* userManager)) {
          return null;
        }

        const ran = yield* scope === "user"
          ? runSystemctl("user", ["is-active", unit], { timeoutMs: PROBE_MS })
          : host.run(["systemctl", "is-active", unit], {
              timeoutMs: PROBE_MS,
            });

        return ran.stdout.trim() === "active";
      });

    const boardActive = Effect.flatMap(
      exists(boardUnitPath("system", home, host.etc)),
      (system) => active(BOARD_UNIT, system ? "system" : "user")
    );

    const orca = Effect.flatMap(exists(orcaBin(data)), (installed) =>
      installed
        ? Effect.map(active(ORCA_UNIT), Option.some)
        : Effect.succeed(Option.none<Active>())
    );

    const board = Effect.flatMap(
      fs.readFileString(boardPackageJson(data)).pipe(Effect.option),
      Option.match({
        onNone: () => Effect.succeed(Option.none<ServerProbe>()),
        onSome: (text) =>
          Effect.map(boardActive, (running) =>
            Option.some({
              running,
              version: Option.getOrNull(
                Option.map(
                  Schema.decodeUnknownOption(Package)(text),
                  (pkg) => pkg.version
                )
              ),
            })
          ),
      })
    );

    const capy = Effect.flatMap(exists(capyBin(home)), (installed) =>
      installed
        ? Effect.map(
            Effect.all(
              [
                host.run([capyBin(home), "dock", "version"], {
                  timeoutMs: PROBE_MS,
                }),
                active(CAPY_UNIT),
              ],
              { concurrency: 2 }
            ),
            ([ran, running]) =>
              Option.some({
                running,
                version: ran.code === 0 ? versionIn(ran.stdout) : null,
              })
          )
        : Effect.succeed(Option.none<ServerProbe>())
    );

    const probed = yield* Effect.all(
      { rexBinary, herdr, orca, agentBrowser, board, capy },
      { concurrency: "unbounded" }
    );

    return {
      ...probed,
      userManager: yield* userManager,
    } satisfies Probed;
  });

const statusOf = (id: string, version: string | null, running: Active) => {
  const status: AppStatus = { id, version, running: running === true };

  return running === null ? { ...status, judged: false } : status;
};

const rexRunning = (probed: Probed, rex: Rex | null) => {
  if (rex !== null) {
    return true;
  }

  return probed.userManager ? false : null;
};

/**
 * The apps installed here. Rex is installed when it answered, or when its binary is here, and runs
 * when it answered. One that did not answer is judged only when the user's systemd manager, which
 * starts it, answers this spoke.
 */
export const appsOf = (probed: Probed, rex: Rex | null) =>
  [
    ...(rex !== null || probed.rexBinary
      ? [statusOf("rex", rex?.version ?? null, rexRunning(probed, rex))]
      : []),
    ...Option.toArray(
      Option.map(probed.herdr, (version) => ({
        version,
        id: "herdr",
        running: false,
      }))
    ),
    ...Option.toArray(
      Option.map(probed.orca, (running) => statusOf("orca", null, running))
    ),
    ...Option.toArray(
      Option.map(probed.agentBrowser, (version) => ({
        version,
        id: "agent-browser",
        running: false,
      }))
    ),
    ...Option.toArray(
      Option.map(probed.board, ({ version, running }) =>
        statusOf("board", version, running)
      )
    ),
    ...Option.toArray(
      Option.map(probed.capy, ({ version, running }) =>
        statusOf("capy", version, running)
      )
    ),
  ] satisfies readonly AppStatus[];
