"use client";

import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverTitle,
} from "@ui-sdk/react/popover";
import { useCallback, useEffect, useRef, useState } from "react";
import type { RefObject } from "react";

import { CopyLabel, CopyLink, useCopied } from "@/components/copy";
import {
  ACTION,
  BusyLabel,
  POPUP,
  POPUP_ITEM,
  POPUP_SURFACE,
  TAP,
} from "@/components/frame";
import { CloseIcon, MoreIcon } from "@/components/icons";
import { RunLog } from "@/components/run-log";
import { HUB_ACTIONS, requestAction, trustCommand } from "@/lib/actions";
import type { MachineAction, MachineActionState } from "@/lib/actions";
import { setAlarm } from "@/lib/alarm";
import { markSignedOut } from "@/lib/store";

/**
 * What a machine's actions share: which one asks or waits, and how to take it on. `zone` is the
 * Cloudflare zone a question about publishing names. `handleGone` gives up the question of an
 * action a new snapshot took off the page, or the others would wait for its answer for good.
 */
export const useMachineAction = (name: string, zone: string | null = null) => {
  const [state, setState] = useState<MachineActionState | null>(null);
  const active = useRef(true);
  const requestId = useRef(0);
  const sending = useRef<number | null>(null);
  const timer = useRef<ReturnType<typeof setAlarm>>(undefined);

  useEffect(() => {
    active.current = true;

    return () => {
      active.current = false;
      clearInterval(timer.current);
    };
  }, []);

  const send = async (action: MachineAction) => {
    if (sending.current !== null) {
      return;
    }

    clearInterval(timer.current);
    requestId.current += 1;
    const turn = requestId.current;
    sending.current = turn;
    setState({ action, phase: "sending" });

    const outcome = await requestAction(action, name);

    if (sending.current === turn) {
      sending.current = null;
    }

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
      timer.current = setAlarm(Date.now() + ttlMs, () => {
        setState(null);
      });
    }
  };

  const handleTrigger = (action: MachineAction) => {
    clearInterval(timer.current);

    if (HUB_ACTIONS[action].confirm === null) {
      void send(action);

      return;
    }

    setState({ action, phase: "confirming" });
  };

  const handleCancel = () => {
    clearInterval(timer.current);
    requestId.current += 1;
    sending.current = null;
    setState(null);
  };

  const handleConfirm = () => {
    if (state?.phase === "confirming") {
      void send(state.action);
    }
  };

  const handleGone = useCallback((action: MachineAction) => {
    setState((now) =>
      now?.phase === "confirming" && now.action === action ? null : now
    );
  }, []);

  return {
    handleCancel,
    handleConfirm,
    handleGone,
    handleTrigger,
    name,
    state,
    zone,
  };
};

export type MachineActionControl = ReturnType<typeof useMachineAction>;

/**
 * Gives focus back to `button` when it can take it again. A button that waits for the hub is
 * disabled meanwhile, and a question that is answered goes away with focus in it, so the browser
 * drops focus to the page; this puts it back where the person left it, unless they have moved on
 * to something else. When the button itself goes away with its answer, `button` is what held it.
 */
export const useFocusBack = (
  button: RefObject<HTMLElement | null>,
  away: boolean
) => {
  const wasAway = useRef(away);

  useEffect(() => {
    const lost =
      document.activeElement === null ||
      document.activeElement === document.body;

    if (wasAway.current && !away && lost) {
      button.current?.focus({ preventScroll: true });
    }

    wasAway.current = away;
  }, [away, button]);
};

/**
 * A button a popover hangs from: `attach` goes on the button as its ref, `element` is the button
 * once it is mounted, for the popover's anchor, and `ref` is the same button for {@link useFocusBack}.
 */
export const useAnchor = () => {
  const ref = useRef<HTMLButtonElement>(null);
  const [element, setElement] = useState<HTMLButtonElement | null>(null);

  const attach = useCallback((node: HTMLButtonElement | null) => {
    ref.current = node;
    setElement(node);
  }, []);

  return { attach, element, ref };
};

const CANCEL = `edge text-sm text-muted hover:text-fg cursor-pointer rounded-full px-4 py-1 [--fill:var(--page)] transition-[color,background-color,opacity] duration-(--speed-quick) ${TAP}`;

const CONFIRM = `bg-fg text-sm text-page cursor-pointer rounded-full px-4 py-1 hover:opacity-82 transition-[color,background-color,opacity] duration-(--speed-quick) ${TAP}`;

const askingOf = (
  state: MachineActionState | null,
  owns: readonly MachineAction[]
) =>
  state?.phase === "confirming" && owns.includes(state.action)
    ? state.action
    : null;

interface AskProps {
  anchor: HTMLButtonElement | null;
  confirmLabel: string;
  message: string;
  onCancel: () => void;
  onConfirm: () => void;
  open: boolean;
  sending: boolean;
}

