import type { Inventory } from "@devbox/machine/inventory.ts";
import type { Machine, Snapshot } from "@devbox/machine/snapshot.ts";

/** A machine, with the disks its latest inventory holds where its devboxd sent one. */
export type DiskedMachine = Machine & {
  readonly host?: Pick<Inventory, "disks">;
};

/** A snapshot whose machines come with their disks. */
export type DiskedSnapshot = Omit<Snapshot, "machines"> & {
  readonly machines: readonly DiskedMachine[];
};

const NEVER_WRITTEN: ReadonlySet<string> = new Set([
  "cramfs",
  "erofs",
  "iso9660",
  "squashfs",
  "udf",
]);

const PERCENT = 100;

const ROOT = "/";

const MOUNTED = "disk:";

/** How full a disk is as a whole percent, or null when it has no size. */
export const fullness = ({
  total,
  used,
}: {
  readonly total: number;
  readonly used: number;
}) => (total > 0 ? Math.round((used / total) * PERCENT) : null);

/**
 * One disk the hub watches. `mount` is where it is mounted, or null for the one disk a spoke
 * reports, which holds the home directory and has no mount to name. `percent` is null for a disk
 * that reports no size, and `size` is its bytes.
 */
export interface Watched {
  readonly mount: string | null;
  readonly size: number;
  readonly percent: number | null;
}

const oncePerMount = (disks: Inventory["disks"]) => [
  ...new Map(disks.map((disk) => [disk.mount, disk])).values(),
];

/**
 * Every disk of a machine the hub watches: all the ones its devboxd reports, or the one its spoke
 * reports where no devboxd has, or where devboxd reports none it can watch. A read only filesystem
 * is left out, since it is full from the moment it is mounted and nothing empties it. Two devices
 * mounted at one place are one disk, since only the last of them can be written to.
 */
export const watchedDisks = ({
  host,
  vitals,
}: Pick<DiskedMachine, "host" | "vitals">) => {
  const reported = oncePerMount(host?.disks ?? [])
    .filter(({ fs }) => !NEVER_WRITTEN.has(fs))
    .map(
      ({ mount, total, used }) =>
        ({
          mount,
          percent: fullness({ total, used }),
          size: total,
        }) satisfies Watched
    );

  if (reported.length > 0) {
    return reported;
  }

  return vitals === null
    ? []
    : [
        {
          mount: null,
          percent: fullness(vitals.disk),
          size: vitals.disk.total,
        } satisfies Watched,
      ];
};

/**
 * What the hub keeps what it said about one disk under. The root and the one disk a spoke reports
 * both keep the plain `disk`, so a hub that updates does not say again what it has already said.
 */
export const diskKey = ({ mount }: Pick<Watched, "mount">) =>
  mount === null || mount === ROOT ? "disk" : `${MOUNTED}${mount}`;

/** The mount `diskKey` gave `key` for, or null where it is the root or no disk's. */
export const mountIn = (key: string) =>
  key.startsWith(MOUNTED) ? key.slice(MOUNTED.length) : null;

/** The fullest of `disks`, the first of them where several are as full, or null when none has a size. */
export const fullestDisk = (disks: readonly Watched[]) => {
  let fullest: {
    readonly mount: string | null;
    readonly percent: number;
  } | null = null;

  for (const { mount, percent } of disks) {
    if (percent !== null && (fullest === null || percent > fullest.percent)) {
      fullest = { mount, percent };
    }
  }

  return fullest;
};

/**
 * `disks` with the one the vitals measure as full as the vitals say. A machine sends its vitals and
 * its inventory apart, so an inventory that stopped coming would otherwise hold that disk at its
 * last figure for ever. The vitals name no mount, so the disk is the one of their size, and where
 * several are, none is changed.
 */
export const measuredAgain = (
  disks: Inventory["disks"],
  vitals: Machine["vitals"]
) => {
  const same = oncePerMount(
    disks.filter(({ total }) => total === vitals?.disk.total)
  );

  return vitals === null || same.length !== 1
    ? disks
    : disks.map((disk) =>
        disk.mount === same[0]?.mount
          ? { ...disk, used: vitals.disk.used }
          : disk
      );
};
