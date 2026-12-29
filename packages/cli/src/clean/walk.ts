import type { Reason } from "@devbox/machine/storage.ts";
import { Effect } from "effect";

/**
 * What becomes of the files of an item. `whole`: they go, with their folders. `files`: they go and
 * the folders stay. `single`: only those with no second name go, and no index of pnpm's. `size`:
 * nothing goes, and it is asked for what it takes on the disk.
 */
export type How = "whole" | "files" | "single" | "size";

export interface Item {
  readonly dirs: readonly string[];
  readonly how: How;
  readonly skip?: readonly string[];
}

export interface Task extends Required<Item> {
  readonly item: number;
  readonly uid: number;
  /** Which files with many names a worker has opened, or null to count none of them. */
  readonly opened: SharedArrayBuffer | null;
}

export interface Reading {
  readonly item: number;
  readonly alone: number;
  readonly device: number;
  readonly trouble: Reason | null;
  /** Four numbers for each file with a name elsewhere: inode, links, names seen, and bytes, or -1. */
  readonly many: Float64Array<ArrayBuffer>;
}

/** Bytes that come back only when all of `owners` go. */
export interface Shared {
  readonly owners: readonly number[];
  readonly bytes: number;
}

export interface Measured {
  /** For each item in the order asked. `alone` is null where the time was up. */
  readonly items: readonly {
    readonly alone: number | null;
    readonly trouble: Reason | null;
  }[];
  readonly shared: readonly Shared[];
  readonly partial: boolean;
}

interface File {
  readonly links: number;
  seen: number;
  bytes: number;
  owners: number;
}

const COLUMNS = 4;

const makeTable = () => {
  const devices = new Map<number, Map<number, File>>();
  const sets: (readonly number[])[] = [[]];
  const larger = new Map<string, number>();

  const withOwner = (set: number, item: number) => {
    const key = `${set}+${item}`;
    const known = larger.get(key);

    if (known !== undefined) {
      return known;
    }

    larger.set(key, sets.length);

    return sets.push([...(sets[set] ?? []), item]) - 1;
  };

  const add = ({ device, item, many }: Reading) => {
    const files = devices.get(device) ?? new Map<number, File>();
    devices.set(device, files);

    for (let at = 0; at < many.length; at += COLUMNS) {
      const [inode = 0, links = 0, seen = 0, bytes = 0] = many.subarray(
        at,
        at + COLUMNS
      );

      const file = files.get(inode) ?? { links, seen: 0, bytes: 0, owners: 0 };
      files.set(inode, file);
      file.seen += seen;
      file.bytes = Math.max(file.bytes, bytes);
      file.owners = withOwner(file.owners, item);
    }
  };

  const shared = () => {
    const sums = new Map<string, number>();

    for (const files of devices.values()) {
      for (const { bytes, links, owners, seen } of files.values()) {
        if (seen >= links && bytes > 0) {
          const key = (sets[owners] ?? []).toSorted((a, b) => a - b).join(",");
          sums.set(key, (sums.get(key) ?? 0) + bytes);
        }
      }
    }

    return [...sums].map(
      ([key, bytes]) =>
        ({ bytes, owners: key.split(",").map(Number) }) satisfies Shared
    );
  };

  return { add, shared };
};

const SLOTS = 2 ** 22;

const SLOT = 8;

const LITTLE_MEMORY = 2 ** 30;

const WORKERS = 2;

const LONGEST_MS = 5 * 60 * 1000;

export interface Limits {
  /** The memory this machine has free. With little of it, a file with many names counts for nothing. */
  readonly memory: number;
  readonly uid: number;
  readonly longestMs?: number;
}

const measureWith = async (
  items: readonly Item[],
  { longestMs = LONGEST_MS, memory, uid }: Limits
) => {
  const isTight = memory < LITTLE_MEMORY;
  const opened = isTight ? null : new SharedArrayBuffer(SLOTS * SLOT);
  const table = makeTable();
  const read = new Map<number, Reading>();
  const ended = Promise.withResolvers<null>();
  const clock = setTimeout(ended.resolve, longestMs, null);
  let next = 0;

  const work = async (worker: Worker) => {
    const { promise, resolve } = Promise.withResolvers<null>();

    const give = () => {
      const item = next;
      const asked = items[item];
      next += 1;

      if (asked === undefined) {
        resolve(null);
      } else {
        worker.postMessage(
          { skip: [], ...asked, item, opened, uid } satisfies Task,
          []
        );
      }
    };

    worker.addEventListener("message", ({ data }: MessageEvent<Reading>) => {
      read.set(data.item, data);
      table.add(data);
      give();
    });
    worker.addEventListener("error", give);
    give();
    await promise;
  };

  const workers = Array.from(
    { length: isTight ? 1 : WORKERS },
    () => new Worker(new URL("walk-worker.ts", import.meta.url).href)
  );

  try {
    await Promise.race([Promise.all(workers.map(work)), ended.promise]);
  } finally {
    clearTimeout(clock);

    for (const worker of workers) {
      worker.terminate();
    }
  }

  return {
    items: items.map((_, item) => ({
      alone: read.get(item)?.alone ?? null,
      trouble: read.get(item)?.trouble ?? null,
    })),
    shared: table.shared(),
    partial: read.size < items.length,
  } satisfies Measured;
};

/**
 * Reads what comes back when items go, and never more than the truth: a file counts once every name
 * it has goes, and only for the blocks no other file shares. It runs at the lowest priority, and
 * stops after five minutes with what it has.
 */
export const measure = (items: readonly Item[], limits: Limits) =>
  Effect.promise(async () => await measureWith(items, limits));
