import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, symlinkSync } from "node:fs";
import path from "node:path";

import { SOURCED_BY_DEVBOX, topOf } from "@devbox/machine/dotfiles-here.ts";
import { Disk } from "@devbox/machine/safe-folder.ts";
import { Effect, Schema } from "effect";

import { sawIn } from "../src/machine/dotfiles-settle.ts";
import { carry, lookAt } from "../src/machine/dotfiles-writer.ts";
import type { Kit, Move } from "../src/machine/dotfiles-writer.ts";
import { filesIn } from "./support/dotfiles-machine.ts";
import { write } from "./support/files.ts";
import { makeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";

const MEDDLER = path.join(import.meta.dir, "support/meddler.ts");

const place = () => {
  const { base, home } = makeMachine();
  const outside = path.join(base, "outside");
  write(path.join(outside, "far"), "far away\n");

  return {
    base,
    home,
    outside,
    kit: { home, data: home, disk: Effect.runSync(Disk) } satisfies Kit,
  };
};

const meddlesWith = (
  meddles: (world: ReturnType<typeof place>) => readonly string[]
) => {
  const world = place();
  let other: Bun.Subprocess<"ignore", "pipe", "inherit"> | undefined;

  beforeAll(() => {
    other = Bun.spawn([process.execPath, MEDDLER, ...meddles(world)], {
      stderr: "inherit",
      stdout: "pipe",
    });
  });

  afterAll(async () => {
    other?.kill();
    await other?.exited;
  });

  return {
    ...world,
    said: async () => await new Response(other?.stdout).text(),
  };
};

const putTop = (kit: Kit, at: string, i: number) => {
  const spot = { at, root: "home" } as const;

  const move: Move = {
    ...spot,
    path: at,
    saw: sawIn(lookAt(kit, spot)),
    put: {
      alone: false,
      kind: "top",
      orNothing: false,
      text: `${SOURCED_BY_DEVBOX}\nsource "/made-up/${i}"\n`,
    },
  };

  return carry(kit, move, { id: String(i), keepIn: ["before", String(i)] })
    .kind;
};

const untilSeen = (
  kinds: readonly string[],
  times: number,
  put: (i: number) => string
) => {
  const seen = new Map<string, number>();
  let i = 0;

  while (kinds.some((kind) => (seen.get(kind) ?? 0) < times)) {
    const kind = put(i);
    seen.set(kind, (seen.get(kind) ?? 0) + 1);
    i += 1;
  }

  return i;
};

const savedIn = (kit: Kit, at: string) => {
  const there = lookAt(kit, { at, root: "home" });

  return there.kind === "file"
    ? topOf(there.bytes).own.toString("utf-8")
    : "none";
};

const TIMES = 150;

const Counted = Schema.Struct({ gone: Schema.Int });

describe.skipIf(process.platform !== "linux")(
  "a folder that is swapped with a link again and again",
  () => {
    const { kit, outside } = meddlesWith(({ home, ...world }) => {
      const folder = path.join(home, ".made-up");
      const link = path.join(home, "link");
      mkdirSync(folder, { mode: 0o700 });
      symlinkSync(world.outside, link);

      return ["swap", folder, link];
    });

    test("leads nothing outside home", () => {
      const before = filesIn(outside);

      untilSeen(["done", "left"], TIMES, (i) =>
        putTop(kit, `.made-up/file-${i}`, i)
      );

      expect(filesIn(outside)).toEqual(before);
    });
  }
);

describe("a file that is a link every other moment", () => {
  const { kit, outside } = meddlesWith((world) => [
    "link",
    path.join(world.home, ".zshrc"),
    path.join(world.outside, "far"),
  ]);

  test("is never written through", () => {
    const before = filesIn(outside);

    untilSeen(["done"], TIMES, (i) => putTop(kit, ".zshrc", i));

    expect(filesIn(outside)).toEqual(before);
  });
});

describe("an editor that saves again and again", () => {
  const { base, kit, said } = meddlesWith((world) => [
    "save",
    path.join(world.home, ".zshrc"),
    path.join(world.base, "stop"),
  ]);

  test("loses no save to devbox", async () => {
    const saves = new Set<string>();
    let done = 0;

    let i = 0;

    while (done < TIMES || saves.size < TIMES) {
      i += 1;
      done += putTop(kit, ".zshrc", i) === "done" ? 1 : 0;
      saves.add(savedIn(kit, ".zshrc"));
    }

    write(path.join(base, "stop"));

    expect(readJson(Counted, await said())).toEqual({ gone: 0 });
  });
});
