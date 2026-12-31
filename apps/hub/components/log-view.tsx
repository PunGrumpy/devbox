"use client";

import { memo, useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";

import { useCopied } from "@/components/copy";
import { CopyIcon } from "@/components/icons";
import { Clipped } from "@/components/popover";
import { Terminal } from "@/components/tab-parts";
import { fadesDown, setFades } from "@/lib/fade";
import { atEnd } from "@/lib/install";
import type { Log } from "@/lib/install";
import { isSameRow, lineCount, linesOf, logRows } from "@/lib/log";
import type { LogRow } from "@/lib/log";

interface LineProps {
  numberWidth: string | null;
  row: LogRow;
}

const Line = memo(
  ({ numberWidth, row: { number, pieces } }: LineProps) => (
    <div className="hover:bg-fg/4 flex gap-4 px-4">
      {numberWidth === null ? null : (
        <span
          aria-hidden="true"
          className="text-muted shrink-0 text-right tabular-nums select-none"
          style={{ width: numberWidth }}
        >
          {number}
        </span>
      )}
      <span className="min-w-0 wrap-anywhere whitespace-pre-wrap">
        {pieces.map(({ found, text }, at) =>
          found ? (
            // oxlint-disable-next-line react/no-array-index-key -- the pieces of one line never reorder
            <mark className="bg-fg/20 rounded-xs" key={at}>
              {text}
            </mark>
          ) : (
            text
          )
        )}
      </span>
    </div>
  ),
  (had, next) =>
    had.numberWidth === next.numberWidth && isSameRow(had.row, next.row)
);

Line.displayName = "Line";

interface LogTitleProps {
  /** What the log is of, such as the machine, which gives way first. */
  of: string;
  /** Which of its logs this is, such as the unit. */
  part: string;
}

/** A `LogView`'s title where one thing has several logs. */
export const LogTitle = ({ of, part }: LogTitleProps) => (
  <span className="flex">
    <span className="truncate" data-part>
      {of}
    </span>
    <span className="text-muted shrink-0 whitespace-pre"> / </span>
    <span className="max-w-3/4 shrink-0 truncate" data-part>
      {part}
    </span>
  </span>
);

interface LogViewProps {
  className: string;
  empty: string;
  label: string;
  log: Log;
  /** Whether each line has its number, which a log's last lines alone cannot say. */
  numbered?: boolean;
  /** What the panel's head says the lines are, such as the machine and the unit. The label by default. */
  title?: ReactNode;
}

/**
 * A log as the hub reads it, in a terminal panel of its own: a 48 px head that names it, counts
 * its lines, copies every one and finds some, over the lines under their numbers. It follows the
 * newest line until the person scrolls up or finds something.
 */
export const LogView = ({
  className,
  empty,
  label,
  log,
  numbered = true,
  title = label,
}: LogViewProps) => {
  const view = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const findId = useId();
  const [find, setFind] = useState("");

  const all = linesOf(log);
  const rows = logRows(log, find);
  const finding = find !== "";
  const whole = all.join("\n");
  const { copied, copy } = useCopied(whole);
  const digits = String(log.dropped + all.length).length;

  useEffect(() => {
    const element = view.current;

    if (element !== null && following.current && !finding && whole !== "") {
      element.scrollTop = element.scrollHeight;
    }
  }, [finding, whole]);

  useEffect(() => {
    if (view.current !== null) {
      setFades(view.current, fadesDown(view.current));
    }
  });

  return (
    <div className="flex flex-col gap-2">
      {log.dropped > 0 ? (
        <p className="text-muted text-xs">
          {`The first ${log.dropped} lines are not shown.`}
        </p>
      ) : null}
      <Terminal
        action={
          <>
            <span className="text-muted min-w-18 shrink-0 text-right tabular-nums">
              {lineCount(rows.length, all.length, finding)}
            </span>
            <label className="sr-only" htmlFor={findId}>
              Find in the log
            </label>
            <input
              autoCapitalize="none"
              autoComplete="off"
              autoCorrect="off"
              className="edge text-fg placeholder:text-muted h-(--control) w-44 min-w-0 rounded-full px-3 [--fill:var(--surface)]"
              id={findId}
              onChange={(event) => {
                setFind(event.target.value);
              }}
              placeholder="Find in the log"
              spellCheck={false}
              type="search"
              value={find}
            />
            <button
              aria-disabled={all.length === 0}
              aria-label={copied ? "Copied" : "Copy every line"}
              className="text-muted hover:text-fg grid size-(--control) shrink-0 cursor-pointer place-items-center rounded-full transition-[color,background-color,opacity] duration-(--speed-quick) aria-disabled:pointer-events-none aria-disabled:opacity-50"
              onClick={() => {
                if (all.length > 0) {
                  void copy();
                }
              }}
              type="button"
            >
              <CopyIcon className="size-4" copied={copied} />
            </button>
          </>
        }
        title={<Clipped>{title}</Clipped>}
      >
        <div
          aria-label={label}
          aria-live={finding ? "off" : undefined}
          className={`scroll-fade-y ${className} overflow-auto py-3 font-mono text-sm leading-normal`}
          onScroll={(event) => {
            following.current = atEnd(event.currentTarget);
            setFades(event.currentTarget, fadesDown(event.currentTarget));
          }}
          ref={view}
          role="log"
        >
          {rows.length === 0 ? (
            <p className="px-4">{finding ? "No line holds that." : empty}</p>
          ) : (
            rows.map((row) => (
              <Line
                numberWidth={numbered ? `${digits}ch` : null}
                key={row.number}
                row={row}
              />
            ))
          )}
        </div>
      </Terminal>
      {log.trouble === null ? null : (
        <p className="text-muted text-xs">
          {`The last read failed: ${log.trouble} Trying again.`}
        </p>
      )}
    </div>
  );
};
