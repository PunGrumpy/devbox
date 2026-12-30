"use client";

import { useId, useLayoutEffect, useRef } from "react";
import type { PropsWithChildren, ReactNode } from "react";

import { FilledRows, useGap } from "@/components/list";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { leadOf, useRowKeys } from "@/components/row-keys";
import type { Show } from "@/components/row-keys";
import type { Filled } from "@/lib/filled";
import { goneFocus } from "@/lib/page-focus";

/** What opens a row of `Lines`: the link or button whose press takes the whole row. */
export const LINE_LEAD =
  "line-lead text-fg block min-w-0 cursor-pointer text-left outline-none after:absolute after:inset-0 after:rounded-row focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-(--focus)";

/** Where a row's one button stands, for an act that draws its own. */
export const LINE_ACT = "line-act relative z-1 empty:hidden";

/** Where a row says what came of its button, under the row, for an act that says so itself. */
export const LINE_NOTE = "line-note relative z-1 empty:hidden";

const LINE = "[data-line]";

const measureLines = (holder: HTMLElement) => {
  if (holder.querySelector("[data-gap]") === null) {
    return;
  }

  const heights = [...holder.querySelectorAll(LINE)]
    .map((line) => line.getBoundingClientRect().height)
    .toSorted((one, other) => one - other);

  const middle = heights[Math.floor(heights.length / 2)];

  if (middle !== undefined) {
    holder.style.setProperty("--drawn-row", `${middle}px`);
  }
};

interface LinesProps extends PropsWithChildren {
  className?: string;
  /** The `show` of the list's `useFilled`, whose items stand in the order of the groups. */
  show: Show;
}

/**
 * A list to act on, flush to the page: `LineGroup`s of `Line`s. J and K go from row to row from
 * anywhere on the page, and the arrows, Home, End and the Page keys do from a row. When the row that
 * has focus leaves, focus goes with it to its new group, or to the row that takes its place.
 */
export const Lines = ({ children, className = "", show }: LinesProps) => {
  const holder = useRowKeys(show);
  const before = useRef<readonly HTMLElement[]>([]);

  useLayoutEffect(() => {
    if (holder.current !== null) {
      measureLines(holder.current);
    }
  }, [holder]);

  useLayoutEffect(() => {
    const had = before.current;

    const lines = [
      ...(holder.current?.querySelectorAll<HTMLElement>(LINE) ?? []),
    ];

    before.current = lines;

    const left = goneFocus();
    const at = had.findIndex((line) => line.contains(left));
    const was = had[at];

    if (left === null || was === undefined || was.isConnected) {
      return;
    }

    const next =
      lines.find(({ dataset }) => dataset.line === was.dataset.line) ??
      lines[Math.min(at, lines.length - 1)];

    leadOf(next)?.focus({ preventScroll: true });
  });

  return (
    <div
      className={`lines @container -mx-(--page-x) ${className}`}
      ref={holder}
    >
      {children}
    </div>
  );
};

interface LineGapProps {
  count: number;
  onSeen: (from: number, to: number) => void;
}

const LineGap = ({ count, onSeen }: LineGapProps) => (
  <li
    aria-hidden="true"
    data-gap={count}
    ref={useGap<HTMLLIElement>({ count, onSeen })}
    style={{ height: `calc(var(--drawn-row, var(--row)) * ${count})` }}
  />
);

interface LineGroupProps<Item> {
  children: (item: Item) => ReactNode;
  fill: Pick<Filled<Item>, "left" | "show">;
  of: readonly Item[];
  title: string;
}

/** The rows that stand alike, under a head that names them, counts them and stays while they scroll. */
export const LineGroup = <Item,>({
  children,
  fill,
  of,
  title,
}: LineGroupProps<Item>) => {
  const heading = useId();

  return of.length === 0 ? null : (
    <section aria-labelledby={heading} data-line-group>
      <div className="line-head bg-page">
        <h2
          className="bg-fg/4 rounded-row flex h-full items-center gap-2 text-sm"
          data-line-title
          id={heading}
        >
          <span className="font-heading truncate">{title}</span>
          <span className="text-muted tabular-nums">{of.length}</span>
        </h2>
      </div>
      <ul>
        <FilledRows fill={fill} gap={LineGap} of={of}>
          {children}
        </FilledRows>
      </ul>
    </section>
  );
};

interface LineProps {
  /** What the row says of itself beside its name, which is cut before the name is. */
  about?: ReactNode;
  /** The one button of the row, in a `LINE_ACT`, and what came of it, in a `LINE_NOTE`. */
  act?: ReactNode;
  /** What stands under the row, such as an answer to what it asked. */
  children?: ReactNode;
  /** The date at the row's end. */
  end?: ReactNode;
  /** What tells the row from the others of its list. */
  id: string;
  mark: ReactNode;
  menu?: ReactNode;
  /** The name as text, or as the row's own lead. */
  name: ReactNode;
  /** How it stands, in words, with its mark. */
  words: ReactNode;
}

/**
 * One row of a `LineGroup`, 44 px on one line: a mark, its name, how it stands, then its button, its
 * date and its menu, each in the same place in every row. On a phone it is two lines, the words under
 * the name, and the button has a line of its own.
 */
export const Line = ({
  about,
  act,
  children,
  end,
  id,
  mark,
  menu,
  name,
  words,
}: LineProps) => (
  <li data-line={id}>
    <div className="line has-[.line-lead]:hover:bg-fg/4 rounded-row text-sm">
      <span className="line-mark">{mark}</span>
      <span className="line-name">
        {name}
        {about === undefined || about === null ? null : (
          <Clipped className="line-about text-muted text-xs" under=".line">
            {about}
          </Clipped>
        )}
      </span>
      <span className="line-words">{words}</span>
      {act}
      <span className="line-end text-muted text-xs tabular-nums">{end}</span>
      {menu === undefined ? null : (
        <span className="line-menu relative z-1">{menu}</span>
      )}
    </div>
    {children}
  </li>
);

/** A row's name as the link that takes a press on the whole row, or as text where it leads nowhere. */
export const LineName = ({
  children,
  href,
}: {
  children: string;
  href: string | null;
}) =>
  href === null ? (
    <Clipped className="text-fg">{children}</Clipped>
  ) : (
    <PageLink className={LINE_LEAD} href={href}>
      <Clipped under=".line">{children}</Clipped>
    </PageLink>
  );
