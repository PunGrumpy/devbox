import path from "node:path";

import { Host } from "@devbox/machine/host.ts";
import { Effect, FileSystem, Option } from "effect";

const KIB = 1024;

const kibOf = (meminfo: string, key: string) => {
  const found = new RegExp(`^${key}:\\s+(?<kib>\\d+) kB$`, "mu").exec(meminfo)
    ?.groups?.kib;

  return found === undefined ? null : Number(found) * KIB;
};

/** The swap `/proc/meminfo` gives, in bytes, or null for a machine with none. */
export const swapOf = (meminfo: string) => {
  const total = kibOf(meminfo, "SwapTotal");
  const free = kibOf(meminfo, "SwapFree");

  return total === null || free === null || total === 0
    ? null
    : { total, used: Math.max(0, total - free) };
};

/** This machine's swap, or null where it has none or does not say. */
export const swapHere = Effect.gen(function* () {
  const host = yield* Host;
  const fs = yield* FileSystem.FileSystem;

  const meminfo = yield* fs
    .readFileString(path.join(host.rootDir, "proc", "meminfo"))
    .pipe(Effect.option);

  return Option.match(meminfo, { onNone: () => null, onSome: swapOf });
});
