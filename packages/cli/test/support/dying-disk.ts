import { Disk } from "@devbox/machine/safe-folder.ts";
import type { DiskCalls } from "@devbox/machine/safe-folder.ts";
import { Effect } from "effect";
import { constVoid } from "effect/Function";

const usual = Effect.runSync(Disk);

/**
 * This computer's disk, which does `calls` more steps and then nothing at all, as when a run is killed
 * there. `steps` says how many it was asked for. `before` runs ahead of each,
 * and `real` is the disk behind it.
 */
export const dyingDisk = (
  calls = Number.POSITIVE_INFINITY,
  before: (step: number) => void = constVoid,
  real: DiskCalls = usual
) => {
  let steps = 0;

  const step =
    <Args extends readonly unknown[], A>(call: (...args: Args) => A) =>
    (...args: Args) => {
      if (steps >= calls) {
        throw new Error("the power went off");
      }

      steps += 1;
      before(steps);

      return call(...args);
    };

  return {
    disk: {
      create: step(real.create),
      link: step(real.link),
      makeFolder: step(real.makeFolder),
      removeFolder: step(real.removeFolder),
      rename: step(real.rename),
      symlink: step(real.symlink),
      sync: step(real.sync),
      unlink: step(real.unlink),
      write: step(real.write),
    } satisfies DiskCalls,
    steps: () => steps,
  };
};

/** The disk `real`, which is full at the write numbered `at`, from 0, and has room again after it. */
export const fullDisk = (at: number, real: DiskCalls = usual) => {
  let writes = 0;

  const once =
    <Args extends readonly unknown[], A>(call: (...args: Args) => A) =>
    (...args: Args) => {
      writes += 1;

      if (writes === at + 1) {
        throw Object.assign(new Error("ENOSPC"), { code: "ENOSPC" });
      }

      return call(...args);
    };

  return {
    disk: {
      ...real,
      create: once(real.create),
      makeFolder: once(real.makeFolder),
      rename: once(real.rename),
      symlink: once(real.symlink),
      write: once(real.write),
    } satisfies DiskCalls,
    steps: () => writes,
  };
};
