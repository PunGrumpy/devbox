"use client";

import { useState } from "react";
import type { MouseEvent } from "react";
import { flushSync } from "react-dom";

import { SMALL_ACTION } from "@/components/frame";
import { countText } from "@/lib/count";

interface FirstOptions<Row> {
  few: number;
  /** Whether a row shows however far down the list it stands. */
  isKept?: (row: Row) => boolean;
}

const isNever = () => false;

/**
 * The rows of a long list that show: the first `few` and those that are kept, or all of them once
 * a person asked. That choice lasts while the list is on the page, whatever comes or goes.
 */
export const useFirstRows = <Row,>(
  rows: readonly Row[],
  { few, isKept = isNever }: FirstOptions<Row>
) => {
  const [isOpen, setIsOpen] = useState(false);
  const first = rows.filter((row, at) => at < few || isKept(row));

  return {
    shown: isOpen ? rows : first,
    toggle: {
      isOpen,
      all: rows.length,
      first: first.length,
      onOpen: setIsOpen,
    },
  };
};

/**
 * Whether an id came after the list was first read, as that of a row a person just added did.
 * `ids` is null until then.
 */
export const useIsNew = (ids: readonly string[] | null) => {
  const [known, setKnown] = useState<ReadonlySet<string> | null>(null);

  if (ids !== null) {
    const still = new Set(ids.filter((id) => known?.has(id) ?? true));

    if (known?.size !== still.size) {
      setKnown(still);
    }
  }

  return (id: string) => known !== null && !known.has(id);
};

interface ShowAllProps {
  className: string;
  /** The id of the element that holds the rows. */
  list: string;
  /** What the button says for a list that must not name its count. */
  more?: string;
  toggle: ReturnType<typeof useFirstRows>["toggle"];
  /** What the rows are, such as `people`, for a page with more than one such button. */
  what?: string;
}

const rowsIn = (list: string) => [
  ...(document.querySelector(`#${CSS.escape(list)}`)?.querySelectorAll("li") ??
    []),
];

const focusRow = (row: HTMLElement) => {
  const link = row.querySelector("a");

  if (link === null) {
    row.tabIndex = -1;
    row.focus();
  } else {
    link.focus();
  }
};

/**
 * The button under a list of `useFirstRows`, while some rows wait. It moves focus to the first row
 * that it shows: to its link, or to the row and never to a button in it, which Space would press.
 * It has no `aria-expanded`, which `useStillRows` takes for an open question that holds the polls.
 */
export const ShowAll = ({
  className,
  list,
  more,
  toggle: { all, first, isOpen, onOpen },
  what,
}: ShowAllProps) => {
  const [said, setSaid] = useState("");

  if (first === all) {
    return null;
  }

  const count = countText(all);
  const kind = what === undefined ? "" : ` ${what}`;
  const rows = what ?? "rows";

  const press = ({ currentTarget }: MouseEvent<HTMLButtonElement>) => {
    const before = new Set(rowsIn(list));

    flushSync(() => {
      onOpen(!isOpen);
      setSaid(
        isOpen
          ? `Showing ${countText(first)} of ${count} ${rows}.`
          : `Showing all ${count} ${rows}.`
      );
    });

    if (isOpen) {
      currentTarget.scrollIntoView({ block: "nearest" });

      return;
    }

    const next = rowsIn(list).find((row) => !before.has(row));

    if (next !== undefined) {
      focusRow(next);
    }
  };

  return (
    <>
      <button
        aria-controls={list}
        className={className}
        onClick={press}
        type="button"
      >
        {isOpen ? `Show fewer${kind}` : (more ?? `Show all ${count}${kind}`)}
      </button>
      <output className="sr-only">{said}</output>
    </>
  );
};

/** How many rows of one kind a list in Settings shows at first. */
export const FEW_SETTINGS = 20;

/** `ShowAll` as the last row of a kind in a `SettingCard`, where the page has no room under the list. */
export const ShowAllRow = ({
  toggle,
  ...rest
}: Omit<ShowAllProps, "className">) =>
  toggle.first === toggle.all ? null : (
    <li className="px-4 py-3">
      <ShowAll className={SMALL_ACTION} toggle={toggle} {...rest} />
    </li>
  );
