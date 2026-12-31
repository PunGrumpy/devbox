"use client";

import { useEffect, useState } from "react";
import type { ChangeEvent, PropsWithChildren, ReactNode } from "react";

import { ChosenMark } from "@/components/mark";
import { setAlarm } from "@/lib/alarm";
import { timeLeft } from "@/lib/sheet";

const FIELD_BOX =
  "edge text-sm text-fg rounded-panel placeholder:text-muted w-full px-3 font-mono [--fill:var(--surface)] aria-invalid:[--edge-line:var(--destructive)]";

/** A field of a form, on the surface, its edge in the failing colour while it is invalid. */
export const FIELD = `${FIELD_BOX} h-(--control)`;

/** Something a form just put in front of the person, which fades in from a little below its place. */
export const ARRIVE =
  "transition-[opacity,translate] duration-(--speed-enter) ease-(--ease-out) starting:translate-y-1 starting:opacity-0 motion-reduce:transition-none";

interface StepProps extends PropsWithChildren {
  /** `h2` on a page of its own, whose title is the `h1`, and `h3` in a dialog. */
  heading?: "h2" | "h3";
  number: number;
  title: string;
}

/** One numbered step of a form, on a list of them. */
export const Step = ({
  children,
  heading: Heading = "h3",
  number,
  title,
}: StepProps) => (
  <li className="grid grid-cols-[1.375rem_minmax(0,1fr)] gap-x-3">
    <span
      aria-hidden="true"
      className="border-line text-muted bg-surface grid size-5.5 place-items-center rounded-full border-[0.5px] font-mono text-xs tabular-nums"
    >
      {number}
    </span>
    <div className="flex min-w-0 flex-col gap-3">
      <Heading className="text-fg flex min-h-5.5 items-center text-sm">
        {title}
      </Heading>
      {children}
    </div>
  </li>
);

interface InputProps {
  /** Set where nothing is lost when an error pushes what follows down, so no room is kept for it. */
  gives?: boolean;
  /** What to know about the field, in the line under it while nothing is wrong. */
  hint?: ReactNode;
  id: string;
  label: string;
  /** How many lines the field stands on, for one that takes several. */
  lines?: number;
  list?: string;
  onChange: (value: string) => void;
  placeholder: string;
  problem: string | undefined;
  /** Set while what is typed is being sent, so nothing typed since is lost with the answer. */
  readOnly?: boolean;
  /** Set where what is typed must not be read over a shoulder. */
  secret?: boolean;
  /** What it goes in as, where that is not what was typed. */
  sent?: string;
  shown: boolean;
  value: string;
}

/** What a field goes in as, for one whose words are read as something else. */
export const SentAs = ({ id, sent }: { id: string; sent: string }) => (
  <span className="text-muted min-w-0 text-xs wrap-anywhere" id={id}>
    Will be <span className="text-fg font-mono">{sent}</span>
  </span>
);

/**
 * A labelled field with room under it for its hint, or for what is wrong with it, kept so nothing
 * below moves when one takes the place of the other.
 */
export const Input = ({
  gives = false,
  hint,
  id,
  label,
  lines,
  list,
  onChange,
  placeholder,
  problem,
  readOnly = false,
  secret = false,
  sent,
  shown,
  value,
}: InputProps) => {
  const invalid = problem !== undefined && shown;
  const hintId = hint === undefined ? undefined : `${id}-hint`;

  const field = {
    "aria-describedby":
      [
        sent === undefined ? null : `${id}-sent`,
        invalid ? `${id}-note` : hintId,
      ]
        .filter(Boolean)
        .join(" ") || undefined,
    "aria-invalid": invalid,
    autoComplete: secret ? "new-password" : "off",
    onChange: ({ target }: ChangeEvent<{ value: string }>) => {
      onChange(target.value);
    },
    spellCheck: false,
    id,
    placeholder,
    readOnly,
    value,
  };

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex items-baseline justify-between gap-4">
        <label className="text-muted text-sm" htmlFor={id}>
          {label}
        </label>
        {sent === undefined ? null : <SentAs id={`${id}-sent`} sent={sent} />}
      </div>
      {lines === undefined ? (
        <input
          className={FIELD}
          list={list}
          type={secret ? "password" : "text"}
          {...field}
        />
      ) : (
        <textarea
          className={`${FIELD_BOX} resize-y py-2`}
          rows={lines}
          {...field}
        />
      )}
      <div
        className={`grid grid-cols-1 text-xs *:[grid-area:1/1] ${gives && hint === undefined && !invalid ? "hidden" : ""}`}
      >
        <p className="text-fg min-h-4" id={`${id}-note`}>
          {invalid ? problem : null}
        </p>
        {hint === undefined ? null : (
          <div
            className={`text-muted flex flex-col gap-1 leading-normal wrap-anywhere ${invalid ? "invisible" : ""}`}
            id={hintId}
          >
            {hint}
          </div>
        )}
      </div>
    </div>
  );
};

interface TickProps {
  id?: string;
  label: string;
  on: boolean;
  onPress: () => void;
  /** What it means to have it on. */
  why: string;
}

/** One thing a form does only when it is ticked, with what that means under its name. */
export const Tick = ({ id, label, on, onPress, why }: TickProps) => (
  <button
    aria-pressed={on}
    className="edge rounded-panel hover:text-fg aria-pressed:text-fg text-muted flex min-w-0 cursor-pointer flex-col items-start gap-1 px-3 py-2 text-left transition-[color,background-color] duration-(--speed-quick) [--fill:var(--surface)] aria-pressed:[--fill:var(--hover)]"
    id={id}
    onClick={onPress}
    type="button"
  >
    <span className="flex w-full items-center gap-2 text-sm">
      <span className="min-w-0 flex-1 wrap-anywhere">{label}</span>
      <ChosenMark on={on} />
    </span>
    <span className="text-muted text-xs wrap-anywhere">{why}</span>
  </button>
);

interface ActionRowProps extends PropsWithChildren {
  note?: ReactNode;
}

/** What a step does, at the right, with what to know about it at the left. */
export const ActionRow = ({ children, note }: ActionRowProps) => (
  <div className="flex min-h-8 flex-wrap items-center gap-x-4 gap-y-2">
    <div className="text-muted flex min-w-0 flex-[1_1_14rem] items-center gap-2 text-sm">
      {note}
    </div>
    <div className="ml-auto flex shrink-0 items-center gap-2">{children}</div>
  </div>
);

/** How long a one-time code still works, by the second. */
export const Countdown = ({ expiresAt }: { expiresAt: string }) => {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 1000);

    return () => {
      window.clearInterval(timer);
    };
  }, []);

  return <span className="tabular-nums">{timeLeft(expiresAt, now)}</span>;
};

interface ExpiryProps {
  code: string;
  expiresAt: string;
  onExpired: (code: string) => void;
}

/** Says once that a one-time code ran out. */
export const Expiry = ({ code, expiresAt, onExpired }: ExpiryProps) => {
  useEffect(() => {
    const alarm = setAlarm(Date.parse(expiresAt), () => {
      onExpired(code);
    });

    return () => {
      clearInterval(alarm);
    };
  }, [code, expiresAt, onExpired]);

  return null;
};
