import type { Report } from "@devbox/machine/fleet.ts";

import { enroll, take } from "../../src/hub/enroll.ts";
import { dropSent, keepHost, tick } from "../../src/hub/sample.ts";
import type { Attachment } from "../../src/hub/sample.ts";
import type { UsageNotice } from "../../src/hub/usage.ts";
import { memoryKv } from "../support/kv.ts";
import { usageSaid } from "./history.ts";
import { firstBroken } from "./search.ts";
import type { Random, Search } from "./search.ts";

const MACHINE = "edge-7";
const MINUTE_MS = 60_000;
const START = Date.parse("2026-12-02T10:00:00.000Z");
const PERCENT = 100;
const KEPT_CHECKS = 60;
const MOST_BLIND = 50;

const DISKS = [
  { mount: "/", fs: "ext4", size: 1000 },
  { mount: "/home", fs: "ext4", size: 2000 },
  { mount: "/srv/data", fs: "xfs", size: 3000 },
  { mount: "/mnt/copy", fs: "nfs4", size: 3000 },
  { mount: "/media/cd", fs: "iso9660", size: 4000 },
] as const;

const PERCENTS = [0, 60, 74, 75, 79, 80, 89, 90, 94, 95, 100] as const;

type Step =
  | { readonly do: "check"; readonly times: number }
  | {
      readonly do: "use";
      readonly at: number;
      readonly percents: readonly number[];
    }
  | { readonly do: "mount" | "over" | "home"; readonly at: number }
  | { readonly do: "power" | "inventory" | "join" };

const DOES = [
  "check",
  "check",
  "check",
  "check",
  "use",
  "use",
  "use",
  "mount",
  "over",
  "power",
  "inventory",
  "join",
] as const satisfies readonly Step["do"][];

const diskOf = (random: Random) => random.int(DISKS.length);

const STEPS: Readonly<Record<Step["do"], (random: Random) => Step>> = {
  check: (random) => ({ do: "check", times: random.pick([1, 1, 2, 3, 70]) }),
  use: (random) => ({
    do: "use",
    at: diskOf(random),
    percents: Array.from({ length: 1 + random.int(3) }, () =>
      random.pick(PERCENTS)
    ),
  }),
  mount: (random) => ({ do: "mount", at: 1 + random.int(DISKS.length - 1) }),
  over: (random) => ({ do: "over", at: diskOf(random) }),
  home: (random) => ({ do: "home", at: random.int(2) }),
  power: () => ({ do: "power" }),
  inventory: () => ({ do: "inventory" }),
  join: () => ({ do: "join" }),
};

interface Played {
  readonly at: number;
  percents: readonly number[];
  mounted: boolean;
  over: boolean;
  readonly size: number;
  read: number | null;
  known: boolean;
  named: boolean;
  run: number[];
  level: number;
  missed: number;
}

/**
 * The hub says a disk is filling once it held at a line for two checks, once for each line, and
 * once when it is back, for each disk a machine has and never for one it cannot write to. It holds
 * while others fill, when a disk is mounted twice, comes and goes, or its machine is offline, and
 * while a machine sends its vitals and no inventory, also one it never had: the disk in them is the
 * one of its size.
 */
