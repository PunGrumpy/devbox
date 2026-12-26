"use client";

import { useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { flushSync } from "react-dom";

import { ACTION } from "@/components/frame";
import { PageLink } from "@/components/page-link";
import { hrefOf } from "@/lib/route";

const ROWS = 12;

interface BandProps {
  rows: readonly ReactNode[];
  all?: number;
  title: string;
}

/**
 * A part of a long page: a bar that names it and counts its rows, over the first dozen of them.
 * `all` counts what needs a look on its own page, for a part that shows only some of it.
 */
export const Band = ({ all = 0, rows, title }: BandProps) => {
  const [open, setOpen] = useState(false);
  const heading = useId();
  const list = useId();
  const held = useRef<HTMLUListElement>(null);

  const showAll = () => {
    flushSync(() => {
      setOpen(true);
    });

    held.current?.children[ROWS]?.querySelector("a")?.focus();
  };

  return (
    <section aria-labelledby={heading} className="flex flex-col gap-1">
      <div className="bg-fg/4 rounded-panel text-muted flex h-8 items-center gap-2 px-3 text-xs">
        <h2 className="flex min-w-0 gap-2" id={heading}>
          <span className="text-fg font-heading">{title}</span>
          <span className="tabular-nums">{rows.length}</span>
        </h2>
        {all === 0 ? null : (
          <PageLink
            className="hover:text-fg relative ml-auto tabular-nums pointer-coarse:after:absolute pointer-coarse:after:-inset-3"
            href={hrefOf({ kind: "look" })}
          >
            {`See all ${all}`}
          </PageLink>
        )}
      </div>
      <ul className="flex flex-col" id={list} ref={held}>
        {open ? rows : rows.slice(0, ROWS)}
      </ul>
      {rows.length > ROWS ? (
        <button
          aria-controls={list}
          aria-expanded={open}
          className={`${ACTION} self-start`}
          onClick={() => {
            if (open) {
              setOpen(false);
            } else {
              showAll();
            }
          }}
          type="button"
        >
          {open ? "Show fewer" : `Show all ${rows.length}`}
        </button>
      ) : null}
    </section>
  );
};
