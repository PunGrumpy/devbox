import { mkdirSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import { isIPv4 } from "node:net";
import path from "node:path";

import type { FakeMachine } from "./host.ts";
import { ok } from "./host.ts";
import { writeRoot } from "./proc.ts";

/** One TCP socket a fake process holds, each end an address, a space and a port. */
export interface FakeSocketRow {
  readonly local: string;
  /** Left out for one that listens. */
  readonly remote?: string;
  /** What the kernel calls its state, `01` for one that is open, when left out. */
  readonly state?: string;
  /** Whether an IPv6 socket holds it, though its addresses are IPv4. */
  readonly mapped?: boolean;
  /** Whether no process a test can see holds it. */
  readonly unheld?: boolean;
}

/** A process in a network namespace of the fake machine's, and the sockets it holds. */
export interface FakeHolder {
  readonly pid: number;
  /** The namespace, `machine` for the machine's own. */
  readonly namespace: string;
  readonly name?: string;
  readonly cgroup?: string;
  readonly sockets?: readonly FakeSocketRow[];
}

const word = (bytes: readonly number[]) =>
  bytes
    .toReversed()
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();

const groupsOf = (text: string) => (text === "" ? [] : text.split(":"));

const v6Bytes = (address: string) => {
  const [before = "", after] = address.split("::");
  const head = groupsOf(before);
  const tail = groupsOf(after ?? "");

  const zeros = Array.from(
    { length: 8 - head.length - tail.length },
    () => "0"
  );

  return [...head, ...zeros, ...tail].flatMap((group) => {
    const value = Number.parseInt(group, 16);

    return [Math.floor(value / 256), value % 256];
  });
};

const hexOf = (address: string, isMapped: boolean) => {
  if (!isIPv4(address)) {
    const bytes = v6Bytes(address);

    return [0, 4, 8, 12].map((at) => word(bytes.slice(at, at + 4))).join("");
  }

  const v4 = word(address.split(".").map(Number));

  return isMapped ? `0000000000000000FFFF0000${v4}` : v4;
};

const endOf = (end: string, isMapped: boolean) => {
  const [address = "", port = "0"] = end.split(" ");

  return `${hexOf(address, isMapped)}:${Number(port).toString(16).padStart(4, "0").toUpperCase()}`;
};

const HEADING =
  "  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode";

const isV6 = ({ local, mapped = false }: FakeSocketRow) =>
  mapped || !isIPv4(local.split(" ")[0] ?? "");

const rowOf = (row: FakeSocketRow, at: number, inode: number) => {
  const isMapped = row.mapped ?? false;
  const nobody = isV6(row) && !isMapped ? ":: 0" : "0.0.0.0 0";
  const state = row.state ?? (row.remote === undefined ? "0A" : "01");

  return `${String(at).padStart(4)}: ${endOf(row.local, isMapped)} ${endOf(row.remote ?? nobody, isMapped)} ${state} 00000000:00000000 00:00000000 00000000  1000        0 ${inode} 1 0000000000000000 20 4 30 10 -1`;
};

const SESSION = "0::/user.slice/user-1000.slice/session-1.scope\n";

const INODES_EACH = 10_000;

const linkTo = (m: FakeMachine, file: string, to: string) => {
  const at = path.join(m.base, file);
  mkdirSync(path.dirname(at), { recursive: true });
  symlinkSync(to, at);
};

const writeNamespace = (
  m: FakeMachine,
  namespace: string,
  within: readonly FakeHolder[],
  from: number
) => {
  const rows = within
    .flatMap(({ pid, sockets = [] }) => sockets.map((row) => ({ pid, row })))
    .map((each, at) => ({ ...each, inode: from + at }));

  const table = (isSix: boolean) =>
    `${[
      HEADING,
      ...rows.flatMap(({ inode, row }, at) =>
        isV6(row) === isSix ? [rowOf(row, at, inode)] : []
      ),
    ].join("\n")}\n`;

  const tcp = table(false);
  const tcp6 = table(true);

  for (const { cgroup = SESSION, name = "app", pid } of within) {
    const proc = `proc/${pid}`;
    writeRoot(m, `${proc}/net/tcp`, tcp);
    writeRoot(m, `${proc}/net/tcp6`, tcp6);
    writeRoot(m, `${proc}/comm`, `${name}\n`);
    writeRoot(m, `${proc}/cgroup`, cgroup);
    linkTo(m, `${proc}/ns/net`, `net:[${namespace}]`);
    linkTo(m, `${proc}/fd/0`, "/dev/null");
  }

  for (const { inode, pid, row } of rows) {
    if (row.unheld !== true) {
      linkTo(m, `proc/${pid}/fd/${inode}`, `socket:[${inode}]`);
    }
  }
};

/** Has the fake machine run `holders` and nothing else, with their sockets as `/proc` shows them. */
export const holding = (m: FakeMachine, holders: readonly FakeHolder[]) => {
  const proc = path.join(m.base, "proc");
  mkdirSync(proc, { recursive: true });

  for (const entry of readdirSync(proc)) {
    if (/^\d+$/u.test(entry)) {
      rmSync(path.join(proc, entry), { recursive: true });
    }
  }

  const spaces = Map.groupBy(holders, ({ namespace }) => namespace);

  for (const [at, [namespace, within]] of [...spaces].entries()) {
    writeNamespace(m, namespace, within, (at + 1) * INODES_EACH);
  }
};

/** A cgroup file of a process in the system service `unit`. */
export const inService = (unit: string) => `0::/system.slice/${unit}\n`;

/**
 * Has docker on the fake machine run a container for each name, with the process it started, or 0 for
 * one docker does not say runs. Gives a switch for whether docker answers.
 */
export const containing = (
  m: FakeMachine,
  containers: Readonly<Record<string, number>>
) => {
  const docker = { answers: true, containers };
  const { respond } = m;
  m.binaries.add("docker");

  m.respond = (argv, env) => {
    const line = argv.join(" ");

    if (!line.startsWith("docker ")) {
      return respond(argv, env);
    }

    if (!docker.answers) {
      return {
        code: 1,
        stderr: "Cannot connect to the Docker daemon",
        stdout: "",
      };
    }

    if (line === "docker ps --quiet --no-trunc --filter name=devbox-") {
      return ok(
        Object.entries(docker.containers)
          .flatMap(([name, pid]) =>
            name.includes("devbox-") && pid > 0 ? [name] : []
          )
          .join("\n")
      );
    }

    const inspect =
      "docker container inspect --format {{.State.Pid}} {{.Name}} ";

    return line.startsWith(inspect)
      ? ok(
          line
            .slice(inspect.length)
            .split(" ")
            .map((name) => `${docker.containers[name]} /${name}`)
            .join("\n")
        )
      : respond(argv, env);
  };

  return docker;
};

const hexByte = (byte: number) =>
  byte.toString(16).padStart(2, "0").toUpperCase();

/** Writes `count` open sockets of `100.64.0.23`, to as many addresses, to the fake machine's `file`. */
export const crowding = (m: FakeMachine, file: string, count: number) => {
  const rows = Array.from({ length: count }, (_, i) => {
    const bytes = [i, Math.floor(i / 256), Math.floor(i / 65_536) + 18];
    const to = bytes.map((byte) => hexByte(byte % 256)).join("");

    return `${i}: 17004064:9C40 ${to}C6:01BB 01 00000000:00000000 00:00000000 00000000  1000        0 ${5_000_000 + i} 1`;
  });

  writeRoot(m, file, `${[HEADING, ...rows].join("\n")}\n`);
};
