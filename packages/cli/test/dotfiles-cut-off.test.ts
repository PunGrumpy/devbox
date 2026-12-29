import { expect, test } from "bun:test";
import { cpSync, existsSync, rmSync, symlinkSync } from "node:fs";
import path from "node:path";

import { seeded } from "./search/search.ts";
import {
  backOn,
  filesIn,
  givenBy,
  hubGives,
  keptOn,
  loadingOn,
  putFiles,
  putOn,
  statusOn,
} from "./support/dotfiles-machine.ts";
import { dotFile } from "./support/dotfiles.ts";
import { dyingDisk } from "./support/dying-disk.ts";
import { write } from "./support/files.ts";
import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import type { Result } from "./support/run.ts";

type Files = ReturnType<typeof filesIn>;

type Dying = ReturnType<typeof dyingDisk>;

const STARSHIP = path.join(import.meta.dir, "../shell/starship.toml");

const FIRST = [
  dotFile(".zshrc", "alias one='true'\n"),
  dotFile(".bashrc", "alias one='true'\n"),
  dotFile(".tmux.conf", "one\n"),
  dotFile(".vimrc", "one\n"),
  dotFile(".config/starship.toml", "one = 1\n"),
];

const SECOND = [
  dotFile(".zshrc", "alias two='true'\n"),
  dotFile(".profile", "alias two='true'\n"),
  dotFile(".tmux.conf", "two\n"),
  dotFile(".local/bin/two", "#!/bin/sh\n", { runs: true }),
];

const pick = [["~/.tmux.conf"]];

const pickNext = [["~/.profile"]];

const someoneElses = async () => {
  const m = makeMachine();
  write(path.join(m.home, ".zshrc"), "alias mine='true'\n");
  write(path.join(m.home, ".profile"), "alias mine='true'\n");
  write(path.join(m.home, ".tmux.conf"), "mine\n");
  write(path.join(m.home, ".config/made-up"), "mine\n");
  symlinkSync(STARSHIP, path.join(m.home, ".config/starship.toml"));
  hubGives(m, await givenBy(FIRST));

  return m;
};

const oneVersionOn = async () => {
  const m = await someoneElses();
  await putOn(m, { pick });
  hubGives(m, await givenBy(SECOND, { n: 2 }));

  return m;
};

const twoVersionsOn = async () => {
  const m = await oneVersionOn();
  await putOn(m, { pick: pickNext });

  return m;
};

interface Killed {
  readonly ready: () => Promise<FakeMachine>;
  readonly run: (m: FakeMachine, dying: Dying) => Promise<Result>;
  readonly what: string;
}

const RUNS: readonly [Killed, ...Killed[]] = [
  {
    ready: someoneElses,
    what: "a first use",
    run: async (m, { disk }) => await putOn(m, { disk, pick }),
  },
  {
    ready: oneVersionOn,
    what: "the use of the next version",
    run: async (m, { disk }) => await putOn(m, { disk, pick: pickNext }),
  },
  {
    ready: twoVersionsOn,
    what: "a way back",
    run: async (m, { disk }) => await backOn(m, { disk }),
  },
];

const again = (m: FakeMachine) => {
  const copy = path.join(m.base, "as-it-was");
  cpSync(m.home, copy, { recursive: true, verbatimSymlinks: true });

  return () => {
    rmSync(m.home, { recursive: true });
    cpSync(copy, m.home, { recursive: true, verbatimSymlinks: true });
  };
};

const aside = (file: string) => /\.devbox-[^/]*\.old$/u.test(file);

const brokenIn = (now: Files, before: Files, after: Files) => {
  const setAside = new Set(
    Object.entries(now).flatMap(([file, text]) =>
      aside(file) ? [`${path.dirname(file)} ${text}`] : []
    )
  );

  const files = new Set([...Object.keys(before), ...Object.keys(after)]);

  return [...files].filter((file) => {
    const said = [before[file], after[file]];

    return (
      !said.includes(now[file]) &&
      !(
        now[file] === undefined &&
        setAside.has(`${path.dirname(file)} ${before[file]}`)
      )
    );
  });
};

const readsWhatIsThere = (m: FakeMachine, now: Files) =>
  [".zshrc", ".bashrc", ".profile"].every(
    (file) =>
      now[file]?.includes(loadingOn(m, file)) !== true ||
      existsSync(keptOn(m, "current", file))
  );

const settled = async (m: FakeMachine) => {
  const { code, err } = await statusOn(m);

  return { code, err, files: filesIn(m.home) };
};

const LEAVES = 6;

test.each(
  RUNS.flatMap((run) =>
    Array.from({ length: LEAVES }, (_, part) => ({ ...run, part }))
  )
)(
  "$what that is killed at any step is finished by the next command, or never began ($part)",
  async ({ part, ready, run }) => {
    const m = await ready();
    const restore = again(m);
    const before = filesIn(m.home);
    const whole = dyingDisk();
    await run(m, whole);
    const after = filesIn(m.home);

    const killedAt = async (step: number) => {
      if (step >= whole.steps()) {
        return;
      }

      restore();
      const { code } = await run(m, dyingDisk(step));
      const now = filesIn(m.home);

      expect({ code, step, broken: brokenIn(now, before, after) }).toEqual({
        step,
        broken: [],
        code: 1,
      });
      expect(readsWhatIsThere(m, now)).toBe(true);

      const isBegun = existsSync(keptOn(m, "run.json"));
      const isOver = !isBegun && Bun.deepEquals(now, after);
      const end = await settled(m);

      expect({ step, code: end.code, files: end.files }).toEqual({
        step,
        code: 0,
        files: isBegun || isOver ? after : before,
      });
      expect(end.err.includes("finished a run")).toBe(isBegun);

      await killedAt(step + LEAVES);
    };

    await killedAt(part);
    expect(whole.steps()).toBeGreaterThan(40);
  }
);

test.each([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])(
  "a run killed again and again ends the same, and the way back too (seed %i)",
  async (seed) => {
    const random = seeded(seed);
    const { ready, run } = random.pick(RUNS);
    const m = await ready();
    const restore = again(m);
    const before = filesIn(m.home);
    const whole = dyingDisk();
    await run(m, whole);
    const after = filesIn(m.home);
    restore();
    await run(m, dyingDisk(random.int(whole.steps())));
    const isBegun = existsSync(keptOn(m, "run.json"));
    await statusOn(m, { disk: dyingDisk(random.int(30)).disk });
    await statusOn(m, { disk: dyingDisk(random.int(60)).disk });
    const { code, files } = await settled(m);

    expect(code).toBe(0);
    expect([before, after]).toContainEqual(files);
    expect(isBegun && !Bun.deepEquals(files, after)).toBe(false);
  }
);

test("a disk that is full says so, and the run goes on once there is room", async () => {
  const m = makeMachine();
  const { disk } = dyingDisk();

  const full = {
    ...disk,
    write: () => {
      throw Object.assign(new Error("no space left"), { code: "ENOSPC" });
    },
  };

  const { code, err } = await putFiles(m, FIRST, { disk: full });

  expect(code).toBe(1);
  expect(err).toContain("no room left on the disk");
  expect(filesIn(m.home)).toEqual({});
  await putFiles(m, FIRST);
  expect(Object.keys(filesIn(m.home))).toHaveLength(FIRST.length);
});
