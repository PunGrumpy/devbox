import type { ComponentType } from "react";

import {
  AlertMark,
  CrossMark,
  DashMark,
  DownIcon,
  LiveIcon,
  TickMark,
  WarnMark,
} from "@/components/icons";
import type { AgentStatus } from "@/lib/agents";
import type { Severity } from "@/lib/attention";
import type { MachineState } from "@/lib/machines";
import type { Tone } from "@/lib/services";

const GLYPH = "size-2.5 shrink-0";

type Glyph = ComponentType<{ className?: string }>;

const Empty = ({ className = "" }: { className?: string }) => (
  <span aria-hidden="true" className={className} />
);

const Spinner = ({ className = "" }: { className?: string }) => (
  <span
    aria-hidden="true"
    className={`border-ink/15 border-t-ink/65 inline-block rounded-full border-[1.5px] motion-safe:animate-[spin_0.8s_linear_infinite] ${className}`}
  />
);

const SEVERITY = {
  info: [DashMark, "text-severity-info"],
  urgent: [AlertMark, "text-destructive"],
  warning: [WarnMark, "text-severity-warning"],
} satisfies Record<Severity, [Glyph, string]>;

const FAILED: [Glyph, string] = [CrossMark, "text-destructive"];

const DONE: [Glyph, string] = [TickMark, "text-soft"];

const DASH: [Glyph, string] = [DashMark, "text-muted"];

const NONE: [Glyph, string] = [Empty, ""];

const WORKING: [Glyph, string] = [Spinner, ""];

const GlyphMark = ({ mark: [Drawn, tone] }: { mark: [Glyph, string] }) => (
  <Drawn className={`${tone} ${GLYPH}`} />
);

/**
 * How much something needs the person, by its look alone, in the way Rex marks a state: a small
 * glyph in the state's colour on Rex's 12 grid, never a coloured dot. A red exclamation when it
 * needs them now, an orange triangle for a warning, a grey dash for news; the shapes differ, so
 * the colours need not be told apart. Say the severity in words beside it.
 */
export const SeverityMark = ({ severity }: { severity: Severity }) => (
  <GlyphMark mark={SEVERITY[severity]} />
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
    <Empty className="size-3 shrink-0" />
  );

const STATUS = {
  idle: DASH,
  ok: NONE,
  urgent: FAILED,
  warning: SEVERITY.warning,
} satisfies Record<Tone, [Glyph, string]>;

/**
 * How a thing that runs stands, by its look alone. Rex marks only what needs a look, so running
 * has no mark, rest is a grey dash, a thing that keeps failing an orange triangle and one that
 * has failed a red cross. Say the state in words beside it.
 */
export const StatusMark = ({ tone }: { tone: Tone }) => (
  <GlyphMark mark={STATUS[tone]} />
);

const RUN = new Map<string, [Glyph, string]>([
  ["failed", FAILED],
  ["ok", DONE],
  ["running", WORKING],
]);

/**
 * How a run goes, by its look alone: a red cross when it failed, Rex's spinner, a ring of faint
 * ink with a darker head that turns once in 0.8 s and holds still when motion is reduced, while
 * it runs, a check when it is done, and a dash for a status the page does not know. Say the
 * status in words beside it.
 */
export const RunMark = ({ status }: { status: string }) => (
  <GlyphMark mark={RUN.get(status) ?? DASH} />
);

const AGENT = {
  blocked: SEVERITY.urgent,
  done: DONE,
  failed: FAILED,
  idle: NONE,
  unknown: DASH,
  working: WORKING,
} satisfies Record<AgentStatus, [Glyph, string]>;

/**
 * How an agent is doing, by its look alone, in the marks Rex gives a program's status: waiting
 * for you is the red exclamation of a severity that needs the person now, as the sidebar counts
 * it; failed is a red cross, working Rex's spinner, done a check, idle nothing, and a status the
 * page cannot read a dash. Say the status in words beside it.
 */
export const AgentMark = ({ status }: { status: AgentStatus }) => (
  <GlyphMark mark={AGENT[status]} />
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
