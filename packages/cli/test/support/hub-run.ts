import { recordingExit } from "@devbox/machine/host.ts";

import type { FakeMachine } from "./host.ts";
import { statLine, writeRoot } from "./proc.ts";

/**
 * Runs `run` as the last run a hub started on `m`: its wrapper is going, and is the parent of the
 * `devbox up` that `run` calls.
 */
export const inHubsRun = async <A>(m: FakeMachine, run: () => Promise<A>) => {
  const started = m.detached.at(-1);

  if (started?.exit === undefined) {
    throw new Error("no hub started a run on this machine");
  }

  const { argv, exit, pid } = started;
  const others = m.processes.filter((p) => p.pid !== pid);
  m.processes = [...others, { pid, argv: recordingExit(argv, exit) }];

  writeRoot(
    m,
    `proc/${m.pid}/stat`,
    statLine({
      pid: m.pid,
      parent: pid,
      name: "devbox",
      uid: m.uid,
      utime: 1,
      stime: 1,
      start: 1,
      rssKib: 1,
    })
  );

  try {
    return await run();
  } finally {
    m.processes = m.processes.filter((p) => p.pid !== pid);
  }
};
