"use client";

import { useId, useState } from "react";
import type { ReactNode } from "react";

import { Section, SMALL_ACTION } from "@/components/frame";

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

const isNever = () => false;

/** A part of a page under its title: the first dozen of its rows, with a button that shows them all. */
export const FirstRows = <Row,>({
  children,
  count,
  isKept = isNever,
  rows,
  title,
}: FirstRowsProps<Row>) => {
  const [isOpen, setIsOpen] = useState(false);
  const list = useId();

  return (
    <Section
      action={
        rows.length > FIRST ? (
          <button
            aria-controls={list}
            aria-expanded={isOpen}
            className={SMALL_ACTION}
            onClick={() => {
              setIsOpen(!isOpen);
            }}
            type="button"
          >
            {isOpen ? "Show fewer" : `Show all ${rows.length}`}
          </button>
        ) : null
      }
      count={count}
      title={title}
    >
      <div id={list}>
        {children(
          isOpen ? rows : rows.filter((row, at) => at < FIRST || isKept(row))
        )}
      </div>
    </Section>
  );
};
