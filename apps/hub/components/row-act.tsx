"use client";

import { useRef } from "react";
import type { PropsWithChildren, ReactNode } from "react";

import type { ActionCells } from "@/components/action-cells";
import { useFocusNext } from "@/components/actions";

interface RowActProps {
  /** The button, or null once there is nothing to press. */
  act: ReactNode;
  cells: ActionCells;
}

/**
 * What a row has to press, and under the row how that went. When the button goes, focus goes from it
 * to the row's link, or to the answer in a row that has none.
 */
export const RowAct = ({
  act,
  cells,
  children,
}: PropsWithChildren<RowActProps>) => {
  const next = useRef<HTMLElement>(null);

  useFocusNext(next, act !== null);

  return (
    <>
      <span className={cells.act}>{act}</span>
      <div
        className={`${cells.note} outline-none`}
        ref={(node) => {
          next.current = node?.closest("li")?.querySelector("a") ?? node;
        }}
        tabIndex={-1}
      >
        {children}
      </div>
    </>
  );
};
