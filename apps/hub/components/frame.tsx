import {
  SegmentedControl,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";
import { useId } from "react";
import type { PropsWithChildren, ReactNode } from "react";

import { ChevronIcon, Solid } from "@/components/icons";
import type { SolidName } from "@/components/icons";
import { PageLink } from "@/components/page-link";
import { isSettingUp } from "@/lib/drift";
import { lastSeen, STATE_LABEL } from "@/lib/machines";
import type { Machine, MachineState } from "@/lib/machines";

export const PILL =
  "edge text-ink inline-flex h-7.5 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm whitespace-nowrap hover:[--fill:var(--hover)] [&_svg]:size-3.5";

export const PANEL = "edge rounded-panel min-w-0";

/** A panel whose foot runs edge to edge: its body pads itself with `p-4`, and `CardFoot` follows. */
export const CARD = `${PANEL} overflow-hidden`;

interface CardFootProps extends PropsWithChildren {
  /** What the action needs, or what it is doing, on the left. */
  note?: ReactNode;
  /** Lines the foot up with the steps of a sheet, which sit further in than a card's body. */
  sheet?: boolean;
}

/**
 * The foot of a card, 53 px: a bar across it, with a note on the left and the card's actions on
 * the right. A foot with only a note gives the note the whole bar. In a `Panel`, pass it as `foot`.
 */
export const CardFoot = ({ children, note, sheet = false }: CardFootProps) => (
  <div
    className={`border-rule-half bg-paper/50 flex min-h-13.25 flex-wrap items-center gap-x-4 gap-y-2 border-t py-2.5 ${sheet ? "px-5" : "px-4"}`}
  >
    {note === undefined ? null : (
      <div className="text-nav text-muted min-w-0 flex-[1_1_14rem]">{note}</div>
    )}
    {children === undefined ? null : (
      <div className="ml-auto flex shrink-0 items-center gap-2">{children}</div>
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
        className="text-soft hover:text-ink data-checked:bg-surface data-checked:text-ink press inline-flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-0.5 whitespace-nowrap data-checked:shadow-(--shadow-search)"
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

/** A quiet button or link that does one thing to a machine. */
export const ACTION =
  "edge text-nav text-soft hover:text-ink press shrink-0 cursor-pointer rounded-full px-3.5 py-1.5 whitespace-nowrap [--fill:var(--paper)] disabled:cursor-default disabled:opacity-50 aria-busy:disabled:cursor-progress aria-busy:disabled:opacity-100";

export const PRIMARY =
  "press bg-ink text-nav text-paper shrink-0 cursor-pointer rounded-full px-4 py-1.5 hover:opacity-80 disabled:cursor-default disabled:opacity-40 aria-busy:disabled:cursor-progress aria-busy:disabled:opacity-100";

/**
 * What pops from a trigger stands on: a raised panel that grows from the trigger, and only fades
 * for someone who asks for less motion.
 */
export const POPUP_SURFACE =
  "edge rounded-panel text-ink origin-(--transform-origin) shadow-(--shadow-search) transition-[opacity,scale] duration-(--speed-enter) ease-out [--fill:var(--surface)] data-ending-style:scale-97 data-ending-style:opacity-0 data-ending-style:duration-(--speed-quick) data-starting-style:scale-97 data-starting-style:opacity-0 motion-reduce:data-ending-style:scale-100 motion-reduce:data-starting-style:scale-100";

/** A list that pops from a trigger, as the house select and a machine's menu draw it. */
export const POPUP = `${POPUP_SURFACE} max-h-[min(20rem,var(--available-height))] min-w-[max(13rem,var(--anchor-width))] overflow-y-auto overscroll-contain p-1`;

/** One row of a `POPUP` list. */
export const POPUP_ITEM =
  "text-nav data-highlighted:bg-hover grid h-7.5 cursor-pointer items-center gap-2 rounded-lg pr-2 pl-2.5 outline-none select-none";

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
  online: "bg-ink",
} satisfies Record<MachineState, string>;

export const Dot = ({ state }: { state: MachineState }) => (
  <span
    aria-hidden="true"
    className={`inline-block size-[7px] shrink-0 rounded-full ${DOT_CLASS[state]}`}
  />
);

/**
 * What state a machine is really in, in the words the machine list uses: Setting up… while it
 * sets itself up, then how long it has been in that state when `held` says, such as `12d`, else
 * how long ago an offline machine was last seen.
 */
export const StateText = ({
  held = null,
  lead = null,
  machine,
  now,
}: {
  held?: string | null;
  /** What stands before the words in place of the state's dot, such as the header's icon. */
  lead?: ReactNode;
  machine: Machine;
  now: number;
}) => {
  const after = held ?? lastSeen(machine, now);
  const settingUp = machine.state !== "offline" && isSettingUp(machine);

  return (
    <>
      {lead ?? <Dot state={machine.state} />}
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
    className="bg-wash text-nav flex w-fit max-w-full flex-wrap gap-0.5 rounded-[0.9375rem] p-0.5"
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

interface SectionProps extends PropsWithChildren {
  /** The section's controls, such as a choice of view, at the right end of its head. */
  controls?: ReactNode;
  /** The heading's id, when something else links to the section. */
  id?: string;
  /** What follows the title in muted words, such as a count, or a toolbar when the title is hidden. */
  note?: ReactNode;
  title: ReactNode;
  /** Whether the title shows. A hidden one still names the section for assistive tech. */
  titleShown?: boolean;
}

/**
 * A part of a page under its own head: the title, a muted note after it and the section's
 * controls on the right, all above the panel the section holds, so a panel holds only its data. A
 * section after another thing on the page keeps 32 pixels clear of it.
 */
export const Section = ({
  children,
  controls,
  id,
  note,
  title,
  titleShown = true,
}: SectionProps) => {
  const own = useId();
  const heading = id ?? own;
  const head = titleShown || note !== undefined || controls !== undefined;

  return (
    <section
      aria-labelledby={heading}
      className="flex min-w-0 flex-col gap-3 not-first:mt-4"
    >
      {titleShown ? null : (
        <h2 className="sr-only" id={heading}>
          {title}
        </h2>
      )}
      {head ? (
        <div className="flex min-h-7.5 flex-wrap items-center gap-x-3 gap-y-2">
          {titleShown ? (
            <h2 className="text-heading min-w-0" id={heading}>
              {title}
            </h2>
          ) : null}
          {note === undefined ? null : (
            <div className="text-nav text-muted min-w-0">{note}</div>
          )}
          {controls === undefined ? null : (
            <div className="ml-auto flex shrink-0 items-center gap-2">
              {controls}
            </div>
          )}
        </div>
      ) : null}
      {children}
    </section>
  );
};

interface FrameProps extends PropsWithChildren {
  /** What sits at the right end of the head: a `FrameLink` such as View all, a button or a choice. */
  action?: ReactNode;
  /** The glyph before the title, at 15 px. */
  icon?: SolidName;
  /** The heading's id, when something else links to the panel. */
  id?: string;
  /** What follows the title in muted words, such as `live` or a count. It fills the head, so `ml-auto` in it reaches the right. */
  meta?: ReactNode;
  title: ReactNode;
}

/**
 * ServerOS's framed panel, the part every page is built from: a washed frame with a 43 px head (a
 * glyph, the title, muted meta, an action at the right) over the cards it holds, 5 px in from its
 * sides and foot. Give it one `Card`, a `Card` and a `CardFoot`, two cards in `Cards`, or an
 * `EmptyCard`. `Panel` is the frame around one card, for the usual case.
 */
export const Frame = ({
  action,
  children,
  icon,
  id,
  meta,
  title,
}: FrameProps) => {
  const own = useId();
  const heading = id ?? own;

  return (
    <section
      aria-labelledby={heading}
      className="bg-wash border-rule-half rounded-frame flex min-w-0 flex-col border-[0.5px] px-1.25 pb-1.25"
    >
      <header className="flex min-h-10.75 flex-wrap items-center gap-x-2 gap-y-1 py-1.5 pr-2 pl-3.25">
        {icon === undefined ? null : (
          <Solid className="text-soft size-3.75 shrink-0" name={icon} />
        )}
        <h2 className="text-nav text-ink min-w-0" id={heading}>
          {title}
        </h2>
        <div className="text-nav text-muted flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
          {meta}
        </div>
        {action === undefined ? null : (
          <div className="flex shrink-0 items-center gap-2">{action}</div>
        )}
      </header>
      <div className="flex min-w-0 flex-1 flex-col gap-1.25">{children}</div>
    </section>
  );
};

interface CardProps extends PropsWithChildren {
  className?: string;
  /** A card with no padding of its own, for a table or a list whose rows run edge to edge. */
  flush?: boolean;
}

/** The white card inside a `Frame`, with Rex's edge and radius. It pads itself unless `flush`. */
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

/** Two cards side by side in one `Frame`, stacked on a phone. */
export const Cards = ({ children }: PropsWithChildren) => (
  <div className="side:grid-cols-2 grid gap-1.25">{children}</div>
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

/** A head's action that opens the whole of what a panel shows a part of, such as View all ›. */
export const FrameLink = ({
  children,
  href,
}: PropsWithChildren<{ href: string }>) => (
  <PageLink
    className="text-nav text-soft hover:text-ink press inline-flex items-center gap-1 transition-[color] duration-(--speed-quick)"
    href={href}
  >
    {children}
    <ChevronIcon className="size-3 rotate-90" />
  </PageLink>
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
