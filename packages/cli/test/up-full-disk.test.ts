import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { Effect, FileSystem, Layer, PlatformError } from "effect";

import { runCli } from "../src/cli.ts";
import { makeMachine } from "./support/host.ts";
import { capture, devbox, layerFor } from "./support/run.ts";

const fullDisk = Layer.effect(
  FileSystem.FileSystem,
  Effect.map(FileSystem.FileSystem, (fs) => ({
    ...fs,
    writeFileString: (file, _, options) =>
      fs.writeFileString(file, "", options).pipe(
        Effect.andThen(
          Effect.fail(
            PlatformError.systemError({
              _tag: "Unknown",
              module: "FileSystem",
              method: "writeFileString",
              pathOrDescriptor: file,
              description: "ENOSPC: no space left on device",
            })
          )
        )
      ),
  }))
);

const upOn = async (m: ReturnType<typeof makeMachine>, ...args: string[]) =>
  await devbox({ HOME: m.home }, ["up", ...args], { machine: m });

test("a disk with no room fails it and leaves the flags the last run recorded", async () => {
  const m = makeMachine();
  const file = path.join(m.home, ".config/devbox/machine.json");
  const first = await upOn(m, "--supervisor", "detached", "--name", "edge-7");
  expect(first.code).toBe(0);
  const before = readFileSync(file, "utf-8");
  const beside = readdirSync(path.dirname(file));
  const { output } = capture();

  const code = await Effect.runPromise(
    runCli(["up", "--supervisor", "detached", "--name", "edge-8"]).pipe(
      Effect.provide(
        Layer.provideMerge(
          fullDisk,
          layerFor({ HOME: m.home }, output, { machine: m })
        )
      )
    )
  );

  expect(code).toBe(1);
  expect(readFileSync(file, "utf-8")).toBe(before);
  expect(readdirSync(path.dirname(file))).toEqual(beside);
});
