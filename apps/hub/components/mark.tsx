import { CrossMark, TickMark } from "@/components/icons";
import type { AgentStatus } from "@/lib/agents";
import type { Severity } from "@/lib/attention";
import type { Tone } from "@/lib/services";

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
 * Whether a choice is taken, by its look alone, as Rex's pickers mark the chosen item: a check
 * when it is, and an empty space of the same size when it is not, so nothing beside it moves.
 * The control says it in words, through `aria-pressed` or its name.
 */
export const ChosenMark = ({ on }: { on: boolean }) =>
  on ? (
    <TickMark className="size-3 shrink-0" />
  ) : (
    <span aria-hidden="true" className="size-3 shrink-0" />
  );

const STATUS = {
  idle: "bg-rule",
  ok: "bg-ink",
  urgent: "bg-destructive",
  warning: "shadow-[inset_0_0_0_1.5px_var(--severity-warning)]",
} satisfies Record<Tone, string>;

/**
 * How a thing that runs stands, by its look alone, as ServerOS dots a service: ink while it runs,
 * the colour of a rule at rest, an orange ring when it keeps failing and red when it has failed.
 * The page has no green, so running is ink, as a machine that is online is. Say the state in
 * words beside it.
 */
export const StatusDot = ({ tone }: { tone: Tone }) => (
  <span
    aria-hidden="true"
    className={`inline-block size-1.5 shrink-0 rounded-full ${STATUS[tone]}`}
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
    return <TickMark className="text-soft size-2.5 shrink-0" />;
  }

  return (
    <span
      aria-hidden="true"
      className={`inline-block shrink-0 rounded-full ${status === "running" ? "border-accent size-2 border-[1.5px] border-t-transparent motion-safe:animate-spin" : "bg-rule size-1.5"}`}
    />
  );
};

const AGENT_MARK = {
  done: "m-px size-1.5 rounded-full bg-severity-info",
  idle: "size-2 rounded-full shadow-[inset_0_0_0_1.5px_var(--severity-info)]",
  unknown: "my-[3px] h-0.5 w-2 rounded-full bg-severity-info",
  working: "size-2 rounded-[2px] bg-severity-info",
} satisfies Record<Exclude<AgentStatus, "blocked" | "failed">, string>;

/**
 * How an agent is doing, by its look alone. Waiting for you is the solid red dot of a severity
 * that needs the person now, as the sidebar counts it; failed is a red cross; working is a grey
 * square, done a small grey dot, idle a grey ring, and a status the page cannot read a dash. Say
 * the status in words beside it.
 */
export const AgentMark = ({ status }: { status: AgentStatus }) => {
  if (status === "blocked") {
    return <SeverityMark severity="urgent" />;
  }

  if (status === "failed") {
    return <CrossMark className="text-destructive size-2.5 shrink-0" />;
  }

  return (
    <span
      aria-hidden="true"
      className={`inline-block shrink-0 ${AGENT_MARK[status]}`}
    />
  );
};
