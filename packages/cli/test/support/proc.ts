import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import type { FakeMachine } from "./host.ts";

/** Writes `text` to `file` under the fake machine's own `/`, such as `proc/mounts`. */
export const writeRoot = (m: FakeMachine, file: string, text: string) => {
  const at = path.join(m.base, file);
  mkdirSync(path.dirname(at), { recursive: true });
  writeFileSync(at, text);
};

export const PASSWD = [
  "root:x:0:0:root:/root:/bin/bash",
  "daemon:x:1:1:daemon:/usr/sbin:/usr/sbin/nologin",
  "www-data:x:33:33:www-data:/var/www:/usr/sbin/nologin",
  "edge:x:1000:1000:,,,:/home/edge:/bin/bash",
  "",
].join("\n");

export interface FakeProcess {
  readonly pid: number;
  readonly name: string;
  readonly uid: number;
  /** CPU ticks used in user and system mode. */
  readonly utime: number;
  readonly stime: number;
  /** When it started, in ticks after boot. */
  readonly start: number;
  /** The process it runs under, 1 when left out. */
  readonly parent?: number;
  /** The number of the terminal it runs in, 0 for none and when left out. */
  readonly terminal?: number;
  /** Resident KiB, or null for a kernel thread, whose status has no VmRSS. */
  readonly rssKib: number | null;
}

/** `/proc/<pid>/stat` as Linux writes it. */
export const statLine = (p: FakeProcess) =>
  `${p.pid} (${p.name}) S ${p.parent ?? 1} ${p.pid} ${p.pid} ${p.terminal ?? 0} -1 4194560 52012 1234567 120 3456 ${p.utime} ${p.stime} 0 0 20 0 1 0 ${p.start} 172412928 3069 18446744073709551615 1 1 0 0 0 0 671173123 4096 1260 0 0 0 17 0 0 0 0 0 0 0 0 0 0 0 0 0 0\n`;

/** `/proc/<pid>/status` as Linux writes it. */
export const statusText = (p: FakeProcess) =>
  [
    `Name:\t${p.name}`,
    "Umask:\t0022",
    "State:\tS (sleeping)",
    `Tgid:\t${p.pid}`,
    "Ngid:\t0",
    `Pid:\t${p.pid}`,
    "PPid:\t1",
    "TracerPid:\t0",
    `Uid:\t${p.uid}\t${p.uid}\t${p.uid}\t${p.uid}`,
    `Gid:\t${p.uid}\t${p.uid}\t${p.uid}\t${p.uid}`,
    ...(p.rssKib === null
      ? []
      : [`VmPeak:\t  ${p.rssKib * 2} kB`, `VmRSS:\t   ${p.rssKib} kB`]),
    "Threads:\t1",
    "",
  ].join("\n");

/** Writes each process's `stat` and `status`, and `uptime`, under the fake machine's `/proc`. */
export const writeProcesses = (
  m: FakeMachine,
  uptime: number,
  processes: readonly FakeProcess[]
) => {
  writeRoot(m, "proc/uptime", `${uptime.toFixed(2)} 113511.55\n`);

  for (const p of processes) {
    writeRoot(m, `proc/${p.pid}/stat`, statLine(p));
    writeRoot(m, `proc/${p.pid}/status`, statusText(p));
  }
};
