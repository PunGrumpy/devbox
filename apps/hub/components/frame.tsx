import {
  SegmentedControl,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";
import { useId } from "react";
import type { PropsWithChildren, ReactNode } from "react";

import { StateMark } from "@/components/mark";
import { isSettingUp } from "@/lib/drift";
import { lastSeen, STATE_LABEL } from "@/lib/machines";
import type { Machine } from "@/lib/machines";

const RING = "shadow-[inset_0_0_0_1px_var(--line)]";

/** Grows what a finger can hit by 8 px above and below a control 28 to 36 px tall, and draws nothing. */
export const TAP =
  "relative pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-2";

/**
 * The page's sheet: beside the sidebar it stands 8 px in from the window, a hairline round it, and
 * takes the surface's colour, so everything on it that paints the page's colour paints the sheet's.
 * On a phone there is no sidebar to stand off from, and it is the page.
 */
export const SHEET =
  "sheet bg-page border-line side:rounded-panel side:my-2 side:mr-2 side:min-h-[calc(100dvh-1rem)] side:border side:[--page:var(--surface)] min-h-dvh min-w-0";

/** A page of text in one column of the measure, in the middle of the sheet. */
export const COLUMN = "mx-auto flex w-full max-w-(--measure) flex-col";

/** A secondary button or link drawn as a pill: clear, with a ring, washed on hover. */
export const PILL = `${RING} text-fg text-sm font-button inline-flex h-8 shrink-0 items-center gap-2 rounded-full px-4 whitespace-nowrap hover:bg-fg/8 transition-[color,background-color,opacity] duration-(--speed-quick) [&_svg]:size-3.5 ${TAP}`;

export const PANEL = "edge rounded-panel min-w-0";

/**
 * A row of Home and of Needs a look: what it names, what it says, its figures or since when, and a
 * menu at its end as wide as the menu's button, so the figures of every row end on one line. What it
 * names is as wide in every row, so what they say starts on one line too, and that keeps 12rem, room
 * for a button: the figures take a second line before it gives that up.
 */
export const ROW_GRID =
  "rounded-panel grid min-w-0 gap-x-6 gap-y-2 px-3 py-3 text-sm leading-normal @4xl:grid-cols-[14rem_minmax(12rem,1fr)_auto_1.8rem] @5xl:grid-cols-[17rem_minmax(12rem,1fr)_auto_1.8rem]";

/**
 * An integration's row: its mark, its name over what it is, and its button. A phone has no room to
 * say what it is between the two, so there the words, marked `INTEGRATION_ABOUT` inside
 * `INTEGRATION_WORDS`, take a line of their own.
 */
export const INTEGRATION_ROW =
  "flex items-center gap-x-3 gap-y-2 p-4 max-sm:grid max-sm:grid-cols-[auto_minmax(0,1fr)_auto]";

export const INTEGRATION_WORDS = "min-w-0 flex-1 max-sm:contents";

export const INTEGRATION_ABOUT = "max-sm:order-last max-sm:col-span-full";

/** A link that takes a press anywhere on the `relative` box around it. */
export const WHOLE_LINK =
  "outline-none after:absolute after:inset-0 after:rounded-panel focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-(--focus)";

/** A panel that is one link, whose hairline brightens under the pointer. Put a `WHOLE_LINK` in it. */
export const CARD_LINK = `${PANEL} relative transition-[border-color] duration-(--speed-quick) hover:[--edge-line:var(--muted)]`;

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
  <div className="border-line bg-page/50 flex min-h-13.25 flex-wrap items-center gap-x-4 gap-y-2 border-t px-4 py-3">
    {note === undefined ? null : (
      <div className="text-muted min-w-0 flex-[1_1_14rem] text-sm">{note}</div>
    )}
    {children === undefined ? null : (
      <div className="ml-auto flex max-w-full shrink-0 flex-wrap items-center justify-end gap-2">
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
    className={`flex gap-1 rounded-full p-1 shadow-[inset_0_0_0_1px_var(--line)] ${className}`}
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
        className={`text-muted hover:text-fg data-checked:text-fg data-checked:bg-fg/8 inline-flex cursor-pointer items-center gap-2 rounded-full px-3 py-1 whitespace-nowrap ${TAP}`}
        key={option.key}
        value={option.key}
      >
        {option.label}
        {option.count === undefined ? null : (
          <span className="text-muted text-xs tabular-nums">
            {option.count}
          </span>
        )}
      </SegmentedControlItem>
    ))}
  </SegmentedControl>
);