export const disks: Search<Step> = {
  steps: (random) => [
    STEPS.home(random),
    ...Array.from({ length: 5 + random.int(20) }, () =>
      STEPS[random.pick(DOES)](random)
    ),
  ],

  broken: async (steps) => {
    const kv = memoryKv();
    take(kv, enroll(kv, MACHINE, START).code, START);

    const played = DISKS.map(({ size }, at) => {
      const disk: Played = {
        at,
        size,
        percents: [20],
        mounted: at === 0,
        over: false,
        read: null,
        known: false,
        named: false,
        run: [],
        level: 0,
        missed: 0,
      };

      return disk;
    });

    let home = 0;
    let minute = 0;
    let isUp = true;
    let sends = true;
    let sent = false;
    let blind = 0;
    let namesNone = false;

    const percentOf = ({ percents }: Played) =>
      percents[minute % percents.length] ?? 0;

    const bytesOf = (disk: Played) => {
      const { size: total } = disk;

      return { total, used: (total * percentOf(disk)) / PERCENT };
    };

    const inventory = () => ({
      root: true,
      swap: null,
      processes: [],
      services: [],
      ports: [],
      updates: null,
      disks: played
        .filter(({ mounted }) => mounted)
        .flatMap((disk) => {
          const { fs = "ext4", mount = "/" } = DISKS[disk.at] ?? {};
          const listed = { fs, mount, device: "/dev/a", ...bytesOf(disk) };

          return disk.over
            ? [listed, { ...listed, device: "/dev/b" }]
            : [listed];
        }),
    });

    const reported = (receivedAt: number) => {
      const disk = played[home];

      const report: Report = {
        name: MACHINE,
        kind: "vm",
        trusts: [],
        platform: "linux",
        links: [],
        tailnet: null,
        t3: null,
        vitals: {
          load: 0,
          memory: { used: 1, total: 4 },
          disk: disk === undefined ? { used: 0, total: 1 } : bytesOf(disk),
          cpu: null,
          network: null,
        },
      };

      return {
        name: MACHINE,
        latest: { receivedAt, report },
      } satisfies Attachment;
    };

    const heardOf = () => {
      const isWhole = isUp && sends;
      sent ||= isWhole;
      blind = sent ? 0 : blind + 1;

      namesNone =
        !sent &&
        played.some(
          ({ at, named }) => at > 0 && named && DISKS[at]?.fs !== "iso9660"
        );

      for (const disk of played) {
        if (isWhole) {
          disk.read = disk.mounted ? percentOf(disk) : null;
          disk.named ||= disk.mounted;
        } else if (isUp && disk.at === home) {
          disk.read = namesNone && !disk.known ? null : percentOf(disk);
        }
      }
    };

    const saidOf = (disk: Played, notice: UsageNotice | undefined) => {
      if (!isUp) {
        disk.run = [];

        return notice === undefined
          ? null
          : "spoke of a disk it heard nothing of";
      }

      if (disk.read === null) {
        disk.run = [];
        disk.missed += 1;

        if (disk.missed > KEPT_CHECKS) {
          disk.level = 0;
          disk.known = false;
          disk.named = false;
        }

        return notice === undefined
          ? null
          : "spoke of a disk that is not there";
      }

      disk.missed = 0;
      disk.known = true;
      disk.run.push(disk.read);
      const { level, why } = usageSaid("disk", disk.run, disk.level, notice);
      disk.level = level;

      return why;
    };

    const check = () => {
      minute += 1;
      const now = START + minute * MINUTE_MS;
      sends ||= blind >= MOST_BLIND;

      if (isUp && sends) {
        keepHost(kv, MACHINE, inventory(), now);
      }

      heardOf();

      const watched = played.filter(
        ({ at, read }) => read !== null && DISKS[at]?.fs !== "iso9660"
      );

      const only =
        watched.length === 1 && !namesNone ? watched[0]?.at : undefined;

      const notices = tick(kv, isUp ? [reported(now)] : [], now).filter(
        (notice) => notice.kind === "usage"
      );

      if (
        notices.some(
          (notice) => notice.mount === undefined && only === undefined
        )
      ) {
        return "did not name the disk it spoke of";
      }

      for (const disk of played) {
        const { fs, mount } = DISKS[disk.at] ?? DISKS[0];

        const told = notices.filter((notice) =>
          notice.mount === undefined
            ? disk.at === only
            : notice.mount === mount && only === undefined
        );

        if (told.length > 1) {
          return "said one disk twice in one check";
        }

        if (fs === "iso9660") {
          if (told.length > 0) {
            return "warned of a disk nobody can write to";
          }

          continue;
        }

        const why = saidOf(disk, told[0]);

        if (why !== null) {
          return why;
        }
      }

      return null;
    };

    const checks: (times: number) => string | null = (times) =>
      times === 0 ? null : (check() ?? checks(times - 1));

    const play = (step: Step) => {
      switch (step.do) {
        case "check": {
          return checks(step.times);
        }

        case "use": {
          const disk = played[step.at];

          if (disk !== undefined) {
            disk.percents = step.percents;
          }

          return null;
        }

        case "mount": {
          const disk = played[step.at];

          if (disk !== undefined && step.at !== home) {
            disk.mounted = !disk.mounted;
            disk.over = false;
          }

          return null;
        }

        case "over": {
          const disk = played[step.at];

          if (disk !== undefined) {
            disk.over = !disk.over;
          }

          return null;
        }

        case "home": {
          home = step.at;
          const disk = played[home];

          if (disk !== undefined) {
            disk.mounted = true;
          }

          return null;
        }

        case "power": {
          isUp = !isUp;

          return null;
        }

        case "inventory": {
          sends = !sends;

          return null;
        }

        case "join": {
          dropSent(kv, MACHINE);
          sent = false;

          for (const disk of played) {
            disk.read = null;
          }

          return null;
        }

        default: {
          return step satisfies never;
        }
      }
    };

    return await firstBroken(
      steps,
      async (step) => await Promise.resolve(play(step))
    );
  },
};
