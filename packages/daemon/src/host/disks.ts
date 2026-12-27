import path from "node:path";

import { Host } from "@devbox/machine/host.ts";
import type { Disk } from "@devbox/machine/inventory.ts";
import { Effect, FileSystem, Option } from "effect";

const VIRTUAL = new Set([
  "autofs",
  "binfmt_misc",
  "bpf",
  "cgroup",
  "cgroup2",
  "configfs",
  "debugfs",
  "devpts",
  "devtmpfs",
  "efivarfs",
  "fuse.gvfsd-fuse",
  "fuse.lxcfs",
  "fuse.portal",
  "fuse.snapfuse",
  "fusectl",
  "hugetlbfs",
  "mqueue",
  "nfsd",
  "nsfs",
  "overlay",
  "proc",
  "pstore",
  "ramfs",
  "rootfs",
  "rpc_pipefs",
  "securityfs",
  "selinuxfs",
  "squashfs",
  "sysfs",
  "tmpfs",
  "tracefs",
]);

const ESCAPED = /\\(?<octal>[0-7]{3})/gu;

const unescaped = (field: string) =>
  field.replaceAll(ESCAPED, (_, octal: string) =>
    String.fromCodePoint(Number.parseInt(octal, 8))
  );

interface Mounted {
  readonly device: string;
  readonly mount: string;
  readonly fs: string;
}

const mountedOf = (line: string) => {
  const [device, mount, fs] = line.split(" ");

  return device === undefined || mount === undefined || fs === undefined
    ? []
    : [
        {
          fs,
          device: unescaped(device),
          mount: unescaped(mount),
        } satisfies Mounted,
      ];
};

/**
 * The filesystems in a mount table, as `/proc/mounts` lists them, that hold files on a disk or a
 * share: none of the kernel's own, such as `proc`, `tmpfs` or `overlay`. A device mounted twice is
 * listed once, where it was mounted first.
 */
export const mountsOf = (table: string) => {
  const byDevice = new Map<string, Mounted>();

  for (const m of table.split("\n").flatMap(mountedOf)) {
    if (!VIRTUAL.has(m.fs) && !byDevice.has(m.device)) {
      byDevice.set(m.device, m);
    }
  }

  return [...byDevice.values()];
};

const DISK_READ = "3 seconds";

/** The most disks devboxd sends, so a machine with hundreds of mounts still fits in a frame. */
export const MOST_DISKS = 64;

/**
 * The disks mounted here, largest first, and the largest `MOST_DISKS` of them alone, each with its
 * size and what is used of it. A mount whose size cannot be read within a few seconds, such as a
 * network share that hangs, or is 0, is left out, and a machine with no mount table has none.
 */
export const disksHere = Effect.gen(function* () {
  const host = yield* Host;
  const fs = yield* FileSystem.FileSystem;

  const table = yield* fs
    .readFileString(path.join(host.rootDir, "proc", "mounts"))
    .pipe(Effect.option);

  const mounted = Option.match(table, { onNone: () => [], onSome: mountsOf });

  const sized = yield* Effect.forEach(
    mounted,
    (m) =>
      host.diskOf(m.mount, m.fs).pipe(
        Effect.timeoutOption(DISK_READ),
        Effect.map((bytes) =>
          Option.map(
            Option.flatten(bytes),
            (b) => ({ ...m, ...b }) satisfies Disk
          )
        )
      ),
    { concurrency: "unbounded" }
  );

  return sized
    .flatMap(Option.toArray)
    .filter(({ total }) => total > 0)
    .toSorted(
      (a, b) =>
        b.total - a.total ||
        Number(a.mount > b.mount) - Number(a.mount < b.mount)
    )
    .slice(0, MOST_DISKS);
});
