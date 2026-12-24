import path from "node:path";

import { Host } from "@devbox/machine/host.ts";
import type { Port, ServicePort } from "@devbox/machine/inventory.ts";
import { Effect, FileSystem, Option } from "effect";

const SS = ["ss", "-H", "-ltnup"];

/** The most listening sockets devboxd sends, so a machine with thousands still fits in a frame. */
export const MOST_PORTS = 300;

/** The most ports devboxd names for one service. */
export const MOST_SERVICE_PORTS = 8;

const SS_MS = 5000;

const LOCAL = 4;

const PROCESS = /users:\(\("(?<name>[^"]*)"/u;

const HOLDERS = /^users:\((?:\("[^"]*",pid=\d+,fd=\d+\),?)+\)$/u;

const HOLDER = /\("[^"]*",pid=(?<pid>\d+),fd=\d+\)/gu;

const UNIFIED = /^0::(?<path>.*)$/mu;

const SYSTEMD_V1 = /^\d+:name=systemd:(?<path>.*)$/mu;

const PROTOCOLS = new Set(["tcp", "udp"]);

const STATES = new Set(["LISTEN", "UNCONN"]);

const QUEUE = /^\d+$/u;

const INIT = "/init.scope";

const isSocket = ([
  protocol = "",
  state = "",
  received = "",
  sent = "",
]: readonly string[]) =>
  PROTOCOLS.has(protocol) &&
  STATES.has(state) &&
  QUEUE.test(received) &&
  QUEUE.test(sent);

const ordinal = (a: string, b: string) => Number(a > b) - Number(a < b);

const byPort = (a: Port, b: Port) =>
  a.port - b.port ||
  ordinal(a.protocol, b.protocol) ||
  ordinal(a.address, b.address);

const pidsOf = (users: string) =>
  HOLDERS.test(users)
    ? [...users.matchAll(HOLDER)].map((found) => Number(found.groups?.pid))
    : [];

/** A socket that listens, and the processes `ss` shows holding it. */
export interface Listening {
  readonly port: Port;
  readonly pids: readonly number[];
}

/**
 * The sockets `ss -H -ltnup` lists as listening, lowest port first. Its process is null, and it has
 * no pids, where `ss` does not show them, as for one another user holds when `ss` does not run as
 * root. Its pids are read only where the whole of `users:(("sshd",pid=901,fd=3),...)` is such a
 * list, so a process named to look like part of one, as `x",pid=1,fd=3`, puts its socket on no
 * process and never on another's. `ss` prints a process's name as it is, so one with a newline in it
 * starts a line of its own: a line is a socket only where it opens as `ss` opens one, with `tcp` or
 * `udp`, `LISTEN` or `UNCONN` and its two queue lengths, which the 15 bytes of a name cannot hold.
 */
export const listeningOf = (listed: string) =>
  listed
    .split("\n")
    .flatMap((line) => {
      const fields = line.trim().split(/\s+/u);
      const [protocol] = fields;
      const local = fields[LOCAL];
      const at = local?.lastIndexOf(":") ?? -1;

      if (
        protocol === undefined ||
        local === undefined ||
        at === -1 ||
        !isSocket(fields)
      ) {
        return [];
      }

      const port = Number(local.slice(at + 1));
      const users = fields.slice(LOCAL + 2).join(" ");

      return Number.isInteger(port)
        ? [
            {
              port: {
                protocol,
                port,
                address: local
                  .slice(0, at)
                  .replace(/^\[(?<ip>.*)\]$/u, "$<ip>"),
                process: PROCESS.exec(users)?.groups?.name ?? null,
              },
              pids: pidsOf(users),
            } satisfies Listening,
          ]
        : [];
    })
    .toSorted((a, b) => byPort(a.port, b.port));

/** The lowest `MOST_PORTS` of the sockets that listen. */
export const portsOf = (listening: readonly Listening[]) =>
  listening.slice(0, MOST_PORTS).map(({ port }) => port);

/** The sockets that listen here, or null where `ss` does not answer. */
export const listeningHere = Effect.gen(function* () {
  const host = yield* Host;
  const ran = yield* host.run(SS, { timeoutMs: SS_MS });

  return ran.code === 0 ? listeningOf(ran.stdout) : null;
});

const pathOf = (text: string) => {
  const unified = UNIFIED.exec(text)?.groups?.path ?? "";

  return unified === "" || unified === "/"
    ? (SYSTEMD_V1.exec(text)?.groups?.path ?? unified)
    : unified;
};

/**
 * Where this machine's own control groups begin, from the `/proc/1/cgroup` of its systemd: empty on
 * a machine of its own, and the path of the container on one that is a container and sees its
 * host's groups, as `/docker/<id>`.
 */
export const cgroupRootOf = (text: string) => {
  const init = pathOf(text);

  return init.endsWith(INIT) ? init.slice(0, -INIT.length) : "";
};

/**
 * The system service whose control group a process is in, from its `/proc/<pid>/cgroup`: the first
 * `.service` on its path below `root`, where only slices come before it. So a process of a user's own service is
 * in `user@<uid>.service`, one in a login session's scope is in none, and one in a container whose
 * path passes through a scope or a group that is no slice is in none, whatever the container names
 * its own services. A container a service runs, as systemd-nspawn's or a user's Podman, is in that
 * service. A machine with both cgroup versions keeps its services in the `name=systemd`
 * line, which is read where the unified line names the root.
 */
export const serviceOfCgroup = (text: string, root: string) => {
  const whole = pathOf(text);
  const below = whole.startsWith(`${root}/`) ? whole.slice(root.length) : whole;

  const parts = below.split("/").filter((part) => part !== "");

  const at = parts.findIndex((part) => !part.endsWith(".slice"));
  const unit = parts[at] ?? "";

  return unit.endsWith(".service") ? unit : null;
};

/**
 * The ports each system service listens on, by unit, lowest first and `MOST_SERVICE_PORTS` at most:
 * those of every socket a process in its control group holds. It reads the cgroup of only the
 * processes that hold a socket, and a process whose cgroup it cannot read is in no service.
 */
export const servicePortsOf = (listening: readonly Listening[]) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const fs = yield* FileSystem.FileSystem;
    const pids = [...new Set(listening.flatMap(({ pids: held }) => held))];

    const cgroupOf = (pid: number) =>
      fs
        .readFileString(path.join(host.rootDir, "proc", String(pid), "cgroup"))
        .pipe(Effect.option);

    const root = Option.getOrElse(
      Option.map(yield* cgroupOf(1), cgroupRootOf),
      () => ""
    );

    const services = new Map(
      yield* Effect.forEach(
        pids,
        (pid) =>
          cgroupOf(pid).pipe(
            Effect.map(
              (cgroup) =>
                [
                  pid,
                  Option.getOrNull(
                    Option.map(cgroup, (text) => serviceOfCgroup(text, root))
                  ),
                ] as const
            )
          ),
        { concurrency: 32 }
      )
    );

    const owned = new Map<string, Map<string, ServicePort>>();

    for (const { port, pids: held } of listening) {
      const units = new Set(
        held.flatMap((pid) => {
          const unit = services.get(pid) ?? null;

          return unit === null ? [] : [unit];
        })
      );

      for (const unit of units) {
        const ports = owned.get(unit) ?? new Map<string, ServicePort>();

        if (ports.size < MOST_SERVICE_PORTS) {
          ports.set(`${port.protocol}/${port.port}`, {
            protocol: port.protocol,
            port: port.port,
          });
        }

        owned.set(unit, ports);
      }
    }

    return new Map(
      [...owned].map(([unit, ports]) => [unit, [...ports.values()]] as const)
    );
  });
