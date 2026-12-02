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
