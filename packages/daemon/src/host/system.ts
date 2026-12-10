import path from "node:path";

import { Host } from "@devbox/machine/host.ts";
import type { Hardware, Os } from "@devbox/machine/inventory.ts";
import { Effect, FileSystem, Option } from "effect";

/** The most characters of each thing the firmware says of the machine that devboxd sends. */
export const MOST_HARDWARE_CHARS = 64;

const ASSIGNMENT = /^(?<key>[A-Z][A-Z0-9_]*)=(?<value>.*)$/u;

const present = (value: string | undefined) =>
  value === undefined || value === "" ? null : value;

const unquoted = (value: string) => {
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    return value.slice(1, -1).replaceAll(/\\(?<escaped>.)/gu, "$<escaped>");
  }

  return value.length >= 2 && value.startsWith("'") && value.endsWith("'")
    ? value.slice(1, -1)
    : value;
};

/**
 * The operating system an `os-release` file names. `ID` and `NAME` default to `linux` and `Linux`,
 * as os-release(5) says, and `version` is null where it gives no `VERSION_ID`.
 */
export const osOf = (text: string) => {
  const fields = new Map(
    text.split("\n").flatMap((line) => {
      const found = ASSIGNMENT.exec(line.trim())?.groups;

      return found?.key === undefined || found.value === undefined
        ? []
        : [[found.key, unquoted(found.value)] as const];
    })
  );

  return {
    id: present(fields.get("ID")) ?? "linux",
    name: present(fields.get("NAME")) ?? "Linux",
    version: present(fields.get("VERSION_ID")),
  } satisfies Os;
};

/**
 * This machine's operating system, from `/etc/os-release`, else `/usr/lib/os-release` as
 * os-release(5) says, or null where neither can be read.
 */
export const osHere = Effect.gen(function* () {
  const host = yield* Host;
  const fs = yield* FileSystem.FileSystem;

  const read = (file: string) => fs.readFileString(file).pipe(Effect.option);
  const etc = yield* read(path.join(host.etc, "os-release"));

  const text = Option.isSome(etc)
    ? etc
    : yield* read(path.join(host.rootDir, "usr", "lib", "os-release"));

  return Option.getOrNull(Option.map(text, osOf));
});

/**
 * Who made this machine and what it is, as its firmware writes them in `/sys/class/dmi/id`, each
 * trimmed and `MOST_HARDWARE_CHARS` at most, or null where it says nothing. Null as a whole where
 * it says neither, as on a machine with no DMI.
 */
export const hardwareHere = Effect.gen(function* () {
  const host = yield* Host;
  const fs = yield* FileSystem.FileSystem;
  const dmi = path.join(host.rootDir, "sys", "class", "dmi", "id");

  const said = (file: string) =>
    fs.readFileString(path.join(dmi, file)).pipe(
      Effect.map((text) => present(text.trim().slice(0, MOST_HARDWARE_CHARS))),
      Effect.orElseSucceed(() => null)
    );

  const [vendor, product] = yield* Effect.all([
    said("sys_vendor"),
    said("product_name"),
  ]);

  return vendor === null && product === null
    ? null
    : ({ vendor, product } satisfies Hardware);
});
