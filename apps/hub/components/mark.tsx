import { DownIcon, LiveIcon, TickMark } from "@/components/icons";
import type { AgentStatus } from "@/lib/agents";
import type { Severity } from "@/lib/attention";
import type { MachineState } from "@/lib/machines";
import type { Tone } from "@/lib/services";

type Look = "look" | "failed" | "working" | "none";

const SLOT = "inline-flex size-2.5 shrink-0 items-center justify-center";

const DOT = {
  failed: "bg-destructive",
  look: "bg-info",
} satisfies Record<Exclude<Look, "working" | "none">, string>;

const Working = () => (
  <span
    aria-hidden="true"
    className="inline-flex w-2.5 shrink-0 items-center gap-[1.25px]"
  >
    {[
      "[animation-delay:0ms]",
      "[animation-delay:200ms]",
      "[animation-delay:400ms]",
    ].map((delay) => (
      <span
        className={`bg-soft size-[2.5px] rounded-full opacity-60 motion-safe:animate-[working_1.2s_ease-in-out_infinite] ${delay}`}
        key={delay}
      />
    ))}
  </span>
);

const Drawn = ({ look }: { look: Look }) => {
  if (look === "working") {
    return <Working />;
  }

  return (
    <span aria-hidden="true" className={SLOT}>
      {look === "none" ? null : (
        <span className={`size-1.5 rounded-full ${DOT[look]}`} />
      )}
    </span>
  );
};

const SEVERITY = {
  info: "none",
  urgent: "failed",
  warning: "look",
} satisfies Record<Severity, Look>;

/**
 * How much something needs the person, by its look alone: Rex's danger dot when it needs them
 * now, its info dot when it wants a look, and nothing for news. Say the severity in words beside
 * it, so the two colours need not be told apart.
 */
export const SeverityMark = ({ severity }: { severity: Severity }) => (
  <Drawn look={SEVERITY[severity]} />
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
  idle: "none",
  ok: "none",
  urgent: "failed",
  warning: "look",
} satisfies Record<Tone, Look>;

/**
 * How a thing that runs stands, by its look alone: nothing while it runs or rests, the info dot
 * when it keeps failing and the danger dot when it has failed. Say the state in words beside it.
 */
export const StatusMark = ({ tone }: { tone: Tone }) => (
  <Drawn look={STATUS[tone]} />
);

const RUN = new Map<string, Look>([
  ["failed", "failed"],
  ["running", "working"],
]);

/**
 * How a run goes, by its look alone: the danger dot when it failed, Rex's three dots while it
 * runs, and nothing once it is done or for a status the page does not know. Say the status in
 * words beside it.
 */
export const RunMark = ({ status }: { status: string }) => (
  <Drawn look={RUN.get(status) ?? "none"} />
);

const AGENT = {
  blocked: SEVERITY.urgent,
  done: "look",
  failed: "failed",
  idle: "none",
  unknown: "none",
  working: "working",
} satisfies Record<AgentStatus, Look>;

/**
 * How an agent is doing, by its look alone, in the marks Rex gives a program: the info dot when it
 * has finished, the danger dot when it failed, three dots while it works, and nothing when it is
 * idle. Waiting for you wears the mark of a severity that needs the person now, as the sidebar
 * and the list of what needs a look count it. Say the status in words beside it.
 */
export const AgentMark = ({ status }: { status: AgentStatus }) => (
  <Drawn look={AGENT[status]} />
);

/**
 * Whether a machine is online, by its look alone: a circle with a check, or a faint circle struck
 * through, the glyphs the machine's own header uses. Say the state in words beside it.
 */
export const StateMark = ({ state }: { state: MachineState }) =>
  state === "online" ? (
    <LiveIcon className="size-3.5 shrink-0" />
  ) : (
    <DownIcon className="text-muted size-3.5 shrink-0" />
  );
