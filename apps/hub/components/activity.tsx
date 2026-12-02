import { PANEL } from "@/components/frame";
import { RUN_STATUS, runTitle, runWhen } from "@/lib/activity";
import type { Run } from "@/lib/machines";

const MARK = {
  failed: "bg-accent",
  ok: "bg-soft",
  running: "bg-accent motion-safe:animate-pulse",
} satisfies Record<Run["status"], string>;

const Status = ({ status }: { status: Run["status"] }) => (
  <span
    className={`text-nav inline-flex shrink-0 items-center gap-1.5 ${status === "failed" ? "text-ink" : "text-soft"}`}
  >
    <span
      aria-hidden="true"
      className={`size-[7px] rounded-full ${MARK[status]}`}
    />
    {RUN_STATUS[status]}
  </span>
);

const Tail = ({ tail }: { tail: Run["tail"] }) => (
  <details className="mt-2">
    <summary className="text-nav text-soft hover:text-ink w-fit cursor-pointer">
      {tail.length === 1 ? "Last line" : `Last ${tail.length} lines`} it printed
    </summary>
    <pre className="bg-wash rounded-panel text-soft mt-2 overflow-x-auto px-3 py-2 font-mono text-[0.8125em] leading-normal wrap-anywhere whitespace-pre-wrap">
      {tail.join("\n")}
    </pre>
  </details>
);

interface ActivityProps {
  name: string;
  now: number;
  runs: readonly Run[];
}

/** The runs of devbox up this hub asked the machine for, newest first, each with its last lines. */
export const Activity = ({ name, now, runs }: ActivityProps) => (
  <section className={`${PANEL} p-4`} id="activity">
    {runs.length === 0 ? (
      <p className="text-nav text-soft max-w-(--measure)">
        {`Nothing yet. When this hub updates, publishes or changes ${name}, each run shows here.`}
      </p>
    ) : (
      <ol className="flex flex-col">
        {runs.map((run) => (
          <li
            className="border-rule-half border-t py-3 first:border-t-0 first:pt-0 last:pb-0"
            key={run.id}
          >
            <div className="flex flex-wrap items-center justify-between gap-x-3">
              <span className="min-w-0 truncate">{runTitle(run)}</span>
              <Status status={run.status} />
            </div>
            <div className="text-nav text-muted mt-0.5">
              {runWhen(run, now)}
            </div>
            {run.tail.length === 0 ? null : <Tail tail={run.tail} />}
          </li>
        ))}
      </ol>
    )}
  </section>
);
