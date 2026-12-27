"use client";

import { useRef, useState } from "react";
import type { PropsWithChildren, ReactNode } from "react";
import { flushSync } from "react-dom";

import { useFocusBack } from "@/components/actions";
import { FIELD, SentAs } from "@/components/form";
import { CARD, QUIET_LINK } from "@/components/frame";
import { Clipped } from "@/components/popover";

const ROW =
  "grid min-h-13.25 grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-x-4 px-4 py-2 text-sm";

/** What a project is set to, each on a row of its own. */
export const FactRows = ({ children }: PropsWithChildren) => (
  <div className={`${CARD} divide-line flex flex-col divide-y`}>{children}</div>
);

interface FactRowProps extends PropsWithChildren {
  label: ReactNode;
  note?: ReactNode;
}

/** One fact, with its value or the control that sets it at the right of its name. */
export const FactRow = ({ children, label, note }: FactRowProps) => (
  <div className={ROW}>
    {label}
    <div className="flex min-h-9.25 min-w-0 items-center gap-3">{children}</div>
    {note === undefined || note === null ? null : (
      <div className="text-muted col-start-2 pb-1 text-xs leading-normal">
        {note}
      </div>
    )}
  </div>
);

interface FactFieldProps {
  id: string;
  label: string;
  note?: string;
  onChange: (value: string) => void;
  /** Set where the field shows from the start, and not only once someone wants to change it. */
  open: boolean;
  placeholder: string;
  problem: string | undefined;
  /** What it goes in as, where that is not what was typed. */
  sent?: string;
  value: string;
}

type UnderProps = Pick<FactFieldProps, "id" | "note" | "problem" | "sent">;

const Under = ({ id, note, problem, sent }: UnderProps) => (
  <>
    <div id={id}>
      {sent === undefined ? null : <SentAs id={`${id}-sent`} sent={sent} />}
      {problem === undefined ? null : <p className="text-fg">{problem}</p>}
    </div>
    {problem === undefined ? note : null}
  </>
);

/**
 * A fact the page worked out, with a way to change it in its place. It reads as text until then, and
 * again once the person is done, unless what they typed cannot stay.
 */
export const FactField = ({
  id,
  label,
  note,
  onChange,
  open,
  placeholder,
  problem,
  sent,
  value,
}: FactFieldProps) => {
  const change = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [changing, setChanging] = useState(false);
  const invalid = problem !== undefined;
  const hasNote = [note, problem, sent].some((each) => each !== undefined);
  const typing = open || changing || invalid;

  useFocusBack(change, typing);

  const done = () => {
    if (!invalid) {
      setChanging(false);
    }
  };

  return (
    <FactRow
      label={
        typing ? (
          <label className="text-muted" htmlFor={id}>
            {label}
          </label>
        ) : (
          <span className="text-muted">{label}</span>
        )
      }
      note={
        hasNote ? (
          <Under id={`${id}-note`} note={note} problem={problem} sent={sent} />
        ) : undefined
      }
    >
      {typing ? (
        <input
          aria-describedby={
            invalid || sent !== undefined ? `${id}-note` : undefined
          }
          aria-invalid={invalid}
          autoComplete="off"
          className={FIELD}
          id={id}
          onBlur={done}
          onChange={({ target }) => {
            setChanging(true);
            onChange(target.value);
          }}
          onKeyDown={(event) => {
            if (
              event.key === "Enter" &&
              !event.nativeEvent.isComposing &&
              !open
            ) {
              event.preventDefault();
              done();
            }
          }}
          placeholder={placeholder}
          ref={field}
          spellCheck={false}
          value={value}
        />
      ) : (
        <>
          <span className="flex min-w-0 flex-1 font-mono">
            <Clipped>{value}</Clipped>
          </span>
          <button
            aria-label={`Change ${label.toLowerCase()}`}
            className={`${QUIET_LINK} cursor-pointer`}
            onClick={() => {
              flushSync(() => {
                setChanging(true);
              });
              field.current?.focus();
              field.current?.select();
            }}
            ref={change}
            type="button"
          >
            Change
          </button>
        </>
      )}
    </FactRow>
  );
};
