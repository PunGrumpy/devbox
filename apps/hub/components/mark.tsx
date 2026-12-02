import { CheckIcon } from "@/components/icons";
import type { Severity } from "@/lib/attention";

const MARK = {
  info: "m-px size-1.5 bg-severity-info",
  urgent: "size-2 bg-destructive",
  warning: "size-2 shadow-[inset_0_0_0_1.75px_var(--severity-warning)]",
} satisfies Record<Severity, string>;

/**
 * How much something needs the person, by its look alone: solid red when it needs them now, an
 * orange ring for a warning, and a small grey dot for news. Say the severity in words beside it.
 */
export const SeverityMark = ({ severity }: { severity: Severity }) => (
  <span
    aria-hidden="true"
    className={`inline-block shrink-0 rounded-full ${MARK[severity]}`}
  />
);

/**
 * How a run goes, by its look alone: the urgent mark when it failed, an open ring that turns
 * while it runs and stays open when motion is reduced, a check when it is done, and a small grey
 * dot for a status the page does not know. Say the status in words beside it.
 */
export const RunMark = ({ status }: { status: string }) => {
  if (status === "failed") {
    return <SeverityMark severity="urgent" />;
  }

  if (status === "ok") {
    return (
      <CheckIcon className="text-soft size-2.5 shrink-0" strokeWidth={3} />
    );
  }

  return (
    <span
      aria-hidden="true"
      className={`inline-block shrink-0 rounded-full ${status === "running" ? "border-accent size-2 border-[1.5px] border-t-transparent motion-safe:animate-spin" : "bg-rule size-1.5"}`}
    />
  );
};
