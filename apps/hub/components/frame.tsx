import {
  SegmentedControl,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";
import { useId } from "react";
import type { PropsWithChildren, ReactNode } from "react";

import { Solid } from "@/components/icons";
import type { SolidName } from "@/components/icons";
import { StateMark } from "@/components/mark";
import { isSettingUp } from "@/lib/drift";
import { lastSeen, STATE_LABEL } from "@/lib/machines";
import type { Machine } from "@/lib/machines";

const RING = "shadow-[inset_0_0_0_1px_var(--ring)]";

/** A secondary button or link drawn as a pill: clear, with a ring, washed on hover. */
export const PILL = `${RING} text-ink text-nav font-button inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3.5 whitespace-nowrap hover:bg-(--rule) transition-[color,background-color,opacity] duration-200 [&_svg]:size-3.5`;

export const PANEL = "edge rounded-panel min-w-0";

/** A panel whose foot runs edge to edge: its body pads itself with `p-4`, and `CardFoot` follows. */
export const CARD = `${PANEL} overflow-hidden`;

interface CardFootProps extends PropsWithChildren {
  /** What the action needs, or what it is doing, on the left. */
  note?: ReactNode;
}

/**
 * The foot of a card, 53 px: a bar across it, with a note on the left and the card's actions on
 * the right. A foot with only a note gives the note the whole bar. In a `Panel`, pass it as `foot`.
 */
export const CardFoot = ({ children, note }: CardFootProps) => (
  <div className="border-rule-half bg-paper/50 flex min-h-13.25 flex-wrap items-center gap-x-4 gap-y-2 border-t px-4 py-2.5">
    {note === undefined ? null : (
      <div className="text-nav text-muted min-w-0 flex-[1_1_14rem]">{note}</div>
    )}
    {children === undefined ? null : (
      <div className="ml-auto flex max-w-full shrink-0 items-center gap-2">
        {children}
      </div>
    )}
  </div>
);

interface ChoiceProps<Key extends string> {
  className?: string;
  label: string;
  onChoose: (key: Key) => void;
  options: readonly {
    /** How many items the choice shows, muted after its label. */
    readonly count?: number;
    readonly key: Key;
    readonly label: string;
  }[];
  value: Key;
}

/** One of a few ways to show a list. */
export const Choice = <Key extends string>({
  className = "",
  label,
  onChoose,
  options,
  value,
}: ChoiceProps<Key>) => (
  <SegmentedControl
    aria-label={label}
    className={`flex gap-0.5 rounded-full p-0.5 shadow-[inset_0_0_0_1px_var(--rule)] ${className}`}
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
        className="text-soft hover:text-ink data-checked:text-ink inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 whitespace-nowrap transition-colors duration-200 data-checked:bg-(--rule)"
        key={option.key}
        value={option.key}
      >
        {option.label}
        {option.count === undefined ? null : (
          <span className="text-soft text-xs tabular-nums">{option.count}</span>
        )}
      </SegmentedControlItem>
    ))}
  </SegmentedControl>
);

/** A quiet button or link that does one thing to a machine. */
export const ACTION = `${RING} text-nav text-ink font-button inline-block shrink-0 cursor-pointer rounded-full px-3.5 py-[7.5px] text-center whitespace-nowrap hover:bg-(--rule) disabled:cursor-default disabled:opacity-50 disabled:hover:bg-transparent aria-busy:disabled:cursor-progress aria-busy:disabled:opacity-100 transition-[color,background-color,opacity] duration-200`;

/** A link in running words: ink, over an underline in the rule's colour that darkens on hover. */
export const UNDERLINED_LINK =
  "text-ink decoration-rule underline underline-offset-4 hover:decoration-current";

/** Where a row leads, in words alone, drawn quieter than what the row says. */
export const QUIET_LINK =
  "text-nav text-soft hover:text-ink shrink-0 whitespace-nowrap transition-[color] duration-(--speed-quick)";

/** A link that reads as plain words until hovered, when it softens. */
export const PLAIN_LINK =
  "hover:text-soft transition-[color] duration-(--speed-quick) ease-out";

