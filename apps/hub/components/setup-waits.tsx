"use client";

import { useRef, useState } from "react";

import { DotDialog } from "@/components/dotfiles-dialog";
import { ACTION, BusyLabel, PANEL, SMALL_ACTION } from "@/components/frame";
import { Refusal, SeverityMark } from "@/components/mark";
import { useOneStop } from "@/components/use-one-stop";
import { useMay } from "@/lib/my-role";
import type { Stop } from "@/lib/one-stop";
import { isFocusLost } from "@/lib/page-focus";
import { setupsStore } from "@/lib/setups-store";
import { standsStill } from "@/lib/setups-view";
import {
  broughtWords,
  pressedWords,
  stateWords,
  waitingWords,
  waitsFor,
} from "@/lib/setups-waits";

import type { Setup, SetupWait } from "../../../packages/machine/src/setup";

interface WaitRowProps {
  isSending: boolean;
  name: string;
  onCancel: (() => void) | null;
  pressing: Parameters<typeof stateWords>[1];
  setup: Setup;
  stop: Stop;
  wait: SetupWait;
}

const WaitRow = ({
  isSending,
  name,
  onCancel,
  pressing,
  setup,
  stop,
  wait,
}: WaitRowProps) => {
  const brought = broughtWords(setup, wait);
  const state = stateWords(wait, pressing);
  const isTrouble = standsStill(wait) || wait.tries > 0;

  return (
    <li className="flex min-h-14 min-w-0 flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
      <div className="min-w-0 flex-1 basis-40">
        <p className="font-heading text-sm wrap-anywhere">{brought}</p>
        <p className="text-muted text-xs wrap-anywhere">{pressedWords(wait)}</p>
        {state === null ? null : (
          <p className="text-muted flex items-start gap-2 pt-1 text-xs">
            {isTrouble ? <SeverityMark severity="warning" /> : null}
            <span className="min-w-0 wrap-anywhere">{state}</span>
          </p>
        )}
      </div>
      {onCancel === null ? null : (
        <button
          {...stop}
          aria-busy={isSending}
          aria-disabled={isSending}
          aria-label={`Cancel ${brought} for ${name}`}
          className={SMALL_ACTION}
          onClick={onCancel}
          type="button"
        >
          <BusyLabel busy={isSending} idle="Cancel" working="Canceling…" />
        </button>
      )}
    </li>
  );
};

interface SetupWaitsProps {
  isOff: boolean;
  /** What the button on the machine's line says that gives it what stands still, or null without one. */
  label: string | null;
  name: string;
  onClose: () => void;
  setup: Setup;
}

/** What waits for a machine: who pressed for it, when and until which day, each to take back alone. */
export const SetupWaits = ({
  isOff,
  label,
  name,
  onClose,
  setup,
}: SetupWaitsProps) => {
  const may = useMay();
  const close = useRef<HTMLButtonElement>(null);
  const [sending, setSending] = useState<string | null>(null);
  const [why, setWhy] = useState<string | null>(null);
  const waits = waitsFor(setup, name);
  const pressing = { isOff, label, name, mayGive: may("give") };
  const { onKeyDownCapture, stopAt } = useOneStop(waits.map(({ id }) => id));

  const cancel = async (id: string) => {
    if (sending !== null) {
      return;
    }

    setSending(id);
    setWhy(null);

    const outcome = await setupsStore.cancel(setup.id, id);

    setSending(null);
    setWhy(outcome.ok ? null : outcome.message);

    if (isFocusLost()) {
      close.current?.focus();
    }
  };

  return (
    <DotDialog
      foot={
        <button className={ACTION} onClick={onClose} ref={close} type="button">
          Close
        </button>
      }
      onClose={onClose}
      title={`Waits for ${name}`}
    >
      <div className="flex min-h-0 flex-col gap-4 overflow-y-auto p-4 pt-2 text-sm">
        <p className="text-muted wrap-anywhere">
          {waitingWords(waits, pressing)}
        </p>
        {waits.length === 0 ? null : (
          <ul
            className={`${PANEL} divide-line shrink-0 divide-y`}
            onKeyDownCapture={onKeyDownCapture}
          >
            {waits.map((wait) => (
              <WaitRow
                isSending={sending === wait.id}
                key={wait.id}
                name={name}
                onCancel={
                  may("cancel-wait")
                    ? () => {
                        void cancel(wait.id);
                      }
                    : null
                }
                pressing={pressing}
                setup={setup}
                stop={stopAt(wait.id)}
                wait={wait}
              />
            ))}
          </ul>
        )}
        <div aria-live="polite">
          {why === null ? null : <Refusal>{why}</Refusal>}
        </div>
      </div>
    </DotDialog>
  );
};
