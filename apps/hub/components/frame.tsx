import {
  SegmentedControl,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";
import { useRef } from "react";
import type { PropsWithChildren, ReactNode } from "react";

import { SeverityMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { MetricPeek } from "@/components/popover";
import { LEVEL_SEVERITY } from "@/lib/attention";
import { isSettingUp } from "@/lib/drift";
import { lastSeen, LEVEL_WORD, STATE_LABEL } from "@/lib/machines";
import type { Level, Machine, MachineState } from "@/lib/machines";
import type { Readout } from "@/lib/readout";

export const PILL =
  "edge text-ink inline-flex h-7.5 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm whitespace-nowrap hover:[--fill:var(--hover)] [&_svg]:size-3.5";

export const PANEL = "edge squircle rounded-panel min-w-0";

interface ChoiceProps<Key extends string> {
  className?: string;
  label: string;
  onChoose: (key: Key) => void;
  options: readonly { readonly key: Key; readonly label: string }[];
  value: Key;
}

/** One of a few ways to show a list, as a row of pills with the chosen one raised. */
export const Choice = <Key extends string>({
  className = "",
  label,
  onChoose,
  options,
  value,
}: ChoiceProps<Key>) => (
  <SegmentedControl
    aria-label={label}
    className={`bg-wash flex gap-0.5 rounded-full p-0.5 ${className}`}
    onValueChange={(next) => {
      const chosen = options.find(({ key }) => key === next);

      if (chosen !== undefined) {
        onChoose(chosen.key);
      }
    }}
    value={value}
  >
    {options.map((option) => (
      <SegmentedControlItem
        className="text-soft hover:text-ink data-checked:bg-surface data-checked:text-ink press cursor-pointer rounded-full px-2.5 py-0.5 data-checked:shadow-(--shadow-search)"
        key={option.key}
        value={option.key}
      >
        {option.label}
      </SegmentedControlItem>
    ))}
  </SegmentedControl>
);

/** A quiet button or link that does one thing to a machine. */
export const ACTION =
  "edge text-nav text-soft hover:text-ink press shrink-0 cursor-pointer rounded-full px-3.5 py-1.5 whitespace-nowrap [--fill:var(--paper)] disabled:cursor-default disabled:opacity-50 aria-busy:disabled:cursor-progress aria-busy:disabled:opacity-100";

export const PRIMARY =
  "press bg-ink text-nav text-paper shrink-0 cursor-pointer rounded-full px-4 py-1.5 hover:opacity-80 disabled:cursor-default disabled:opacity-40 aria-busy:disabled:cursor-progress aria-busy:disabled:opacity-100";

interface BusyLabelProps {
  busy: boolean;
  idle: string;
  working: string;
}

/**
 * A button's words, which say its request is on the way while `busy`. The button keeps the width
 * of the longer of the two, so nothing beside it moves when the words change.
 */
export const BusyLabel = ({ busy, idle, working }: BusyLabelProps) => (
  <span className="busy-label" data-other={busy ? idle : working}>
    <span>{busy ? working : idle}</span>
  </span>
);

const DOT_CLASS = {
  offline: "bg-rule",
  online: "bg-soft",
  t3: "bg-accent",
} satisfies Record<MachineState, string>;

export const Dot = ({ state }: { state: MachineState }) => (
  <span
    aria-hidden="true"
    className={`inline-block size-[7px] shrink-0 rounded-full ${DOT_CLASS[state]}`}
  />
);

/**
 * What state a machine is really in, in the words the machine list uses: Setting up… while it
 * sets itself up, and how long ago an offline machine was last seen.
 */
export const StateText = ({
  machine,
  now,
}: {
  machine: Machine;
  now: number;
}) => {
  const seen = lastSeen(machine, now);
  const settingUp = machine.state !== "offline" && isSettingUp(machine);

  return (
    <>
      <Dot state={machine.state} />
      {settingUp ? "Setting up…" : STATE_LABEL[machine.state]}
      {seen === null ? null : <span className="text-soft">{seen}</span>}
    </>
  );
};

export const Badge = ({ children }: PropsWithChildren) => (
  <span className="bg-wash text-soft inline-block shrink-0 rounded-full px-2 text-xs/[1.45]">
    {children}
  </span>
);

/** One link of a filter, with how many items it shows. */
export interface Segment {
  count: number;
  current: boolean;
  href: string;
  key: string;
  label: ReactNode;
}

/**
 * The links that filter a list, each with its count, the current one raised. The filter lives in
 * the address, so each is a link and a bookmark opens the list filtered.
 */
export const Segments = ({
  label,
  segments,
}: {
  label: string;
  segments: readonly Segment[];
}) => (
  <nav
    aria-label={label}
    className="bg-wash text-nav flex max-w-full flex-wrap gap-0.5 rounded-[0.9375rem] p-0.5"
  >
    {segments.map(({ count, current, href, key, label: text }) => (
      <PageLink
        aria-current={current ? "true" : undefined}
        className="text-soft hover:text-ink aria-[current=true]:bg-surface aria-[current=true]:text-ink press inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 whitespace-nowrap transition-[color] duration-(--speed-quick) ease-out aria-[current=true]:shadow-(--shadow-search) pointer-coarse:min-h-11"
        href={href}
        key={key}
      >
        {text} <span className="text-muted tabular-nums">{count}</span>
      </PageLink>
    ))}
  </nav>
);

interface PageHeadProps extends PropsWithChildren {
  title: ReactNode;
}

export const PageHead = ({ children, title }: PageHeadProps) => (
  <div className="mb-2 flex items-center gap-2">
    <h1 className="text-title mr-auto min-w-0">{title}</h1>
    {children}
  </div>
);

export interface TileProps {
  label: string;
  /** How worrying a reading is, marked and coloured as the table and Needs attention show it. */
  level?: Level;
  of?: ReactNode;
  /** What the reading's popover says, below the tile so it covers neither the tile nor its label. */
  readout?: Readout;
  state?: MachineState;
  /** A small drawing of the reading's last day, under the number. */
  trend?: ReactNode;
  value: ReactNode;
}

const Tile = ({
  index,
  label,
  level = "ok",
  of,
  readout,
  state,
  trend,
  value,
}: TileProps & { index: number }) => {
  const tile = useRef<HTMLDivElement>(null);

  return (
    <div
      className={`border-rule-half flex flex-col gap-1.5 px-4 pt-3.5 pb-4 ${index % 2 === 1 ? "max-side:border-l" : ""} ${index >= 2 ? "max-side:border-t" : ""} ${index % 3 === 0 ? "" : "side:border-l"} ${index >= 3 ? "side:border-t" : ""}`}
      ref={tile}
    >
      <dt className="text-label flex items-center gap-1.5 text-[0.8125rem]">
        {state === undefined ? null : <Dot state={state} />}
        {LEVEL_SEVERITY[level] === null ? null : (
          <SeverityMark severity={LEVEL_SEVERITY[level]} />
        )}
        {label}
      </dt>
      <dd
        className={`flex flex-wrap items-baseline gap-x-1 text-[1.75rem] leading-[1.1] tracking-[-0.02em] tabular-nums ${level === "high" ? "text-destructive" : ""}`}
      >
        {readout === undefined ? (
          value
        ) : (
          <MetricPeek anchor={tile} readout={readout} side="below">
            <span className="decoration-rule underline decoration-dotted decoration-2 underline-offset-6">
              {value}
            </span>
          </MetricPeek>
        )}
        {LEVEL_WORD[level] === null ? null : (
          <span className="sr-only">{`, ${LEVEL_WORD[level]}`}</span>
        )}
        {of === undefined ? null : (
          <small className="text-soft text-sm tracking-normal whitespace-nowrap">
            {of}
          </small>
        )}
        {trend}
      </dd>
    </div>
  );
};

export const Tiles = ({ tiles }: { tiles: readonly TileProps[] }) => (
  <dl className={`${PANEL} side:grid-cols-3 grid grid-cols-2 overflow-hidden`}>
    {tiles.map((tile, index) => (
      <Tile index={index} key={tile.label} {...tile} />
    ))}
  </dl>
);

interface PanelProps extends PropsWithChildren {
  aside?: ReactNode;
  title: ReactNode;
}

export const Panel = ({ aside, children, title }: PanelProps) => (
  <section className={`${PANEL} px-4 pt-3.5 pb-3`}>
    <header className="text-label mb-2 flex flex-wrap items-center gap-x-3 gap-y-2 text-[0.8125rem]">
      <h2>{title}</h2>
      {aside}
    </header>
    {children}
  </section>
);
