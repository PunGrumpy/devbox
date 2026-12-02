import { Effect, FileSystem, Option, Schema } from "effect";

import { agentBrowserBin } from "../machine/agent-browser.ts";
import {
  BOARD_UNIT,
  boardPackageJson,
  boardUnitPath,
} from "../machine/board.ts";
import { lastSetUp } from "../machine/config.ts";
import { herdrBin } from "../machine/herdr.ts";
import { Host } from "../machine/host.ts";
import { ORCA_UNIT, orcaBin } from "../machine/orca.ts";
import { rexBin } from "../machine/rex.ts";
import type { AppStatus, Rex } from "./vitals.ts";

const VERSION = /^v?\d+\.\d/u;

/** The first version-like word on the first line `<bin> --version` prints, or null. */
export const versionIn = (text: string) => {
  const word = (text.trim().split("\n")[0] ?? "")
    .split(/\s+/u)
    .find((w) => VERSION.test(w));

  return word === undefined ? null : word.replace(/^v/u, "");
};

/** What the probes below found. Rex's own answer comes from `rexHere`, which runs beside them. */
export interface Probed {
  readonly rexBinary: boolean;
  /** herdr's version (null when it printed none), when herdr is installed. */
  readonly herdr: Option.Option<string | null>;
  /** Whether Orca's unit is active, when Orca is installed. */
  readonly orca: Option.Option<boolean>;
  /** agent-browser's version (null when it printed none), when it is installed. */
  readonly agentBrowser: Option.Option<string | null>;
  /** Board's version and whether its unit is active, when Board is installed. */
  readonly board: Option.Option<BoardProbe>;
}

interface BoardProbe {
  /** Null when its package.json names none. */
  readonly version: string | null;
  readonly running: boolean;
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

    const active = (unit: string, scope: "system" | "user" = "user") =>
      Effect.map(
        host.run(
          [
            "systemctl",
            ...(scope === "user" ? ["--user"] : []),
            "is-active",
            unit,
          ],
          { timeoutMs: PROBE_MS }
        ),
        (ran) => ran.stdout.trim() === "active"
      );

    const boardActive = Effect.flatMap(
      exists(boardUnitPath("system", home, host.etc)),
      (system) => active(BOARD_UNIT, system ? "system" : "user")
    );

    const orca = Effect.flatMap(exists(orcaBin(data)), (installed) =>
      installed
        ? Effect.map(active(ORCA_UNIT), Option.some)
        : Effect.succeed(Option.none<boolean>())
    );

    const board = Effect.flatMap(
      fs.readFileString(boardPackageJson(data)).pipe(Effect.option),
      Option.match({
        onNone: () => Effect.succeed(Option.none<BoardProbe>()),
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

    return yield* Effect.all(
      { rexBinary, herdr, orca, agentBrowser, board },
      { concurrency: "unbounded" }
    );
  });

/** The apps installed here. Rex is installed when it answered, or when its binary is here. */
export const appsOf = (probed: Probed, rex: Rex | null) =>
  [
    ...(rex !== null || probed.rexBinary
      ? [{ id: "rex", version: rex?.version ?? null, running: rex !== null }]
      : []),
    ...Option.toArray(
      Option.map(probed.herdr, (version) => ({
        version,
        id: "herdr",
        running: false,
      }))
    ),
    ...Option.toArray(
      Option.map(probed.orca, (running) => ({
        id: "orca",
        version: null,
        running,
      }))
    ),
    ...Option.toArray(
      Option.map(probed.agentBrowser, (version) => ({
        version,
        id: "agent-browser",
        running: false,
      }))
    ),
    ...Option.toArray(
      Option.map(probed.board, ({ version, running }) => ({
        id: "board",
        version,
        running,
      }))
    ),
  ] satisfies readonly AppStatus[];
