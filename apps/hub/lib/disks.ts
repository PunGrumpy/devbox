import { usedText } from "@/lib/disk-size";
import { swapOf } from "@/lib/host";
import { meter, shareOf } from "@/lib/machines";
import type { Host, Machine } from "@/lib/machines";

const NEVER_WRITTEN: ReadonlySet<string> = new Set([
  "cramfs",
  "erofs",
  "iso9660",
  "squashfs",
  "udf",
]);

const ROOT = "/";

const HOME = "Home directory";

const collator = new Intl.Collator("en", { numeric: true });

/**
 * One disk a machine reports. `mount` is where it is mounted, or null for the one disk a spoke
 * reports, which holds the home directory and has no mount to name. `label` is what the page calls
 * it, and `total` and `used` are its bytes.
 */
export interface MachineDisk {
  readonly label: string;
  readonly meter: ReturnType<typeof meter>;
  readonly mount: string | null;
  readonly total: number;
  readonly used: number;
}

/**
 * Every disk of a host, the root first and then by where each is mounted. A read only filesystem,
 * such as a mounted image or a snap, is left out: it is full the moment it is mounted and nothing
 * anybody does will empty it. A network share is kept, since what fills a share can be deleted.
 */
export const disksOf = ({ disks }: Pick<Host, "disks">) =>
  disks
    .filter(({ fs }) => !NEVER_WRITTEN.has(fs))
    .toSorted(
      (left, right) =>
        Number(right.mount === ROOT) - Number(left.mount === ROOT) ||
        collator.compare(left.mount, right.mount)
    )
    .map(
      (disk) =>
        ({
          label: disk.mount,
          meter: meter("disk", shareOf(disk), usedText(disk)),
          mount: disk.mount,
          total: disk.total,
          used: disk.used,
        }) satisfies MachineDisk
    );

/**
 * Every disk a machine has: what devboxd read, the root first, or else the disk that holds the home
 * directory from the spoke's report. With them the swap devboxd read, undefined without devboxd.
 * Null for a machine that sent neither.
 */
export const storageOf = ({
  host,
  vitals,
}: Pick<Machine, "host" | "vitals">) => {
  const read = host === undefined ? [] : disksOf(host);

  const disks =
    read.length > 0 || vitals === null
      ? read
      : [
          {
            label: HOME,
            meter: meter("disk", shareOf(vitals.disk), usedText(vitals.disk)),
            mount: null,
            total: vitals.disk.total,
            used: vitals.disk.used,
          } satisfies MachineDisk,
        ];

  return disks.length === 0
    ? null
    : { disks, swap: host === undefined ? undefined : swapOf(host) };
};

/** The fullest of `disks`, the first of them where several are as full, or null when there are none. */
export const fullestDisk = (disks: readonly MachineDisk[]) => {
  let fullest: MachineDisk | null = null;

  for (const disk of disks) {
    if (fullest === null || disk.meter.fill > fullest.meter.fill) {
      fullest = disk;
    }
  }

  return fullest;
};

/**
 * Where a disk is mounted, for a machine that has more than one, or null for a machine with one
 * disk, which the page already calls its disk.
 */
export const mountNamed = (disks: readonly MachineDisk[], disk: MachineDisk) =>
  disks.length > 1 ? disk.mount : null;
