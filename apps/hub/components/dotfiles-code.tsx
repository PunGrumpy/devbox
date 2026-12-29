"use client";

import {
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { Ref } from "react";

import { measured, rangeOf } from "@/lib/code-lines";
import { tokensOf } from "@/lib/code-tokens";

const LINE_REM = 1.25;
const AROUND = 40;
const STEP = 20;
const FIRST_LINES = 60;
const ABOVE = 6;

const lineHeight = () =>
  Number(
    getComputedStyle(document.documentElement).fontSize.replace("px", "")
  ) * LINE_REM;

/** What the page around the field does to it. */
export interface CodeHandle {
  readonly read: () => string;
  readonly show: (line: number) => void;
  readonly takeOut: (line: number) => void;
}

interface CodeProps {
  /** The lines something is wrong with, counted from 1. */
  bad: ReadonlySet<number>;
  isReadOnly: boolean;
  label: string;
  onText: (text: string) => void;
  path: string;
  ref?: Ref<CodeHandle>;
  /** What it says at the start. The field keeps what is typed from there on. */
  startText: string;
  /** The lines the version had, to mark the ones that are new, or null where nothing is marked. */
  was: ReadonlySet<string> | null;
}

/**
 * A field for the whole text of a file. The browser's own field takes the keys, so its undo, its
 * selection and what a phone or a screen reader does with it all work. Behind it, the lines in view
 * are drawn once more in color, and no others, so a long file costs a key press no more than a short one.
 */
export const Code = ({
  bad,
  isReadOnly,
  label,
  onText,
  path,
  ref,
  startText,
  was,
}: CodeProps) => {
  const [held, setHeld] = useState(() => ({
    start: startText,
    text: startText,
  }));

  const [seen, setSeen] = useState({ from: 0, to: FIRST_LINES });
  const { start, text } = held;
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const { isColored, letters, lines } = useMemo(() => measured(text), [text]);

  const look = () => {
    const { current } = box;

    if (current === null) {
      return;
    }

    const line = lineHeight();
    const top = Math.floor(current.scrollTop / line);
    const tall = Math.ceil(current.clientHeight / line);
    const from = Math.max(0, Math.floor((top - AROUND) / STEP) * STEP);
    const to = Math.ceil((top + tall + AROUND) / STEP) * STEP;

    setSeen((now) => (now.from === from && now.to === to ? now : { from, to }));
  };

  useLayoutEffect(look, []);

  const show = (line: number) => {
    box.current?.scrollTo({ left: 0, top: (line - ABOVE) * lineHeight() });
  };

  useImperativeHandle(ref, () => ({
    show,
    read: () => field.current?.value ?? text,
    takeOut: (line) => {
      const { current } = field;

      if (current === null) {
        return;
      }

      const { from, to } = rangeOf(current.value, line);
      current.focus({ preventScroll: true });
      current.setRangeText("", from, to, "start");
      setHeld({ start, text: current.value });
      onText(current.value);
    },
  }));

  const shown = lines.slice(seen.from, seen.to);

  const digits = `calc(${String(lines.length).length}ch + 1.75rem)`;
  const place = { translate: `0 ${seen.from * LINE_REM}rem` };

  return (
    <div className="dot-code" onScroll={look} ref={box}>
      <div
        className="dot-page"
        style={{
          gridTemplateColumns: `${digits} minmax(0, 1fr)`,
          height: `max(100%, ${lines.length * LINE_REM + 3}rem)`,
          width: `max(100%, calc(${digits} + ${letters}ch + 3rem))`,
        }}
      >
        <div aria-hidden="true" className="dot-numbers">
          <div className="dot-seen" style={place}>
            {shown.map((line, index) => {
              const number = seen.from + index + 1;

              return (
                <span
                  data-bad={bad.has(number) ? "" : undefined}
                  data-new={was !== null && !was.has(line) ? "" : undefined}
                  key={number}
                >
                  {number}
                </span>
              );
            })}
          </div>
        </div>
        <div className="dot-text" data-colored={isColored ? "" : undefined}>
          {isColored ? (
            <div aria-hidden="true" className="dot-seen" style={place}>
              {shown.map((line, index) => {
                const number = seen.from + index + 1;

                return (
                  <p data-bad={bad.has(number) ? "" : undefined} key={number}>
                    {tokensOf(path, line).map(({ at, kind, says }) => (
                      <span data-kind={kind} key={at}>
                        {says}
                      </span>
                    ))}
                  </p>
                );
              })}
            </div>
          ) : null}
          <textarea
            aria-label={label}
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            data-first=""
            defaultValue={start}
            onInput={({ currentTarget }) => {
              setHeld({ start, text: currentTarget.value });
              onText(currentTarget.value);
            }}
            readOnly={isReadOnly}
            ref={field}
            spellCheck={false}
            wrap="off"
          />
        </div>
      </div>
    </div>
  );
};
