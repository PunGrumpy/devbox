"use client";

import { useEffect, useRef } from "react";

import { atEnd } from "@/lib/install";
import type { Log } from "@/lib/install";

interface LogViewProps {
  className: string;
  empty: string;
  label: string;
  log: Log;
}

export const LogView = ({ className, empty, label, log }: LogViewProps) => {
  const view = useRef<HTMLPreElement>(null);
  const following = useRef(true);

  const text = (log.live === null ? log.lines : [...log.lines, log.live]).join(
    "\n"
  );

  useEffect(() => {
    const element = view.current;

    if (element !== null && following.current && text !== "") {
      element.scrollTop = element.scrollHeight;
    }
  }, [text]);

  return (
    <div className="flex flex-col gap-1.5">
      {log.dropped > 0 ? (
        <p className="text-muted text-xs">
          {`The first ${log.dropped} lines are not shown.`}
        </p>
      ) : null}
      <pre
        aria-label={label}
        className={`bg-wash rounded-panel text-soft ${className} overflow-auto px-3 py-2 font-mono text-[0.8125em] leading-normal wrap-anywhere whitespace-pre-wrap`}
        onScroll={(event) => {
          following.current = atEnd(event.currentTarget);
        }}
        ref={view}
        role="log"
      >
        {text === "" ? empty : text}
      </pre>
      {log.trouble === null ? null : (
        <p className="text-muted text-xs">
          {`The last read failed: ${log.trouble} Trying again.`}
        </p>
      )}
    </div>
  );
};
