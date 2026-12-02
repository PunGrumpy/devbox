import { ago } from "@/lib/machines";
import type { Machine, Run } from "@/lib/machines";

/** The run the machine started last, as ids sort by when a run started, or undefined when it reports none. */
export const newestRun = ({ runs }: Machine) =>
  runs?.toSorted((a, b) => b.id.localeCompare(a.id)).at(0);

const WHAT = new Map([
  ["apply", "Changed agents, apps and tools"],
  ["tunnel", "Published"],
  ["untunnel", "Taken off the internet"],
  ["update", "Updated T3 Code"],
]);

/** What a run did, in words. A kind this page does not know is still a run of devbox up. */
export const runTitle = ({ what }: Run) => WHAT.get(what) ?? "Ran devbox up";

const STATUS = new Map([
  ["failed", "Failed"],
  ["ok", "Done"],
  ["running", "Running"],
]);

/** How a run goes, in words. A status this page does not know, from a newer machine, is quoted as it came. */
export const runStatus = ({ status }: Run) =>
  STATUS.get(status) ?? `Reported “${status}”`;

/** When a run started and, once it ended, how it ended, such as `5m ago, ended without saying how`. */
export const runWhen = (run: Run, now: number) => {
  const started = ago(run.startedAt, now);

  if (run.status === "failed" && run.endedAt === null) {
    return `${started}, ended without saying how`;
  }

  return started;
};
