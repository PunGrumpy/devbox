import { dlopen, FFIType, ptr } from "bun:ffi";
import {
  closeSync,
  constants,
  openSync,
  readdirSync,
  statfsSync,
} from "node:fs";
import type { Stats } from "node:fs";

import type { Reason } from "@devbox/machine/storage.ts";

import { itself, orNull } from "./folder.ts";
import type { Reading, Task } from "./walk.ts";

declare const self: Worker;

const { i32, i64, u32, u64 } = FFIType;

const libc = orNull(
  () =>
    dlopen("libc.so.6", {
      ioctl: { args: [i32, u64, FFIType.ptr], returns: i32 },
      setpriority: { args: [i32, u32, i32], returns: i32 },
      syscall: { args: [i64, i64, i64, i64], returns: i64 },
    }).symbols
);

const LOWEST = 19;

const IOPRIO_SET = process.arch === "arm64" ? 30 : 251;

const IDLE = 3 * 2 ** 13;

libc?.setpriority(0, 0, LOWEST);

libc?.syscall(IOPRIO_SET, 1, 0, IDLE);

const FIEMAP = 0xc0_20_66_0b;

const EXTENTS = 64;

const HEADER = 32;

const EXTENT = 56;

const SHARED = 0x20_00;

const LAST = 1;

const map = new DataView(new ArrayBuffer(HEADER + EXTENT * EXTENTS));

const mapAt = ptr(map.buffer);

const END = 2n ** 64n - 1n;

const has = (flags: number, flag: number) => Math.floor(flags / flag) % 2 === 1;

const ownExtents = (fd: number) => {
  let own = 0;
  let from = 0n;

  for (;;) {
    map.setBigUint64(0, from, true);
    map.setBigUint64(8, END - from, true);
    map.setBigUint64(16, 0n, true);
    map.setUint32(24, EXTENTS, true);

    if (libc?.ioctl(fd, FIEMAP, mapAt) !== 0) {
      return 0;
    }

    const found = map.getUint32(20, true);

    for (let i = 0; i < found; i += 1) {
      const at = HEADER + i * EXTENT;
      const length = map.getBigUint64(at + 16, true);
      const flags = map.getUint32(at + 40, true);
      own += has(flags, SHARED) ? 0 : Number(length);
      from = map.getBigUint64(at, true) + length;

      if (has(flags, LAST)) {
        return own;
      }
    }

    if (found === 0) {
      return own;
    }
  }
};

const NOT_READ = -1;

const LOOK = constants.O_RDONLY + constants.O_NOFOLLOW + constants.O_NONBLOCK;

const BLOCK = 512;

const EXT = 0xef_53;

const TMPFS = 0x1_02_19_94;

const canShare = (dir: string) => {
  const type = orNull(() => statfsSync(dir).type);

  return type !== EXT && type !== TMPFS;
};

const ownBytes = (file: string, whole: number) => {
  const fd = whole === 0 ? null : orNull(() => openSync(file, LOOK));

  if (fd === null) {
    return 0;
  }

  try {
    return Math.min(ownExtents(fd), whole);
  } finally {
    closeSync(fd);
  }
};

const TRIES = 64;

const SPREAD = 0x9e_37_79_b1;

const isFirstToOpen = (opened: BigInt64Array, inode: number) => {
  const start = Math.abs(Math.imul(inode % 2 ** 32, SPREAD));

  for (let i = 0; i < TRIES; i += 1) {
    const at = (start + i) % opened.length;
    const was = Atomics.compareExchange(opened, at, 0n, BigInt(inode));

    if (was === 0n || was === BigInt(inode)) {
      return was === 0n;
    }
  }

  return true;
};

interface Named {
  readonly links: number;
  seen: number;
  readonly bytes: number;
}

const PNPM_INDEX = "-index.json";

const makeTally = ({ dirs: [first = "/"], how, opened }: Task) => {
  const table = opened === null ? null : new BigInt64Array(opened);
  const shares = how !== "size" && canShare(first);
  const many = new Map<number, Named>();
  let alone = 0;

  const bytesOf = (file: string, { blocks }: Stats) =>
    shares ? ownBytes(file, blocks * BLOCK) : blocks * BLOCK;

  const addNamed = (file: string, stat: Stats) => {
    const known = many.get(stat.ino);

    if (known === undefined && table !== null) {
      many.set(stat.ino, {
        links: stat.nlink,
        seen: 1,
        bytes: isFirstToOpen(table, stat.ino) ? bytesOf(file, stat) : NOT_READ,
      });
    } else if (known !== undefined) {
      known.seen += 1;
    }
  };

  const addSize = (file: string, stat: Stats) => {
    if (!many.has(stat.ino)) {
      many.set(stat.ino, { links: Infinity, seen: 1, bytes: NOT_READ });
      alone += bytesOf(file, stat);
    }
  };

  const addFile = (file: string) => {
    const stat =
      how === "single" && file.endsWith(PNPM_INDEX) ? null : itself(file);

    if (stat === null) {
      return;
    }

    if (stat.nlink === 1) {
      alone += bytesOf(file, stat);
    } else if (how === "size") {
      addSize(file, stat);
    } else if (how !== "single") {
      addNamed(file, stat);
    }
  };

  const addFolder = ({ blocks }: Stats) => {
    if (how === "whole" || how === "size") {
      alone += blocks * BLOCK;
    }
  };

  const ended = () => {
    const rows: number[] = [];

    for (const [inode, { bytes, links, seen }] of many) {
      if (seen >= links && bytes !== NOT_READ) {
        alone += bytes;
      } else if (how !== "size") {
        rows.push(inode, links, seen, bytes);
      }
    }

    return { alone, many: new Float64Array(rows) };
  };

  return { addFile, addFolder, ended };
};

const read = (task: Task) => {
  const [first = "/"] = task.dirs;
  const device = itself(first)?.dev ?? 0;
  const skipped = new Set(task.skip);
  const tally = makeTally(task);
  const left = [...task.dirs];
  let trouble: Reason | null = null;

  const readFolder = (dir: string) => {
    const stat = itself(dir);
    const entries = orNull(() => readdirSync(dir, { withFileTypes: true }));

    if (stat === null || entries === null) {
      return "unsure";
    }

    if (stat.dev !== device) {
      return "mounted";
    }

    tally.addFolder(stat);

    for (const entry of entries) {
      const file = `${dir}/${entry.name}`;

      if (!entry.isDirectory()) {
        tally.addFile(file);
      } else if (!skipped.has(file)) {
        left.push(file);
      }
    }

    return stat.uid !== task.uid && entries.length > 0 ? "not-yours" : null;
  };

  while (left.length > 0) {
    const found = readFolder(left.pop() ?? first);
    trouble ??= found;
  }

  return {
    ...tally.ended(),
    device,
    trouble,
    item: task.item,
  } satisfies Reading;
};

self.addEventListener("message", ({ data }: MessageEvent<Task>) => {
  const reading = read(data);
  self.postMessage(reading, [reading.many.buffer]);
});