const QUIET_ACTION = `${RING} text-fg font-button inline-block shrink-0 cursor-pointer rounded-full text-center whitespace-nowrap hover:bg-fg/8 disabled:cursor-default disabled:opacity-50 disabled:hover:bg-transparent aria-busy:disabled:cursor-progress aria-busy:disabled:opacity-100 transition-[color,background-color,opacity] duration-(--speed-quick) ${TAP}`;

/** A quiet button or link that does one thing to a machine. */
export const ACTION = `${QUIET_ACTION} text-sm px-4 py-2`;

/** The same button among the small text of a dense row, 28 px tall. */
export const SMALL_ACTION = `${QUIET_ACTION} text-xs h-7 px-3`;

/** The one of a dense row's buttons to press first, filled with the text's colour. */
export const SMALL_PRIMARY = `bg-fg text-xs text-page font-button inline-block h-7 shrink-0 cursor-pointer rounded-full px-3 text-center whitespace-nowrap hover:bg-[color-mix(in_srgb,var(--fg)_84%,var(--page))] transition-[color,background-color,opacity] duration-(--speed-quick) ${TAP}`;

/** The one of a dense row's buttons to press last, in words alone. */
export const SMALL_QUIET = `text-xs text-muted hover:text-fg font-button h-7 shrink-0 cursor-pointer rounded-full px-3 whitespace-nowrap disabled:cursor-default disabled:opacity-50 aria-busy:disabled:cursor-progress aria-busy:disabled:opacity-100 transition-[color,opacity] duration-(--speed-quick) ${TAP}`;

/** A `SMALL_ACTION` that leads to where the act is done. */
export const SMALL_ACTION_LINK = `${SMALL_ACTION} inline-flex items-center`;

/** A link in running words: ink, over an underline in the rule's colour that darkens on hover. */
export const UNDERLINED_LINK =
  "text-fg decoration-line underline underline-offset-4 hover:decoration-current";

/** Where a row leads, in words alone, drawn quieter than what the row says. A finger hits 12 px above and below its 20. */
export const QUIET_LINK =
  "text-sm text-muted hover:text-fg shrink-0 whitespace-nowrap transition-[color] duration-(--speed-quick) relative pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-3";

/** The one thing to do next: a pill filled with the text's colour. */
export const PRIMARY = `bg-fg text-sm text-page font-button inline-block shrink-0 cursor-pointer rounded-full px-4 py-2 text-center hover:bg-[color-mix(in_srgb,var(--fg)_84%,var(--page))] disabled:cursor-default disabled:opacity-40 disabled:hover:bg-fg aria-busy:cursor-progress aria-busy:disabled:opacity-100 transition-[color,background-color,opacity] duration-(--speed-quick) ${TAP}`;

/**
 * A `PRIMARY` that waits as `aria-disabled` says. A browser takes focus from a button that turns
 * `disabled`, so one that waits after its own press keeps it this way, and ignores a press itself.
 */
export const PRIMARY_WAITS = `${PRIMARY} aria-disabled:hover:bg-fg aria-disabled:not-aria-busy:cursor-default aria-disabled:not-aria-busy:opacity-40`;

