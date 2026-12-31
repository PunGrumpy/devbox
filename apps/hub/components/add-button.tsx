"use client";

import { useCallback, useState, useSyncExternalStore } from "react";
import type { ReactNode, Ref } from "react";

import { addPart } from "@/components/add-own";
import type { AddCode } from "@/components/add-own";
import { hub } from "@/components/has-hub";
import { useLeaving } from "@/components/use-leaving";

interface AddProps {
  buttonRef: Ref<HTMLButtonElement>;
  /** What it opens, once the code for it is here. */
  children: (code: AddCode, onClose: () => void) => ReactNode;
}

/** The button that opens Add, whose code comes once a pointer is on it or it is pressed. */
export const Add = ({ buttonRef, children }: AddProps) => {
  const { PILL, PlusIcon } = hub();
  const { again, ask, follow, getServerState, getState } = addPart();
  const [isOpen, setIsOpen] = useState(false);

  const part = useSyncExternalStore(follow, getState, getServerState);

  const onClose = useCallback(() => {
    setIsOpen(false);
  }, []);

  useLeaving(onClose);

  return (
    <>
      {isOpen && part.kind === "failed" ? (
        <span className="text-muted text-sm" role="alert">
          The list did not load.
        </span>
      ) : null}
      <button
        aria-busy={isOpen && part.kind === "coming"}
        aria-haspopup="dialog"
        className={`${PILL} cursor-pointer aria-busy:cursor-progress`}
        onClick={() => {
          setIsOpen(true);

          if (part.kind === "failed") {
            void again();
          } else {
            void ask();
          }
        }}
        onPointerEnter={() => {
          void ask();
        }}
        ref={buttonRef}
        type="button"
      >
        <PlusIcon />
        Add
      </button>
      {isOpen && part.kind === "there" ? children(part.part, onClose) : null}
    </>
  );
};
