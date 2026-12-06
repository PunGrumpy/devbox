"use client";

import { useEffect, useId, useRef, useState } from "react";

import { useCopied } from "@/components/copy";
import { CopyIcon } from "@/components/icons";
import { atEnd } from "@/lib/install";
import type { Log } from "@/lib/install";
import { fadesOf, lineCount, linesOf, logRows } from "@/lib/log";

const setFades = (element: HTMLElement) => {
  const { end, start } = fadesOf(element);

  element.style.setProperty("--fade-start", start);
  element.style.setProperty("--fade-end", end);
};

interface LogViewProps {
  className: string;
  empty: string;
  label: string;
  log: Log;
}

/**
 * A log as the hub reads it: a bar to copy every line, count them and find some, over the lines
 * under their numbers. It follows the newest line until the person scrolls up or finds something.
 */
export const LogView = ({ className, empty, label, log }: LogViewProps) => {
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
      setFades(view.current);
    }
  });

  return (
    <div className="flex flex-col gap-1.5">
      {log.dropped > 0 ? (
        <p className="text-muted text-xs">
          {`The first ${log.dropped} lines are not shown.`}
        </p>
      ) : null}
      <div className="bg-wash rounded-panel text-soft overflow-hidden">
        <div className="border-rule-half text-nav flex min-h-11 flex-wrap items-center gap-x-2 gap-y-1.5 border-b p-2">
          <button
            aria-label={copied ? "Copied" : "Copy every line"}
            className="press text-muted hover:text-ink grid size-7 shrink-0 cursor-pointer place-items-center rounded-full disabled:pointer-events-none disabled:opacity-50"
            disabled={all.length === 0}
            onClick={() => {
              void copy();
            }}
            type="button"
          >
            <CopyIcon className="size-4" copied={copied} />
          </button>
          <span className="tabular-nums">
            {lineCount(rows.length, all.length, finding)}
          </span>
          <label className="sr-only" htmlFor={findId}>
            Find in the log
          </label>
          <input
            autoCapitalize="none"
            autoComplete="off"
            autoCorrect="off"
            className="edge text-ink placeholder:text-muted caret-accent ml-auto h-7.5 w-44 max-w-full min-w-0 rounded-full px-3 [--fill:var(--surface)]"
            id={findId}
            onChange={(event) => {
              setFind(event.target.value);
            }}
            placeholder="Find in the log"
            spellCheck={false}
            type="search"
            value={find}
          />
        </div>
        <div
          aria-label={label}
          aria-live={finding ? "off" : undefined}
          className={`scroll-fade-y ${className} overflow-auto py-2 font-mono text-[0.8125em] leading-normal`}
          onScroll={(event) => {
            following.current = atEnd(event.currentTarget);
            setFades(event.currentTarget);
          }}
          ref={view}
          role="log"
        >
          {rows.length === 0 ? (
            <p className="px-3">{finding ? "No line holds that." : empty}</p>
          ) : (
            rows.map(({ number, pieces }) => (
              <div className="hover:bg-wash flex gap-3 px-3" key={number}>
                <span
                  aria-hidden="true"
                  className="text-muted shrink-0 text-right tabular-nums select-none"
                  style={{ width: `${digits}ch` }}
                >
                  {number}
                </span>
                <span className="min-w-0 wrap-anywhere whitespace-pre-wrap">
                  {pieces.map(({ found, text }, at) =>
                    found ? (
                      // oxlint-disable-next-line react/no-array-index-key -- the pieces of one line never reorder
                      <mark className="bg-mark rounded-[0.1875rem]" key={at}>
                        {text}
                      </mark>
                    ) : (
                      text
                    )
                  )}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
      {log.trouble === null ? null : (
        <p className="text-muted text-xs">
          {`The last read failed: ${log.trouble} Trying again.`}
        </p>
      )}
    </div>
  );
};
