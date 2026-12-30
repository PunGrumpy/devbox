import type { PropsWithChildren, ReactNode } from "react";

import { DownIcon, IdleIcon, LiveIcon, TickMark } from "@/components/icons";
import type { AgentStatus } from "@/lib/agents";
import type { Severity } from "@/lib/attention";
import type { MachineState } from "@/lib/machines";
import type { Tone } from "@/lib/services";
import type { State } from "@/lib/siblings";
import { workInStep } from "@/lib/work-in-step";

type Look = "look" | "failed" | "working" | "none";

const DOT = {
  failed: "bg-destructive",
  look: "bg-severity-warning mask-[radial-gradient(circle,transparent_1.5px,black_2px)]",
} satisfies Record<Exclude<Look, "working" | "none">, string>;

const Drawn = ({ look }: { look: Look }) => (
  <span
    aria-hidden="true"
    className={`inline-flex h-lh w-2.5 shrink-0 items-center justify-center gap-px ${look === "none" ? "no-mark" : ""}`}
    ref={look === "working" ? workInStep : undefined}
  >
    {look === "working"
      ? ["0ms", "200ms", "400ms"].map((delay) => (
          <span
            className="bg-muted size-[2.5px] rounded-full opacity-60 motion-safe:animate-[working_1.2s_ease-in-out_infinite]"
            key={delay}
            style={{ animationDelay: delay }}
          />
        ))
      : null}
    {look === "failed" || look === "look" ? (
      <span className={`size-1.5 rounded-full ${DOT[look]}`} />
    ) : null}
  </span>
);

const SEVERITY = {
  info: "none",
  urgent: "failed",
  warning: "look",
} satisfies Record<Severity, Look>;

/**
 * How much something needs the person, by its look alone: Rex's danger dot when it needs them
 * now, its warning dot when it wants a look, and nothing for news. Say the severity in words beside
 * it. The warning dot is a ring, so the two are told apart without their colours.
 */
export const SeverityMark = ({ severity }: { severity: Severity }) => (
  <Drawn look={SEVERITY[severity]} />
);

export const Refusal = ({ children }: PropsWithChildren) => (
  <span className="text-fg flex items-start gap-2" role="alert">
    <SeverityMark severity="urgent" />
    <span className="min-w-0 wrap-anywhere">{children}</span>
  </span>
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
  ["under-way", "working"],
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

const STAND = {
  away: () => <DownIcon className="size-3.5" />,
  failed: () => <Drawn look="failed" />,
  idle: () => <IdleIcon className="size-3.5" />,
  live: () => <LiveIcon className="size-3.5" />,
  look: () => <Drawn look="look" />,
  working: () => <Drawn look="working" />,
} satisfies Record<State["look"], () => ReactNode>;

/**
 * How a project or a machine stands, in the place of a row's icon in a list of names: the marks the
 * rest of the page gives each state, all in one 14 px box, so names line up. Say the state beside it.
 */
export const StandMark = ({ look }: Pick<State, "look">) => (
  <span className="flex size-3.5 shrink-0 items-center justify-center">
    {STAND[look]()}
  </span>
);
