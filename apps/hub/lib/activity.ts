import { ago } from "@/lib/machines";
import type { Run } from "@/lib/machines";

const WHAT = new Map([
  ["apply", "Changed agents, apps and tools"],
  ["tunnel", "Published"],
  ["untunnel", "Taken off the internet"],
  ["update", "Updated T3 Code"],
]);

/** What a run did, in words. A kind this page does not know is still a run of devbox up. */
export const runTitle = ({ what }: Run) => WHAT.get(what) ?? "Ran devbox up";

export const RUN_STATUS = {
  failed: "Failed",
  ok: "Done",
  running: "Running",
} satisfies Record<Run["status"], string>;

/** When a run started and, once it ended, how it ended, such as `5m ago, ended without saying how`. */
export const runWhen = (run: Run, now: number) => {
  const started = ago(run.startedAt, now);

  if (run.status === "failed" && run.endedAt === null) {
    return `${started}, ended without saying how`;
  }

  return started;
};
