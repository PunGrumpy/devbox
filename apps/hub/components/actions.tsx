"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { RefObject } from "react";

import { CopyLabel, CopyLink, useCopied } from "@/components/copy";
import { ACTION, BusyLabel } from "@/components/frame";
import { CloseIcon } from "@/components/icons";
import { RunLog } from "@/components/run-log";
import { HUB_ACTIONS, requestAction, trustCommand } from "@/lib/actions";
import type { MachineAction, MachineActionState } from "@/lib/actions";
import { markSignedOut } from "@/lib/store";

export const useMachineAction = (name: string) => {
  const [state, setState] = useState<MachineActionState | null>(null);
  const active = useRef(true);
  const requestId = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    active.current = true;

    return () => {
      active.current = false;
      clearTimeout(timer.current);
    };
  }, []);

  const send = async (action: MachineAction) => {
    clearTimeout(timer.current);
    requestId.current += 1;
    const turn = requestId.current;
    setState({ action, phase: "sending" });

    const outcome = await requestAction(action, name);

    if (!active.current || turn !== requestId.current) {
      return;
    }

    if (outcome.signedOut) {
      setState(null);
      markSignedOut();

      return;
    }

    setState({
      action,
      message: outcome.message,
      ok: outcome.ok,
      phase: "done",
      run: outcome.run,
      url: outcome.url,
    });

    const { ttlMs } = HUB_ACTIONS[action];

    if (outcome.ok && ttlMs !== null) {
      timer.current = setTimeout(() => {
        setState(null);
      }, ttlMs);
    }
  };

  const handleTrigger = (action: MachineAction) => {
    clearTimeout(timer.current);

    if (HUB_ACTIONS[action].confirm === null) {
      void send(action);

      return;
    }

    setState({ action, phase: "confirming" });
  };

  const handleCancel = () => {
    clearTimeout(timer.current);
    requestId.current += 1;
    setState(null);
  };

  const handleConfirm = () => {
    if (state?.phase === "confirming") {
      void send(state.action);
    }
  };

  return {
    handleCancel,
    handleConfirm,
    handleTrigger,
    state,
  };
};

interface ActionButtonProps {
  action: MachineAction;
  onTrigger: (action: MachineAction) => void;
  state: MachineActionState | null;
}

/**
 * Gives focus back to `button` when it can take it again. A button that asks first, or waits for
 * the hub, is disabled meanwhile, so the browser drops focus to the page; this puts it back where
 * the person left it, unless they have moved on to something else.
 */
export const useFocusBack = (
  button: RefObject<HTMLButtonElement | null>,
  away: boolean
) => {
  const wasAway = useRef(away);

  useEffect(() => {
    const lost =
      document.activeElement === null ||
      document.activeElement === document.body;

    if (wasAway.current && !away && lost) {
      button.current?.focus();
    }

    wasAway.current = away;
  }, [away, button]);
};

export const ActionButton = ({
  action,
  onTrigger,
  state,
}: ActionButtonProps) => {
  const spec = HUB_ACTIONS[action];
  const button = useRef<HTMLButtonElement>(null);
  const confirming = state?.phase === "confirming" && state.action === action;
  const sending = state?.phase === "sending" && state.action === action;
  const disabled = confirming || state?.phase === "sending";

  useFocusBack(button, confirming || sending);

  return (
    <button
      aria-busy={sending}
      aria-expanded={spec.confirm === null ? undefined : confirming}
      className={ACTION}
      disabled={disabled}
      onClick={() => {
        onTrigger(action);
      }}
      ref={button}
      type="button"
    >
      <BusyLabel busy={sending} idle={spec.label} working={spec.busyLabel} />
    </button>
  );
};

interface ActionConfirmProps {
  confirmLabel: string;
  message: string;
  onCancel: () => void;
  onConfirm: () => void;
}

/**
 * Asks before a step that is hard to take back. Focus lands on Cancel, so a second Enter does not
 * confirm by accident, and Escape cancels.
 */
export const ActionConfirm = ({
  confirmLabel,
  message,
  onCancel,
  onConfirm,
}: ActionConfirmProps) => {
  const box = useRef<HTMLDivElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const cancelNow = useEffectEvent(onCancel);

  useEffect(() => {
    const element = box.current;

    cancel.current?.focus();

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        cancelNow();
      }
    };

    element?.addEventListener("keydown", onKey);

    return () => {
      element?.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <div
      className="enter border-rule mt-4 flex flex-wrap items-center justify-between gap-3 border-t pt-3"
      ref={box}
    >
      <p className="text-nav text-soft min-w-0 flex-[1_1_14rem]">{message}</p>
      <div className="flex shrink-0 items-center gap-2">
        <button
          className="edge text-nav text-soft hover:text-ink press cursor-pointer rounded-full px-3.5 py-1 [--fill:var(--paper)]"
          onClick={onCancel}
          ref={cancel}
          type="button"
        >
          Cancel
        </button>
        <button
          className="bg-ink text-nav text-paper press cursor-pointer rounded-full px-3.5 py-1 hover:opacity-80"
          onClick={onConfirm}
          type="button"
        >
          {confirmLabel}
        </button>
      </div>
    </div>
  );
};