/** An `ACTION` that waits as {@link PRIMARY_WAITS} does. */
export const ACTION_WAITS = `${ACTION} aria-disabled:hover:bg-transparent aria-disabled:not-aria-busy:cursor-default aria-disabled:not-aria-busy:opacity-50 aria-busy:cursor-progress`;

/**
 * What pops from a trigger stands on: a raised panel that fades in over 120 ms, as Rex's session
 * picker does, and out over 100, and never grows.
 */
export const POPUP_SURFACE =
  "edge rounded-panel text-fg border border-line transition-opacity duration-(--speed-pop) ease-(--ease-open) [--fill:var(--surface)] data-ending-style:opacity-0 data-ending-style:duration-(--speed-quick) data-starting-style:opacity-0";

/** A list that pops from a trigger, as the house select and a machine's menu draw it. */
export const POPUP = `${POPUP_SURFACE} max-h-[min(24rem,var(--available-height))] pointer-coarse:max-h-[min(32rem,var(--available-height))] min-w-[max(13rem,var(--anchor-width))] overflow-y-auto overscroll-contain p-1`;

/** One row of a `POPUP` list, taller for a finger. */
export const POPUP_ITEM =
  "text-sm data-highlighted:bg-fg/8 grid h-8 pointer-coarse:h-11 cursor-pointer items-center gap-2 rounded-chip pr-2 pl-3 outline-none select-none";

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
      {after === null ? null : <span className="text-muted">{after}</span>}
    </>
  );
};

/** A value the hub cannot say: a dash, heard as Unknown. */
export const Unknown = () => (
  <>
    <span aria-hidden="true" className="text-muted">
      –
    </span>
    <span className="sr-only">Unknown</span>
  </>
);

export const Badge = ({ children }: PropsWithChildren) => (
  <span className="bg-fg/4 text-muted inline-block shrink-0 rounded-full px-2 text-xs">
    {children}
  </span>
);

/**
 * How a section opens, as on the site: a hairline across the full width, with a short tick of the
 * text's colour at its left end. The title follows it.
 */
export const Opener = () => (
  <div aria-hidden="true" className="bg-line relative h-px w-full shrink-0">
    <span className="bg-fg absolute top-0 left-0 h-px w-2" />
  </div>
);

interface FrameProps extends PropsWithChildren {
  /** What sits at the right end of the head, such as a button or a choice. */
  action?: ReactNode;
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
 * head (the title, muted meta, an action at the right) over the cards it holds. Give it
 * one `Card`, a `Card` and a `CardFoot`, or an `EmptyCard`. `Panel` is the section around one
 * card, for the usual case. It is a size container, so what it holds lays itself out by its own
 * width, which the sidebar takes from.
 */
export const Frame = ({
  action,
  children,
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
        <h2 className="text-fg font-heading min-w-0 py-2 text-sm" id={heading}>
          {title}
        </h2>
        {tools === undefined ? null : (
          <div className="text-muted order-last flex w-full flex-col gap-2 pb-1 text-sm @lg:flex-row @lg:justify-between @3xl:order-none @3xl:w-auto @3xl:gap-3 @3xl:pb-0">
            {tools}
          </div>
        )}
        <div className="text-muted flex max-w-full min-w-min flex-1 flex-wrap items-center gap-x-3 gap-y-1 text-sm">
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
    className={`${PANEL} text-muted flex min-h-11.25 flex-wrap items-center gap-x-1 px-4 py-3 text-sm leading-normal wrap-anywhere`}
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
  title: ReactNode;
}

/** A title over what it names, with no box around either, and a size container as a `Frame` is. */
export const Section = ({ action, children, count, title }: SectionProps) => {
  const id = useId();

  return (
    <section aria-labelledby={id} className="@container min-w-0">
      <Opener />
      <div className="mt-2 mb-2 flex min-h-8 flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 className="font-heading text-sm" id={id}>
          {title}
          {count === undefined ? null : (
            <span className="text-muted ml-2 font-normal tabular-nums">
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
