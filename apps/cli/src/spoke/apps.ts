import { Effect, FileSystem, Option } from "effect";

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

/**
 * The apps installed here, from probes cheap enough to run each minute. Rex is installed when it
 * answered, or when its binary is here; what it answered is `rex`.
 */
export const appsHere = (home: string, rex: Rex | null) =>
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

    const rexThere =
      rex !== null || Option.isSome(yield* located("rex", rexBin(home)));

    const herdr = yield* located("herdr", herdrBin(home));

    const orca = (yield* exists(orcaBin(data)))
      ? Option.some(
          (yield* host.run(["systemctl", "--user", "is-active", ORCA_UNIT], {
            timeoutMs: 3000,
          })).stdout.trim() === "active"
        )
      : Option.none();

    const herdrVersion = Option.isSome(herdr)
      ? Option.some(
          yield* Effect.map(
            host.run([herdr.value, "--version"], { timeoutMs: 3000 }),
            (ran) => (ran.code === 0 ? versionIn(ran.stdout) : null)
          )
        )
      : Option.none();

    return [
      ...(rexThere
        ? [
            {
              id: "rex" as const,
              version: rex?.version ?? null,
              running: rex !== null,
            },
          ]
        : []),
      ...Option.toArray(
        Option.map(herdrVersion, (version) => ({
          version,
          id: "herdr" as const,
          running: false,
        }))
      ),
      ...Option.toArray(
        Option.map(orca, (running) => ({
          id: "orca" as const,
          version: null,
          running,
        }))
      ),
    ] satisfies readonly AppStatus[];
  });
