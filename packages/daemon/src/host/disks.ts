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
  "cramfs",
  "devpts",
  "devtmpfs",
  "efivarfs",
  "erofs",
  "fuse.gvfsd-fuse",
  "fuse.lxcfs",
  "fuse.portal",
  "fuse.snapfuse",
  "fusectl",
  "hugetlbfs",
  "iso9660",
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

const isImage = (fs: string) =>
  VIRTUAL.has(fs) || fs.startsWith("fuse.squashfuse");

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
 * share: none of the kernel's own, such as `proc`, `tmpfs` or `overlay`, and no image that is always
 * full, such as a CD's. A mount another one covers is not seen, so its size cannot be read. A device
 * mounted twice is listed once, where it was mounted first.
 */
export const mountsOf = (table: string) => {
  const byDevice = new Map<string, Mounted>();

  const all = table.split("\n").flatMap(mountedOf);
  const top = new Map(all.map((m) => [m.mount, m]));

  for (const m of all) {
    if (top.get(m.mount) === m && !isImage(m.fs) && !byDevice.has(m.device)) {
      byDevice.set(m.device, m);
    }
  }

  return [...byDevice.values()];
};

const DISK_READ = "3 seconds";

const AT_ONCE = 16;

/** The most disks devboxd sends, so a machine with hundreds of mounts still fits in a frame. */
export const MOST_DISKS = 64;

/**
 * The disks mounted here, largest first, and the largest `MOST_DISKS` of them alone, each with its
 * size and what is used of it. A mount whose size cannot be read within a few seconds, such as a
 * network share that hangs, or is 0, is left out. Null on a machine with no mount table, which
 * cannot tell.
 */
export const disksHere = Effect.gen(function* () {
  const host = yield* Host;
  const fs = yield* FileSystem.FileSystem;

  const table = yield* fs
    .readFileString(path.join(host.rootDir, "proc", "mounts"))
    .pipe(Effect.option);

  if (Option.isNone(table)) {
    return null;
  }

  const sized = yield* Effect.forEach(
    mountsOf(table.value),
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
    { concurrency: AT_ONCE }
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
