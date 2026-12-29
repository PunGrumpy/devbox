import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { talkTo } from "@devbox/machine/host.ts";
import { Effect } from "effect";

import { poll } from "./support/run.ts";

const dir = mkdtempSync(path.join(tmpdir(), "devbox-talk-"));

const startParent = (script: string) =>
  Bun.spawn(
    [
      process.execPath,
      "-e",
      `const { talkTo } = await import("@devbox/machine/host.ts");
      const { Effect } = await import("effect");
      await Effect.runPromise(Effect.scoped(Effect.andThen(
        talkTo(["/bin/sh", "-c", process.env.SCRIPT], { env: {}, hear: () => {} }),
        Effect.sleep(60_000)
      )));`,
    ],
    {
      cwd: import.meta.dir,
      env: { ...process.env, SCRIPT: script },
      stderr: "inherit",
    }
  );

let parent: ReturnType<typeof startParent>;
let held = 0;

beforeAll(async () => {
  const file = path.join(dir, "held");

  parent = startParent(
    `trap '' TERM; echo $$ > ${file}; while :; do sleep 1; done`
  );
  await written(file);
  held = Number(readFileSync(file, "utf-8"));
}, 30_000);

afterAll(() => {
  parent.kill("SIGKILL");
  rmSync(dir, { force: true, recursive: true });
});

const written = async (file: string) =>
  await poll(() => (Bun.file(file).size > 0 ? true : undefined), 400, 20);

const runs = (pid: number) => {
  try {
    process.kill(pid, 0);

    return true;
  } catch {
    return false;
  }
};

const gone = async (pid: number) =>
  await poll(() => (runs(pid) ? undefined : true), 100, 50);

const sh = (script: string) => ["/bin/sh", "-c", script] as const;

const talking = async (argv: readonly string[], answer = "") => {
  let heard = "";

  const code = await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const { ended, say } = yield* talkTo(argv, {
          env: { GREETING: "hello" },
          hear: (text) => {
            heard += text;
          },
        });

        yield* say(answer);

        return yield* ended;
      })
    )
  );

  return { code, heard };
};

describe("talkTo", () => {
  test("hears all it prints, answers it and gives its code", async () => {
    expect(
      await talking(
        sh('printf "%s é" "$GREETING"; read -r a; echo " $a" >&2; exit 7'),
        "there\n"
      )
    ).toEqual({ code: 7, heard: "hello é there\n" });
  });

  test("gives 127 for a program that is not there, and takes an answer nobody reads", async () => {
    const { code } = await talking(["/nowhere/claude"], "late\n");

    expect(code).toBe(127);
  });

  test("ends what it started with the scope, also what will not stop when asked", async () => {
    const file = path.join(dir, "scope");

    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          yield* talkTo(
            sh(`trap '' TERM; echo $$ > ${file}; sleep 60 & wait; sleep 60`),
            { env: {}, hear: () => {} }
          );
          yield* Effect.promise(async () => await written(file));
        })
      )
    );

    expect(await gone(Number(readFileSync(file, "utf-8")))).toBe(true);
  });

  test("ends it with the process that started it, killed outright", async () => {
    parent.kill("SIGKILL");
    await parent.exited;

    expect(await gone(held)).toBe(true);
  });
});
