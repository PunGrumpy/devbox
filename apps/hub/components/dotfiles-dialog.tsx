"use client";

import "./dotfiles.css";
import { useEffectEvent, useId, useLayoutEffect, useRef } from "react";
import type { PropsWithChildren, ReactNode } from "react";

import { CloseIcon } from "@/components/icons";
import { Clipped } from "@/components/popover";
import { hasPressedHere, isByKey } from "@/lib/by-key";
import { settled, usePressBeside } from "@/lib/dialog";
import { focusPage, isFocusLost } from "@/lib/page-focus";

interface DotDialogProps extends PropsWithChildren {
  /** What stands beside the title, such as a mark that says the text changed. */
  beside?: ReactNode;
  foot: ReactNode;
  /**
   * Set for one that an address opens. It may come long after that, with an answer, and then closes
   * unseen where a person has pressed something meanwhile, so it takes the focus from nobody.
   */
  isByAddress?: boolean;
  /** Whether it stays open now, since the hub was asked for something. */
  isHeld?: boolean;
  /** Set for one that a page of text stands in. */
  isWide?: boolean;
  /** Set for a title that is a path. */
  isPath?: boolean;
  onClose: () => void;
  /** Set for a title by other people, which shows in full however long it is. */
  isWhole?: boolean;
  /** Whether a press beside it leaves it open, where that would lose something. */
  staysBeside?: boolean;
  title: string;
}

/**
 * A dialog over the page, open for as long as it is there: its head and its foot stand still, and what
 * is between them scrolls. What carries `data-first` in it has the keyboard at the start. What had it
 * before gets it back, or the page where that is gone.
 */
export const DotDialog = ({
  beside,
  children,
  foot,
  isByAddress = false,
  isHeld = false,
  isPath = false,
  isWhole = false,
  isWide = false,
  onClose,
  staysBeside = false,
  title,
}: DotDialogProps) => {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const isLeaving = useRef(false);
  const before = useRef<Element | null>(null);

  const isTooLate = useEffectEvent(() => {
    if (!isByAddress || !hasPressedHere()) {
      return false;
    }

    onClose();

    return true;
  });

  useLayoutEffect(() => {
    const panel = dialog.current;

    if (panel?.open === false) {
      if (isTooLate()) {
        return () => null;
      }

      before.current = document.activeElement;
      panel.toggleAttribute("data-still", isByKey());
      panel.showModal();
    }

    const first = panel?.querySelector<HTMLElement>("[data-first]") ?? panel;
    first?.focus({ preventScroll: true });

    return () => {
      const back = before.current;

      queueMicrotask(() => {
        if (isFocusLost() && back instanceof HTMLElement) {
          back.focus({ preventScroll: true });
        }

        if (isFocusLost()) {
          focusPage();
        }
      });
    };
  }, []);

  const leave = async () => {
    const panel = dialog.current;

    if (isHeld || isLeaving.current || panel === null) {
      return;
    }

    isLeaving.current = true;
    panel.toggleAttribute("data-still", isByKey());
    panel.close();
    await settled(panel);
    isLeaving.current = false;
    onClose();
  };

  usePressBeside(dialog, () => {
    if (!staysBeside) {
      void leave();
    }
  });

  return (
    <dialog
      aria-labelledby={id}
      className={`add bg-surface text-fg rounded-frame overflow-hidden font-sans outline-none ${isWide ? "dot-wide" : ""}`}
      onCancel={(event) => {
        if (event.target === event.currentTarget) {
          event.preventDefault();
          void leave();
        }
      }}
      onClose={(event) => {
        if (event.target !== event.currentTarget || isLeaving.current) {
          return;
        }

        if (isHeld) {
          event.currentTarget.showModal();
        } else {
          onClose();
        }
      }}
      ref={dialog}
      tabIndex={-1}
    >
      <div className="dot-dialog-body flex min-h-0 flex-col">
        <header
          className={`flex shrink-0 gap-3 py-2 pr-2 pl-4 ${isWhole ? "items-start" : "items-center"}`}
        >
          <h2
            className={`min-w-0 text-sm ${isPath ? "font-mono" : "font-heading"} ${isWhole ? "max-h-[30dvh] overflow-y-auto overscroll-contain py-2 leading-6 wrap-anywhere" : ""}`}
            id={id}
          >
            {isWhole ? <bdi>{title}</bdi> : <Clipped>{title}</Clipped>}
          </h2>
          {beside}
          <button
            aria-label="Close"
            className="text-muted hover:text-fg hover:bg-fg/8 off:opacity-50 ml-auto grid size-10 shrink-0 cursor-pointer place-items-center rounded-full transition-[color,background-color] duration-(--speed-quick)"
            disabled={isHeld}
            onClick={() => {
              void leave();
            }}
            type="button"
          >
            <CloseIcon className="size-3.5" />
          </button>
        </header>
        {children}
        <footer className="border-line flex shrink-0 flex-wrap items-center justify-end gap-x-4 gap-y-2 border-t p-3 pl-4">
          {foot}
        </footer>
      </div>
    </dialog>
  );
};
