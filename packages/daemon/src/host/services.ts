import path from "node:path";

import { Host } from "@devbox/machine/host.ts";
import type { Service } from "@devbox/machine/inventory.ts";
import { Effect, FileSystem, Option } from "effect";

import { uptimeOf } from "./processes.ts";

const MOST_DESCRIPTION_CHARS = 200;

/** The most services a round sends. */
export const MOST_SERVICES = 200;

const SHOW = [
  "systemctl",
  "show",
  "--all",
  "--property=Id,Description,LoadState,ActiveState,SubState,ActiveEnterTimestamp,NRestarts,MainPID,MemoryCurrent,CPUUsageNSec,InvocationID",
  "*.service",
];

const SHOW_MS = 10_000;

const STAMP = /^\w+ (?<day>\d{4}-\d{2}-\d{2}) (?<time>\d{2}:\d{2}:\d{2}) UTC$/u;

const COUNT = /^\d+$/u;

const UINT64_MAX = "18446744073709551615";

const NSEC_PER_SECOND = 1e9;
const PERCENT = 100;

/** One unit's block of `systemctl show`, by property name, whatever order its lines come in. */
export const propertiesOf = (block: string) =>
  new Map(
    block.split("\n").flatMap((line) => {
      const at = line.indexOf("=");

      return at === -1 ? [] : [[line.slice(0, at), line.slice(at + 1)]];
    })
  );

/** A time as systemd prints it in UTC, such as `Wed 2026-12-09 14:04:32 UTC`, as an ISO time. */
export const sinceOf = (stamp: string) => {
  const found = STAMP.exec(stamp)?.groups;

  return found === undefined ? null : `${found.day}T${found.time}.000Z`;
};

const counterOf = (value: string | undefined) =>
  value === undefined || value === UINT64_MAX || !COUNT.test(value)
    ? null
    : Number(value);

const RANK = new Map([
  ["failed", 0],
  ["inactive", 2],
]);

const rankOf = ({ active }: Service) => RANK.get(active) ?? 1;

const STOPPED = new Set(["inactive", "failed"]);

const runsNothing = ({ active, sub }: Service) =>
  STOPPED.has(active) || sub.startsWith("auto-restart");

interface Shown {
  readonly service: Service;
  readonly invocation: string;
  readonly cpuNsec: number | null;
}

const shownOf = (shown: string) => {
  const services = shown.split(/\n\s*\n/u).flatMap((block) => {
    const p = propertiesOf(block);
    const unit = p.get("Id") ?? "";
    const pid = counterOf(p.get("MainPID"));

    return p.get("LoadState") === "loaded"
      ? [
          {
            invocation: `${unit} ${p.get("InvocationID") ?? ""}`,
            cpuNsec: counterOf(p.get("CPUUsageNSec")),
            service: {
              unit,
              description: (p.get("Description") ?? "").slice(
                0,
                MOST_DESCRIPTION_CHARS
              ),
              active: p.get("ActiveState") ?? "",
              sub: p.get("SubState") ?? "",
              since: sinceOf(p.get("ActiveEnterTimestamp") ?? ""),
              restarts: counterOf(p.get("NRestarts")) ?? 0,
              memory: counterOf(p.get("MemoryCurrent")),
              pid: pid === 0 ? null : pid,
            },
          } satisfies Shown,
        ]
      : [];
  });

  return services
    .toSorted((a, b) => rankOf(a.service) - rankOf(b.service))
    .slice(0, MOST_SERVICES);
};

interface Round {
  readonly uptime: number;
  readonly cpuNsecByInvocation: ReadonlyMap<string, number>;
}

/**
 * A reader of this machine's own services, as `systemctl show` lists them: the failed first, then
 * the rest but the inactive, then the inactive, each in its order, `MOST_SERVICES` at most, and
 * none systemd could not load. It keeps the CPU each used between its rounds: a service's CPU is
 * the percent of one core it used since the round before, over the seconds `/proc/uptime` says
 * passed. It is null in the first round, for a unit systemd does not account, for one that is
 * inactive, failed or waiting to start again after a crash, whose count systemd keeps after it
 * stops, and for one that started again since, which `InvocationID` tells, or whose count went
 * back. A machine without systemd has none, and one where `systemctl` does not answer gives null.
 */
export const servicesReader = () => {
  let last: Round | null = null;

  return Effect.gen(function* () {
    const host = yield* Host;
    const fs = yield* FileSystem.FileSystem;

    if (!host.systemd) {
      return [];
    }

    const ran = yield* host.run(SHOW, {
      env: { TZ: "UTC" },
      timeoutMs: SHOW_MS,
    });

    if (ran.code !== 0) {
      return null;
    }

    const uptime = yield* fs
      .readFileString(path.join(host.rootDir, "proc", "uptime"))
      .pipe(Effect.option);

    const shown = shownOf(ran.stdout);

    const now = Option.getOrNull(
      Option.flatMap(uptime, (u) => Option.fromNullOr(uptimeOf(u)))
    );

    const before = last;
    const seconds = now === null || before === null ? 0 : now - before.uptime;

    const cpuOf = ({ invocation, cpuNsec, service }: Shown) => {
      const was = before?.cpuNsecByInvocation.get(invocation) ?? null;

      if (
        was === null ||
        cpuNsec === null ||
        seconds <= 0 ||
        runsNothing(service)
      ) {
        return null;
      }

      return cpuNsec < was
        ? null
        : ((cpuNsec - was) / NSEC_PER_SECOND / seconds) * PERCENT;
    };

    last =
      now === null
        ? null
        : {
            uptime: now,
            cpuNsecByInvocation: new Map(
              shown.flatMap(({ invocation, cpuNsec }) =>
                cpuNsec === null ? [] : [[invocation, cpuNsec] as const]
              )
            ),
          };

    return shown.map(
      (s) => ({ ...s.service, cpu: cpuOf(s) }) satisfies Service
    );
  });
};