interface LinkResultBarProps {
  message: string;
  onDismiss: () => void;
  url: string;
}

const LinkResultBar = ({ message, onDismiss, url }: LinkResultBarProps) => {
  const { copied, copy } = useCopied(url);

  return (
    <div
      aria-live="polite"
      className="enter border-rule mt-4 flex flex-wrap items-center justify-between gap-3 border-t pt-3"
    >
      <p className="text-nav text-soft min-w-0 flex-[1_1_12rem]">{message}</p>
      <div className="flex shrink-0 items-center gap-2">
        <a
          className="bg-ink text-nav text-paper press rounded-full px-3.5 py-1 hover:opacity-80"
          href={url}
          rel="noreferrer"
          target="_blank"
        >
          Open
        </a>
        <button
          aria-label={copied ? "Copied" : "Copy pairing link"}
          className="edge text-nav text-soft hover:text-ink press cursor-pointer rounded-full px-3.5 py-1 [--fill:var(--paper)]"
          onClick={() => {
            void copy();
          }}
          type="button"
        >
          <CopyLabel copied={copied}>Copy</CopyLabel>
        </button>
        <button
          aria-label="Close pairing link"
          className="text-muted hover:text-ink press grid size-7 cursor-pointer place-items-center rounded-full"
          onClick={onDismiss}
          type="button"
        >
          <CloseIcon className="size-3.5" />
        </button>
      </div>
    </div>
  );
};

interface ActionResultProps {
  name: string;
  onDismiss: () => void;
  showLog?: boolean;
  state: Exclude<MachineActionState, { readonly phase: "confirming" }>;
}

export const ActionResult = ({
  name,
  onDismiss,
  showLog = true,
  state,
}: ActionResultProps) => {
  if (state.phase === "sending") {
    return (
      <p
        aria-live="polite"
        className="enter border-rule text-nav text-muted mt-4 border-t pt-3"
      >
        {HUB_ACTIONS[state.action].sending(name)}
      </p>
    );
  }

  if (state.ok && state.url !== null) {
    return (
      <LinkResultBar
        key={state.url}
        message={state.message}
        onDismiss={onDismiss}
        url={state.url}
      />
    );
  }

  const run = showLog ? state.run : null;
  const following = run !== null;

  return (
    <div className="enter border-rule mt-4 flex flex-col gap-3 border-t pt-3">
      {following ? (
        <div className="flex items-center justify-between gap-3">
          <p
            aria-live="polite"
            className={`text-nav min-w-0 ${state.ok ? "text-soft" : "text-ink"}`}
          >
            {state.message}
          </p>
          <button
            aria-label="Close log"
            className="text-muted hover:text-ink press grid size-7 cursor-pointer place-items-center rounded-full"
            onClick={onDismiss}
            type="button"
          >
            <CloseIcon className="size-3.5" />
          </button>
        </div>
      ) : (
        <p
          aria-live="polite"
          className={`text-nav ${state.ok ? "text-soft" : "text-ink"}`}
        >
          {state.message}
        </p>
      )}
      {run === null ? null : (
        <RunLog key={run} machine={name} run={run} tail={[]} />
      )}
    </div>
  );
};

interface ActionNoticeProps {
  eligible: readonly MachineAction[];
  name: string;
  onCancel: () => void;
  onConfirm: () => void;
  showLog?: boolean;
  state: MachineActionState | null;
  zone: string | null;
}

export const ActionNotice = ({
  eligible,
  name,
  onCancel,
  onConfirm,
  showLog = true,
  state,
  zone,
}: ActionNoticeProps) => {
  if (state === null) {
    return null;
  }

  const following = showLog && state.phase === "done" && state.run !== null;

  if (!eligible.includes(state.action) && !following) {
    return null;
  }

  if (state.phase === "confirming") {
    const spec = HUB_ACTIONS[state.action];

    if (spec.confirm === null) {
      return null;
    }

    return (
      <ActionConfirm
        confirmLabel={spec.label}
        message={spec.confirm(name, zone)}
        onCancel={onCancel}
        onConfirm={onConfirm}
      />
    );
  }

  return (
    <ActionResult
      name={name}
      onDismiss={onCancel}
      showLog={showLog}
      state={state}
    />
  );
};

interface UntrustedNoteProps {
  hubKey: string | null;
  name: string;
  show: boolean;
}

export const UntrustedNote = ({ hubKey, name, show }: UntrustedNoteProps) => {
  if (!show || hubKey === null || hubKey === "") {
    return null;
  }

  return (
    <>
      {" "}
      Run{" "}
      <span className="[&_button]:inline [&_button]:text-left [&_button]:break-all">
        <CopyLink text={trustCommand(hubKey)} />
      </span>{" "}
      on {name} to update it from here.
    </>
  );
};
