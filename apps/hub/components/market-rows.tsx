"use client";

import { useId } from "react";
import type { ReactNode } from "react";

import { Section, SMALL_ACTION } from "@/components/frame";
import { ShowAll, useFirstRows } from "@/components/show-all";

const FIRST = 12;

interface FirstRowsProps<Row> {
  /** Draws the rows that show now. */
  children: (shown: readonly Row[]) => ReactNode;
  count?: number;
  /** Whether a row shows however far down the list it stands. */
  isKept?: (row: Row) => boolean;
  rows: readonly Row[];
  title: string;
}

/** A part of a page under its title: the first dozen of its rows, with a button that shows them all. */
export const FirstRows = <Row,>({
  children,
  count,
  isKept,
  rows,
  title,
}: FirstRowsProps<Row>) => {
  const { shown, toggle } = useFirstRows(rows, { few: FIRST, isKept });
  const list = useId();

  return (
    <Section
      action={<ShowAll className={SMALL_ACTION} list={list} toggle={toggle} />}
      count={count}
      title={title}
    >
      <div id={list}>{children(shown)}</div>
    </Section>
  );
};