/**
 * Asks before a step that is hard to take back, in a popover on the control that was pressed, so
 * the page does not move. Focus lands on Cancel, so a second Enter does not confirm by accident;
 * Escape and a press outside cancel, and a press on `anchor` is left to it, which takes the
 * question back. Focus goes back to `anchor` unless a request is on its way, while it is disabled.
 */
export const Ask = ({
  anchor,
  confirmLabel,
  message,
  onCancel,
  onConfirm,
  open,
  sending,
}: AskProps) => {
  const cancel = useRef<HTMLButtonElement>(null);

  return (
    <Popover
      onOpenChange={(opening, details) => {
        if (opening || !open) {
          return;
        }

        const target = details.event?.target;

        if (
          target instanceof Node &&
          anchor !== null &&
          anchor.contains(target)
        ) {
          details.cancel();

          return;
        }

        onCancel();
      }}
      open={open}
    >
      <PopoverContent
        align="end"
        anchor={anchor}
        className={`${POPUP_SURFACE} w-max max-w-[min(20rem,calc(100vw-2rem))] p-3 outline-none`}
        finalFocus={sending || anchor === null ? "none" : anchor}
        initialFocus={() => cancel.current}
        sideOffset={4}
      >
        <PopoverTitle
          className="text-muted text-sm leading-normal"
          render={<p />}
        >
          {message}
        </PopoverTitle>
        <div className="mt-3 flex items-center justify-end gap-2">
          <PopoverClose className={CANCEL} ref={cancel}>
            Cancel
          </PopoverClose>
          <button className={CONFIRM} onClick={onConfirm} type="button">
            {confirmLabel}
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
};

interface ActionAskProps {
  anchor: HTMLButtonElement | null;
  control: MachineActionControl;
  owns: readonly MachineAction[];
  question?: string;
}

const ActionAsk = ({ anchor, control, owns, question }: ActionAskProps) => {
  const { handleCancel, handleConfirm, handleGone, name, state, zone } =
    control;

  const asking = askingOf(state, owns);
  const [shown, setShown] = useState(asking);

  if (asking !== null && asking !== shown) {
    setShown(asking);
  }

  useEffect(
    () =>
      asking === null
        ? undefined
        : () => {
            handleGone(asking);
          },
    [asking, handleGone]
  );

  const spec = shown === null ? null : HUB_ACTIONS[shown];

  return (
    <Ask
      anchor={anchor}
      confirmLabel={spec?.label ?? ""}
      message={question ?? spec?.confirm?.(name, zone) ?? ""}
      onCancel={handleCancel}
      onConfirm={handleConfirm}
      open={asking !== null}
      sending={state?.phase === "sending"}
    />
  );
};

interface ActionButtonProps {
  action: MachineAction;
  className?: string;
  control: MachineActionControl;
  /** What it asks in place of the action's own question, where the caller knows more. */
  question?: string;
}

/**
 * One of a machine's actions as its own button. An action that asks first asks from it, and
 * pressing it again takes the question back; meanwhile the buttons that share its state wait.
 */
export const ActionButton = ({
  action,
  className = ACTION,
  control,
  question,
}: ActionButtonProps) => {
  const { handleCancel, handleTrigger, state } = control;
  const spec = HUB_ACTIONS[action];
  const { attach, element, ref } = useAnchor();
  const confirming = askingOf(state, [action]) !== null;
  const sending = state?.phase === "sending" && state.action === action;

  const disabled =
    state?.phase === "sending" ||
    (state?.phase === "confirming" && !confirming);

  useFocusBack(ref, confirming || sending);

  return (
    <>
      <button
        aria-busy={sending}
        aria-expanded={spec.confirm === null ? undefined : confirming}
        className={className}
        disabled={disabled}
        onClick={() => {
          if (confirming) {
            handleCancel();
          } else {
            handleTrigger(action);
          }
        }}
        ref={attach}
        type="button"
      >
        <BusyLabel busy={sending} idle={spec.label} working={spec.busyLabel} />
      </button>
      {spec.confirm === null ? null : (
        <ActionAsk
          anchor={element}
          control={control}
          owns={[action]}
          question={question}
        />
      )}
    </>
  );
};

interface ActionMenuProps {
  actions: readonly MachineAction[];
  control: MachineActionControl;
}

/**
 * A machine's actions behind one round button, beside the one thing a person opens it for. An
 * action that asks first asks from that button, and pressing it again takes the question back
 * rather than opening the menu. While an action asks or waits for the hub, every item is disabled,
 * as each button was, and the trigger stays enabled so focus is not dropped; once that ends, focus
 * that fell to the page goes back to the trigger.
 */
export const ActionMenu = ({ actions, control }: ActionMenuProps) => {
  const { handleCancel, handleTrigger, name, state } = control;
  const { attach, element, ref } = useAnchor();
  const sending = state?.phase === "sending";
  const busy = sending || state?.phase === "confirming";
  const asking = askingOf(state, actions) !== null;

  useFocusBack(ref, busy);

  if (actions.length === 0) {
    return null;
  }

  return (
    <>
      <Menu
        onOpenChange={(open, details) => {
          if (open && asking) {
            details.cancel();
            handleCancel();
          }
        }}
      >
        <MenuTrigger
          aria-busy={sending}
          aria-label={`More actions for ${name}`}
          className="edge text-muted hover:text-fg data-open:text-fg relative grid size-[1.8rem] shrink-0 cursor-pointer place-items-center rounded-full transition-[color,background-color,opacity] duration-(--speed-quick) [--fill:var(--page)] aria-busy:cursor-progress pointer-coarse:after:absolute pointer-coarse:after:-inset-2"
          ref={attach}
        >
          <MoreIcon className="size-4" />
        </MenuTrigger>
        <MenuContent
          align="end"
          className={`${POPUP} outline-none`}
          keepMounted
          sideOffset={4}
        >
          {actions.map((action) => (
            <MenuItem
              className={`${POPUP_ITEM} data-disabled:cursor-default data-disabled:opacity-50`}
              disabled={busy}
              key={action}
              onSelect={() => {
                handleTrigger(action);
              }}
              value={action}
            >
              {HUB_ACTIONS[action].label}
            </MenuItem>
          ))}
        </MenuContent>
      </Menu>
      <ActionAsk anchor={element} control={control} owns={actions} />
    </>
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
      className="enter border-line mt-4 flex flex-wrap items-center justify-between gap-3 border-t pt-3"
    >
      <p className="text-muted min-w-0 flex-[1_1_12rem] text-sm">{message}</p>
      <div className="flex shrink-0 items-center gap-2">
        <a
          className="bg-fg text-page rounded-full px-4 py-1 text-sm transition-[color,background-color,opacity] duration-(--speed-quick) hover:opacity-82"
          href={url}
          rel="noreferrer"
          target="_blank"
        >
          Open
        </a>
        <button
          aria-label={copied ? "Copied" : "Copy pairing link"}
          className="edge text-muted hover:text-fg cursor-pointer rounded-full px-4 py-1 text-sm transition-[color,background-color,opacity] duration-(--speed-quick) [--fill:var(--page)]"
          onClick={() => {
            void copy();
          }}
          type="button"
        >
          <CopyLabel copied={copied}>Copy</CopyLabel>
        </button>
        <button
          aria-label="Close pairing link"
          className="text-muted hover:text-fg grid size-7 cursor-pointer place-items-center rounded-full transition-[color,background-color,opacity] duration-(--speed-quick)"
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
        className="enter border-line text-muted mt-4 border-t pt-3 text-sm"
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
    <div className="enter border-line mt-4 flex flex-col gap-3 border-t pt-3">
      {following ? (
        <div className="flex items-center justify-between gap-3">
          <p
            aria-live="polite"
            className={`min-w-0 text-sm ${state.ok ? "text-muted" : "text-fg"}`}
          >
            {state.message}
          </p>
          <button
            aria-label="Close log"
            className="text-muted hover:text-fg grid size-7 cursor-pointer place-items-center rounded-full transition-[color,background-color,opacity] duration-(--speed-quick)"
            onClick={onDismiss}
            type="button"
          >
            <CloseIcon className="size-3.5" />
          </button>
        </div>
      ) : (
        <p
          aria-live="polite"
          className={`text-sm ${state.ok ? "text-muted" : "text-fg"}`}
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
  control: MachineActionControl;
  eligible: readonly MachineAction[];
  showLog?: boolean;
}

/**
 * What became of one of `eligible`: the line while the hub is asked, then its answer. The question
 * before it is the control's, in a popover, so nothing here shows it.
 */
export const ActionNotice = ({
  control: { handleCancel, name, state },
  eligible,
  showLog = true,
}: ActionNoticeProps) => {
  if (state === null || state.phase === "confirming") {
    return null;
  }

  const following = showLog && state.phase === "done" && state.run !== null;

  if (!eligible.includes(state.action) && !following) {
    return null;
  }

  return (
    <ActionResult
      name={name}
      onDismiss={handleCancel}
      showLog={showLog}
      state={state}
    />
  );
};

interface RunOnProps {
  command: string;
  name: string;
}

/** A command to run on a machine, in the middle of a sentence. Pressing the command copies it. */
export const RunOn = ({ command, name }: RunOnProps) => (
  <>
    Run{" "}
    <span className="[&_button]:inline [&_button]:text-left [&_button]:break-all">
      <CopyLink text={command} />
    </span>{" "}
    on {name}
  </>
);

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
      <RunOn command={trustCommand(hubKey)} name={name} /> to update it from
      here.
    </>
  );
};
