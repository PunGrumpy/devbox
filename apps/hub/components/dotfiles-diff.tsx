"use client";

import { useId, useMemo, useState } from "react";

import { PANEL } from "@/components/frame";
import { ChevronIcon } from "@/components/icons";
import { TEXT_LINK } from "@/components/list";
import { Clipped } from "@/components/popover";
import { fileChanges, listChanges } from "@/lib/dotfiles-changes";
import type { FileChange } from "@/lib/dotfiles-changes";
import type { Content } from "@/lib/dotfiles-draft";
import { homePath } from "@/lib/dotfiles-files";
import { countsOf, diffRows, hunksOf } from "@/lib/line-diff";
import type { Hunk } from "@/lib/line-diff";

import { visible } from "../../../packages/machine/src/dotfiles";

const FIRST_ROWS = 200;
const MOST_LETTERS = 1000;
const OPEN_UNTIL = 40;

const SIGNS = { " ": "same", "+": "in", "-": "out" } as const;

const HEARD = { " ": "", "+": "Added: ", "-": "Taken away: " } as const;

const cut = (text: string) =>
  text.length > MOST_LETTERS ? `${text.slice(0, MOST_LETTERS)}…` : text;

const cutHunks = (hunks: readonly Hunk[], most: number) => {
  let left = most;

  return hunks.flatMap(({ rows, skipped }) => {
    const taken = rows.slice(0, Math.max(left, 0));
    left -= rows.length;

    return taken.length === 0 ? [] : [{ skipped, rows: taken }];
  });
};

const Lines = ({ hunks }: { hunks: readonly Hunk[] }) => {
  const [most, setMost] = useState(FIRST_ROWS);

  const all = useMemo(
    () => hunks.map(({ rows }) => rows.length).reduce((a, b) => a + b, 0),
    [hunks]
  );

  return (
    <div className="dot-diff border-line border-t">
      <div>
        {cutHunks(hunks, most).map(({ rows, skipped }) => (
          <div key={`${rows[0]?.was} ${rows[0]?.now}`}>
            {skipped === 0 ? null : (
              <p className="text-muted" data-sign="gap">
                <i aria-hidden="true">⋯</i>
                <span className="sr-only">{`${skipped} lines alike`}</span>
              </p>
            )}
            {rows.map(({ now, sign, text, was }) => (
              <p data-sign={SIGNS[sign]} key={`${was} ${now}`}>
                <i aria-hidden="true">{sign === "-" ? "−" : sign}</i>
                <span className="sr-only">{HEARD[sign]}</span>
                {visible(cut(text))}
              </p>
            ))}
          </div>
        ))}
      </div>
      {all > most ? (
        <button
          className={`${TEXT_LINK} px-3 py-2 font-sans text-sm`}
          onClick={() => {
            setMost(most * 5);
          }}
          type="button"
        >
          {`Show more of the ${all} lines`}
        </button>
      ) : null}
    </div>
  );
};

const kindOf = ({ now, was }: FileChange) => {
  if (was === null) {
    return "New";
  }

  if (now === null) {
    return "Taken out";
  }

  if (now.text === was.text) {
    return now.runs ? "Can be run now" : "Can be run no more";
  }

  return null;
};

interface ChangeProps {
  change: FileChange;
  isShut: boolean;
}

const Change = ({ change, isShut }: ChangeProps) => {
  const id = useId();
  const { now, path, was } = change;

  const { added, hunks, removed } = useMemo(() => {
    const rows = diffRows(was?.text ?? "", now?.text ?? "");

    return { ...countsOf(rows), hunks: hunksOf(rows) };
  }, [now, was]);

  const [open, setOpen] = useState(
    !isShut && was !== null && now !== null && added + removed <= OPEN_UNTIL
  );

  const hasLines = hunks.length > 0;
  const kind = kindOf(change);

  return (
    <li className="min-w-0">
      <button
        aria-controls={open ? id : undefined}
        aria-expanded={hasLines ? open : undefined}
        className="hover:bg-fg/4 off:hover:bg-transparent off:cursor-default flex min-h-11 w-full min-w-0 cursor-pointer items-center gap-3 px-3 text-left text-sm transition-[background-color] duration-(--speed-quick)"
        disabled={!hasLines}
        onClick={() => {
          setOpen(!open);
        }}
        type="button"
      >
        <ChevronIcon
          className={`text-muted size-3 shrink-0 transition-[rotate] duration-(--speed-turn) motion-reduce:transition-none ${open ? "rotate-180" : "rotate-90"} ${hasLines ? "" : "invisible"}`}
        />
        <Clipped className="font-mono">{visible(homePath(path))}</Clipped>
        {kind === null ? null : (
          <span className="text-muted shrink-0 text-xs">{kind}</span>
        )}
        <span className="dot-counts ml-auto shrink-0 font-mono text-xs">
          <span data-sign="in">{`+${added}`}</span>{" "}
          <span data-sign="out">{`−${removed}`}</span>
        </span>
      </button>
      {open && hasLines ? (
        <div id={id}>
          <Lines hunks={hunks} />
        </div>
      ) : null}
    </li>
  );
};

interface ChangesProps {
  /** Whether each file starts shut, where the lines are not what the page is about. */
  isShut?: boolean;
  now: Content;
  was: Content;
}

/** What is not alike in two versions: each file line by line, then what the lists got and lost. */
export const Changes = ({ isShut = false, now, was }: ChangesProps) => {
  const files = useMemo(() => fileChanges(was, now), [now, was]);
  const lists = useMemo(() => listChanges(was, now), [now, was]);

  if (files.length + lists.length === 0) {
    return (
      <p className="text-muted text-sm">
        {was.name === now.name
          ? "The two are alike."
          : "Only the name is another."}
      </p>
    );
  }

  return (
    <ul className={`${PANEL} divide-line divide-y overflow-hidden`}>
      {files.map((change) => (
        <Change change={change} isShut={isShut} key={change.path} />
      ))}
      {lists.map(({ isNew, kind, name }) => (
        <li
          className="flex min-h-11 min-w-0 items-center gap-3 px-3 text-sm"
          key={`${kind} ${name}`}
        >
          <span className="dot-counts w-3 text-center font-mono">
            <span data-sign={isNew ? "in" : "out"}>{isNew ? "+" : "−"}</span>
            <span className="sr-only">{isNew ? "Added: " : "Taken off: "}</span>
          </span>
          <Clipped>{name}</Clipped>
          <span className="text-muted ml-auto shrink-0 text-xs">{kind}</span>
        </li>
      ))}
    </ul>
  );
};