/** The one thing to do next: a pill filled with the text's colour. */
export const PRIMARY =
  "bg-ink text-nav text-paper font-button inline-block shrink-0 cursor-pointer rounded-full px-4 py-2 text-center hover:bg-[color-mix(in_srgb,var(--ink)_84%,var(--paper))] disabled:cursor-default disabled:opacity-40 disabled:hover:bg-ink aria-busy:disabled:cursor-progress aria-busy:disabled:opacity-100 transition-[color,background-color,opacity] duration-200";

/**
 * What pops from a trigger stands on: a raised panel that fades in over 120 ms, as Rex's session
 * picker does, and out over 100, and never grows.
 */
export const POPUP_SURFACE =
  "edge rounded-panel text-ink shadow-(--shadow-search) transition-opacity duration-(--speed-pop) ease-(--ease-open) [--fill:var(--surface)] data-ending-style:opacity-0 data-ending-style:duration-(--speed-quick) data-starting-style:opacity-0";

/** A list that pops from a trigger, as the house select and a machine's menu draw it. */
export const POPUP = `${POPUP_SURFACE} max-h-[min(24rem,var(--available-height))] min-w-[max(13rem,var(--anchor-width))] overflow-y-auto overscroll-contain p-1`;

/** One row of a `POPUP` list. */
export const POPUP_ITEM =
  "text-nav data-highlighted:bg-highlight grid h-8 cursor-pointer items-center gap-2 rounded-[10px] pr-2 pl-2.5 outline-none select-none";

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

/**
 * What state a machine is really in, in the words the machine list uses: Setting up… while it
 * sets itself up, then how long it has been in that state when `held` says, such as `12d`, else
 * how long ago an offline machine was last seen. Unless `timed` is false, for a place that already
 * says how long.
 */
export const StateText = ({
  held = null,
  lead = null,
  machine,
  now,
  timed = true,
}: {
  held?: string | null;
  /** What stands before the words in place of the state's dot, such as the header's icon. */
  lead?: ReactNode;
  machine: Machine;
  now: number;
  timed?: boolean;
}) => {
  const after = timed ? (held ?? lastSeen(machine, now)) : null;
  const settingUp = machine.state !== "offline" && isSettingUp(machine);

  return (
    <>
      {lead ?? <StateMark state={machine.state} />}
      {settingUp ? "Setting up…" : STATE_LABEL[machine.state]}
      {after === null ? null : <span className="text-soft">{after}</span>}
    </>
  );
};

/** A value the hub cannot say: a dash, heard as Unknown. */
export const Unknown = () => (
  <>
    <span aria-hidden="true" className="text-soft">
      –
    </span>
    <span className="sr-only">Unknown</span>
  </>
);

export const Badge = ({ children }: PropsWithChildren) => (
  <span className="bg-wash text-soft inline-block shrink-0 rounded-full px-2 text-xs/[1.45]">
    {children}
  </span>
);

/**
 * How a section opens, as on the site: a hairline across the full width, with a short tick of the
 * text's colour at its left end. The title follows it.
 */
export const Opener = () => (
  <div aria-hidden="true" className="bg-line relative h-px w-full shrink-0">
    <span className="bg-ink absolute top-0 left-0 h-px w-2" />
  </div>
);

interface FrameProps extends PropsWithChildren {
  /** What sits at the right end of the head, such as a button or a choice. */
  action?: ReactNode;
  /** The glyph before the title, at 15 px. */
  icon?: SolidName;
  /** The heading's id, when something else links to the panel. */
  id?: string;
  /** What follows the title in muted words, such as `live` or a count. It fills the head, so `ml-auto` in it reaches the right. */
  meta?: ReactNode;
  title: ReactNode;
  /** Choices about what the panel shows. They follow the title on a wide frame, and take a row of their own under the head on a narrower one. */
  tools?: ReactNode;
}

