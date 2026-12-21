import { useId } from "react";
import type { PropsWithChildren, ReactNode } from "react";

import { Opener } from "@/components/frame";
import { Solid } from "@/components/icons";
import type { SolidName } from "@/components/icons";

interface TabSectionProps extends PropsWithChildren {
  /** What sits at the right end of the title line, such as a button or when the list was read. */
  action?: ReactNode;
  /** The heading's id, when something else links to the section. */
  id?: string;
  /** What follows the title in muted words, such as a count. */
  meta?: ReactNode;
  title: ReactNode;
}

/**
 * A part of a machine's tab under ServerOS's section title line: the title at nav size, muted meta
 * after it and the section's action at the right, over what the section holds. A section after
 * another keeps 24 px clear of it.
 */
export const TabSection = ({
  action,
  children,
  id,
  meta,
  title,
}: TabSectionProps) => {
  const own = useId();
  const heading = id ?? own;

  return (
    <section
      aria-labelledby={heading}
      className="flex min-w-0 flex-col gap-3 not-first:mt-2"
    >
      <Opener />
      <div className="flex min-h-8 flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className="text-fg font-heading min-w-0 text-sm" id={heading}>
          {title}
        </h2>
        {meta === undefined ? null : (
          <div className="text-muted min-w-0 text-sm">{meta}</div>
        )}
        {action === undefined ? null : (
          <div className="text-muted ml-auto flex max-w-full shrink-0 flex-wrap items-center gap-2 text-sm tabular-nums">
            {action}
          </div>
        )}
      </div>
      {children}
    </section>
  );
};

/** The row under a title line: a filter at the left, then search and sort at the right, or on a line of their own where it is narrow. */
export const FilterRow = ({
  children,
  end,
}: PropsWithChildren<{ end?: ReactNode }>) => (
  <div className="@container">
    <div className="flex flex-wrap items-center gap-2">
      {children}
      {end === undefined ? null : (
        <div className="flex min-w-0 flex-[1_1_24rem] items-center gap-2 @3xl:justify-end">
          {end}
        </div>
      )}
    </div>
  </div>
);

/** What a `Choice` takes to be ServerOS's filter segment: a 34 px track holding 28 px items. */
export const SEGMENT =
  "text-sm h-8.5 max-w-full overflow-x-auto p-1 [&>*]:h-7 [&>*]:px-3 @max-sm:[&>*]:px-2";

/** A sort or a pick beside a toolbar's search. */
export const TOOL_SELECT =
  "shadow-[inset_0_0_0_1px_var(--line)] text-sm text-fg inline-flex h-8 max-w-full min-w-0 items-center gap-2 rounded-full pr-3 pl-4 whitespace-nowrap not-data-disabled:cursor-pointer not-data-disabled:hover:bg-fg/8 data-open:bg-fg/8 transition-[color,background-color,opacity] duration-(--speed-quick)";

const TABLE = [
  "text-sm w-full border-collapse",
  "[&_td]:px-3 [&_td]:align-middle [&_td]:whitespace-nowrap [&_th]:px-3 [&_th]:align-middle [&_th]:whitespace-nowrap",
  "[&_td:first-child]:pl-4 [&_td:last-child]:pr-4 [&_th:first-child]:pl-4 [&_th:last-child]:pr-4",
  "[&_thead_th]:bg-page [&_thead_th]:text-muted [&_thead_th]:h-9.5 [&_thead_th]:text-xs [&_thead_th]:font-medium",
  "[&_tbody_tr>*]:border-line [&_tbody_tr>*]:h-14 [&_tbody_tr>*]:border-t",
].join(" ");

/** A table with a scrolling frame for columns that cannot fit on a narrow screen. */
export const FrameTable = ({ children }: PropsWithChildren) => (
  <div className="bg-surface border-line rounded-panel @container relative min-w-0 overflow-x-auto overscroll-x-contain border">
    <table className={TABLE}>{children}</table>
  </div>
);

interface TerminalProps extends PropsWithChildren {
  /** What sits at the right end of the head, such as a copy button and a find field. */
  action?: ReactNode;
  icon?: SolidName;
  /** What the head says after its glyph, such as the machine and the unit the lines are from. */
  title: ReactNode;
}

/**
 * Terminal-like lines in a panel of their own, dark as ServerOS draws its console: a 48 px head
 * with a glyph, a title and its actions, over the body. It is dark in both themes by holding the
 * hub's own tokens in their dark scheme, so it needs no colour of its own.
 */
export const Terminal = ({
  action,
  children,
  icon = "terminal",
  title,
}: TerminalProps) => (
  <div className="bg-page text-muted rounded-panel border-line overflow-hidden border scheme-dark">
    <div className="border-line flex min-h-12 flex-wrap items-center gap-x-3 gap-y-2 border-b py-2 pr-2 pl-4 text-sm">
      <Solid className="text-muted size-4 shrink-0" name={icon} />
      <div className="text-fg flex min-w-0 flex-1 items-center gap-2">
        {title}
      </div>
      {action === undefined ? null : (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {action}
        </div>
      )}
    </div>
    {children}
  </div>
);

/**
 * A note in place of what a tab cannot show or do, as ServerOS's Firewall says its daemon does not
 * report: a washed block with the frame's corner. It takes no room when what it holds renders
 * nothing.
 */
export const Notice = ({ children }: PropsWithChildren) => (
  <div className="bg-fg/4 border-line rounded-frame [&_p]:text-muted border-[0.5px] px-4 py-4 empty:hidden">
    {children}
  </div>
);
