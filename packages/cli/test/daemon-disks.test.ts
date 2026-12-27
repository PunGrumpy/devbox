import { describe, expect, test } from "bun:test";

import { disksHere, MOST_DISKS } from "@devbox/daemon/host/disks.ts";
import { swapHere } from "@devbox/daemon/host/swap.ts";
import { Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";

import { makeMachine } from "./support/host.ts";
import { writeRoot } from "./support/proc.ts";
import { runWith } from "./support/run.ts";

const MOUNTS = [
  "sysfs /sys sysfs rw,nosuid,nodev,noexec,relatime 0 0",
  "proc /proc proc rw,nosuid,nodev,noexec,relatime 0 0",
  "udev /dev devtmpfs rw,nosuid,relatime,size=4013452k,nr_inodes=1003363,mode=755,inode64 0 0",
  "devpts /dev/pts devpts rw,nosuid,noexec,relatime,gid=5,mode=620,ptmxmode=000 0 0",
  "tmpfs /run tmpfs rw,nosuid,nodev,noexec,relatime,size=806628k,mode=755,inode64 0 0",
  "/dev/vda1 / ext4 rw,relatime,discard,errors=remount-ro 0 0",
  "securityfs /sys/kernel/security securityfs rw,nosuid,nodev,noexec,relatime 0 0",
  "cgroup2 /sys/fs/cgroup cgroup2 rw,nosuid,nodev,noexec,relatime,nsdelegate,memory_recursiveprot 0 0",
  "/dev/loop0 /snap/core22/1663 squashfs ro,nodev,relatime,errors=continue,threads=single 0 0",
  "/dev/vda15 /boot/efi vfat rw,relatime,fmask=0077,dmask=0077,codepage=437,iocharset=iso8859-1,shortname=mixed,errors=remount-ro 0 0",
  "/dev/vdb /srv/backup\\040disk xfs rw,relatime,attr2,inode64,logbufs=8,logbsize=32k,noquota 0 0",
  "/dev/vda1 /var/lib/docker ext4 rw,relatime,discard,errors=remount-ro 0 0",
  "overlay /var/lib/docker/overlay2/4f1c/merged overlay rw,relatime,lowerdir=/var/lib/docker/overlay2/l/ABC 0 0",
  "lxcfs /var/lib/lxcfs fuse.lxcfs rw,nosuid,nodev,relatime,user_id=0,group_id=0,allow_other 0 0",
  "/dev/vdc /mnt/empty ext4 rw,relatime 0 0",
  "",
].join("\n");

const ROOT = { total: 100_000_000_000, used: 61_000_000_000 };
const EFI = { total: 104_000_000, used: 6_000_000 };
const BACKUP = { total: 2_000_000_000_000, used: 1_250_000_000_000 };

describe("devboxd's disks", () => {
  test("are the real filesystems in the mount table, each device once, largest first, with their bytes", async () => {
    const m = makeMachine();
    writeRoot(m, "proc/mounts", MOUNTS);
    m.disks.set("/", ROOT);
    m.disks.set("/boot/efi", EFI);
    m.disks.set("/srv/backup disk", BACKUP);
    m.disks.set("/var/lib/docker", ROOT);
    m.disks.set("/var/lib/docker/overlay2/4f1c/merged", ROOT);

    const { value } = await runWith(m, disksHere);

    expect(value).toEqual([
      { mount: "/srv/backup disk", device: "/dev/vdb", fs: "xfs", ...BACKUP },
      { mount: "/", device: "/dev/vda1", fs: "ext4", ...ROOT },
      { mount: "/boot/efi", device: "/dev/vda15", fs: "vfat", ...EFI },
    ]);
  });

  test("are the largest MOST_DISKS of hundreds", async () => {
    const m = makeMachine();
    const mounts = Array.from({ length: 200 }, (_, i) => `/srv/share-${i}`);
    writeRoot(
      m,
      "proc/mounts",
      mounts
        .map((mount, i) => `share-${i}:/export ${mount} nfs4 rw 0 0`)
        .join("\n")
    );

    for (const [i, mount] of mounts.entries()) {
      m.disks.set(mount, {
        total: 1_000_000_000 * (((i * 37) % 200) + 1),
        used: 0,
      });
    }

    const { value } = await runWith(m, disksHere);

    expect(value).toHaveLength(MOST_DISKS);
    expect(value?.map(({ total }) => total / 1_000_000_000)).toEqual(
      Array.from({ length: MOST_DISKS }, (_, i) => 200 - i)
    );
  });

  test("leave out a mount that hangs, after a few seconds, and keep the others", async () => {
    const m = makeMachine();
    writeRoot(m, "proc/mounts", MOUNTS);
    m.disks.set("/", ROOT);
    m.disks.set("/boot/efi", EFI);
    m.hungDisks.add("/srv/backup disk");

    const { value } = await runWith(
      m,
      Effect.gen(function* () {
        const reading = yield* Effect.forkChild(disksHere);

        for (let s = 0; s < 60 && reading.pollUnsafe() === undefined; s += 1) {
          yield* TestClock.adjust("1 second");
          yield* TestClock.withLive(Effect.sleep("5 millis"));
        }

        return yield* Fiber.join(reading);
      }).pipe(Effect.provide(TestClock.layer()))
    );

    expect(value).toEqual([
      { mount: "/", device: "/dev/vda1", fs: "ext4", ...ROOT },
      { mount: "/boot/efi", device: "/dev/vda15", fs: "vfat", ...EFI },
    ]);
  });

  test("are not told on a machine with no mount table, such as a Mac", async () => {
    const m = makeMachine({ platform: "darwin" });
    m.disks.set("/", ROOT);

    const { value } = await runWith(m, disksHere);

    expect(value).toBeNull();
  });

  test("leave out a CD's image, which is always full, and a mount another one covers", async () => {
    const m = makeMachine();
    writeRoot(
      m,
      "proc/mounts",
      [
        "/dev/vda1 / ext4 rw,relatime 0 0",
        "/dev/sr0 /media/seed iso9660 ro,relatime 0 0",
        "/dev/vdb /srv xfs rw,relatime 0 0",
        "tmpfs /srv tmpfs rw,relatime 0 0",
        "",
      ].join("\n")
    );
    m.disks.set("/", ROOT);
    m.disks.set("/media/seed", EFI);
    m.disks.set("/srv", BACKUP);

    const { value } = await runWith(m, disksHere);

    expect(value?.map(({ mount }) => mount)).toEqual(["/"]);
  });
});

describe("devboxd's swap", () => {
  test("is what /proc/meminfo gives, in bytes", async () => {
    const m = makeMachine();
    writeRoot(
      m,
      "proc/meminfo",
      [
        "MemTotal:        8040896 kB",
        "MemFree:          512344 kB",
        "MemAvailable:    5123456 kB",
        "SwapCached:         1024 kB",
        "SwapTotal:       2097148 kB",
        "SwapFree:        1572860 kB",
        "Dirty:               132 kB",
        "",
      ].join("\n")
    );

    const { value } = await runWith(m, swapHere);

    expect(value).toEqual({
      total: 2_097_148 * 1024,
      used: (2_097_148 - 1_572_860) * 1024,
    });
  });

  test("is null on a machine with none, and on one with no /proc", async () => {
    const none = makeMachine();
    writeRoot(
      none,
      "proc/meminfo",
      "MemTotal:        8040896 kB\nSwapTotal:             0 kB\nSwapFree:              0 kB\n"
    );

    const [withNone, withoutProc] = await Promise.all([
      runWith(none, swapHere),
      runWith(makeMachine({ platform: "darwin" }), swapHere),
    ]);

    expect([withNone.value, withoutProc.value]).toEqual([null, null]);
  });
});