/**
 * The part every page is built from: a section that opens with the hairline and its tick, then a
 * head (a glyph, the title, muted meta, an action at the right) over the cards it holds. Give it
 * one `Card`, a `Card` and a `CardFoot`, or an `EmptyCard`. `Panel` is the section around one
 * card, for the usual case. It is a size container, so what it holds lays itself out by its own
 * width, which the sidebar takes from.
 */
export const Frame = ({
  action,
  children,
  icon,
  id,
  meta,
  title,
  tools,
}: FrameProps) => {
  const own = useId();
  const heading = id ?? own;

  return (
    <section
      aria-labelledby={heading}
      className="@container flex min-w-0 flex-col"
    >
      <Opener />
      <header className="flex min-h-11 flex-wrap items-center gap-x-2 gap-y-1 pt-2 pb-2">
        {icon === undefined ? null : (
          <Solid className="text-soft size-3.75 shrink-0" name={icon} />
        )}
        <h2
          className="text-nav text-ink font-heading min-w-0 py-1.75"
          id={heading}
        >
          {title}
        </h2>
        {tools === undefined ? null : (
          <div className="text-nav text-soft order-last flex w-full flex-col gap-1.5 pb-0.5 @lg:flex-row @lg:justify-between @3xl:order-none @3xl:w-auto @3xl:gap-3 @3xl:pb-0">
            {tools}
          </div>
        )}
        <div className="text-nav text-soft flex max-w-full min-w-min flex-1 flex-wrap items-center gap-x-3 gap-y-1">
          {meta}
        </div>
        {action === undefined ? null : (
          <div className="flex shrink-0 items-center gap-2">{action}</div>
        )}
      </header>
      <div className="flex min-w-0 flex-1 flex-col gap-2">{children}</div>
    </section>
  );
};

interface CardProps extends PropsWithChildren {
  className?: string;
  /** A card with no padding of its own, for a table or a list whose rows run edge to edge. */
  flush?: boolean;
}

/** The card inside a `Frame`: flat, with a hairline and the panel's corner. It pads itself unless `flush`. */
export const Card = ({
  children,
  className = "",
  flush = false,
}: CardProps) => (
  <div
    className={`${PANEL} flex flex-col overflow-hidden ${flush ? "" : "p-4"} ${className}`}
  >
    {children}
  </div>
);

/**
 * A card one line tall, 45 px, that says a frame has nothing to show, with a link to where
 * something can be done about it, such as "No deployments yet. Deploy a service to start one."
 */
export const EmptyCard = ({ children }: PropsWithChildren) => (
  <div
    className={`${PANEL} text-nav text-soft flex min-h-11.25 flex-wrap items-center gap-x-1 px-4 py-3 leading-normal`}
  >
    {children}
  </div>
);

interface PanelProps extends Omit<FrameProps, "children"> {
  children: ReactNode;
  /** The card's foot, a `CardFoot`, under its body. */
  foot?: ReactNode;
  /** A card with no padding of its own, for a table or a list. */
  flush?: boolean;
}

/** A `Frame` around one `Card`: the panel most of the page is made of. */
export const Panel = ({
  children,
  flush = false,
  foot,
  ...frame
}: PanelProps) => (
  <Frame {...frame}>
    <Card flush={flush || foot !== undefined}>
      {foot === undefined || flush ? (
        children
      ) : (
        <div className="p-4">{children}</div>
      )}
      {foot}
    </Card>
  </Frame>
);

interface SectionProps extends PropsWithChildren {
  /** What sits at the right of the title, such as a choice or a few words. */
  action?: ReactNode;
  /** How many things it holds, beside the title in quiet figures. */
  count?: number;
  title: string;
}

/** A title over what it names, with no box around either, and a size container as a `Frame` is. */
export const Section = ({ action, children, count, title }: SectionProps) => {
  const id = useId();

  return (
    <section aria-labelledby={id} className="@container min-w-0">
      <Opener />
      <div className="mt-2 mb-2 flex min-h-8 flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 className="text-nav font-heading" id={id}>
          {title}
          {count === undefined ? null : (
            <span className="text-soft ml-2 font-normal tabular-nums">
              {count}
            </span>
          )}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
};
