"use client";

import { useEffect, useRef, useState } from "react";

import { Ask, useFocusNext } from "@/components/actions";
import { CloseIcon } from "@/components/icons";
import { SeverityMark } from "@/components/mark";
import { restartQuestion } from "@/lib/host";
import { requestRestart } from "@/lib/ops";
import { markSignedOut } from "@/lib/store";

/** How a restart goes: the page asks the person, then the machine, and then says what it answered. */
export type Restart =
  | { readonly phase: "asking"; readonly unit: string }
  | { readonly phase: "sending"; readonly unit: string }
  | {
      readonly message: string;
      readonly ok: boolean;
      readonly phase: "done";
      readonly unit: string;
    };

/** Restarts one service of the machine `name` at a time, after a question that names it. */
export const useRestart = (name: string) => {
  const [restart, setRestart] = useState<Restart | null>(null);
  const anchor = useRef<HTMLButtonElement | null>(null);
  const [element, setElement] = useState<HTMLButtonElement | null>(null);
  const turn = useRef(0);
  const sending = useRef<number | null>(null);
  const live = useRef(true);

  useEffect(() => {
    live.current = true;

    return () => {
      live.current = false;
    };
  }, []);

  useFocusNext(
    anchor,
    restart?.phase === "asking" || restart?.phase === "sending"
  );

  const send = async (unit: string) => {
    if (sending.current !== null) {
      return;
    }

    turn.current += 1;
    const mine = turn.current;
    sending.current = mine;
    setRestart({ phase: "sending", unit });

    const outcome = await requestRestart(name, unit);

    if (sending.current === mine) {
      sending.current = null;
    }

    if (!live.current || mine !== turn.current) {
      return;
    }

    if (!outcome.ok && outcome.signedOut) {
      setRestart(null);
      markSignedOut();

      return;
    }

    setRestart({
      message: outcome.ok ? outcome.value : outcome.message,
      ok: outcome.ok,
      phase: "done",
      unit,
    });
  };

  return {
    ask: (unit: string, button: HTMLButtonElement) => {
      anchor.current = button;
      setElement(button);
      setRestart({ phase: "asking", unit });
    },
    cancel: () => {
      turn.current += 1;
      sending.current = null;
      setRestart(null);
    },
    confirm: () => {
      if (restart?.phase === "asking") {
        void send(restart.unit);
      }
    },
    element,
    restart,
  };
};

/** The question before a restart, at the button that asked for it. */
export const RestartAsk = ({
  control: { cancel, confirm, element, restart },
  machine,
}: {
  control: ReturnType<typeof useRestart>;
  machine: string;
}) => (
  <Ask
    anchor={element}
    confirmLabel="Restart"
    message={restart === null ? "" : restartQuestion(machine, restart.unit)}
    onCancel={cancel}
    onConfirm={confirm}
    open={restart?.phase === "asking"}
    sending={restart?.phase === "sending"}
  />
);

/** What the machine answered to a restart, or that it is asked now. */
export const RestartNotice = ({
  machine,
  onClose,
  restart,
}: {
  machine: string;
  onClose: () => void;
  restart: Restart | null;
}) => {
  if (restart?.phase === "sending") {
    return (
      <p aria-live="polite" className="text-muted text-sm wrap-anywhere">
        {`Asking ${machine} to restart ${restart.unit}…`}
      </p>
    );
  }

  return restart?.phase === "done" ? (
    <div
      aria-live="polite"
      className="enter flex items-start gap-3 text-sm leading-normal wrap-anywhere"
    >
      {restart.ok ? null : <SeverityMark severity="urgent" />}
      <p className={`min-w-0 flex-1 ${restart.ok ? "text-muted" : "text-fg"}`}>
        {restart.message}
      </p>
      <button
        aria-label="Close"
        className="text-muted hover:text-fg -mt-1 grid size-7 shrink-0 cursor-pointer place-items-center rounded-full transition-[color,background-color,opacity] duration-(--speed-quick)"
        onClick={onClose}
        type="button"
      >
        <CloseIcon className="size-3.5" />
      </button>
    </div>
  ) : null;
};
