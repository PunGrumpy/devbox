import { useEffect, useRef } from "react";
import type { FocusEvent, PointerEvent, RefObject } from "react";

import type { AskedBy } from "@/lib/list-store";

interface WaitingList {
  readonly catchUp: () => void;
  readonly waitWhile: (inUse: (by: AskedBy) => boolean) => () => void;
}

const isOnRow = (list: HTMLElement, element: Element | null) => {
  const row = element?.closest("li") ?? null;

  return row !== null && list.contains(row) && !row.querySelector("form");
};

/**
 * Keeps the rows of `list` where they are while a pointer or the focus is on one of them, so a poll
 * of `stores` moves nothing under it, and has them catch up after. A person who comes back to the
 * page sees the news at once, unless a question is open. Focus goes to the list when the row that
 * had it is gone. A row with a form in it never moves, so it does not count.
 */
export const useStillRows = (
  list: RefObject<HTMLElement | null>,
  stores: readonly WaitingList[]
) => {
  const pointed = useRef<Element | null>(null);
  const focused = useRef<Element | null>(null);

  useEffect(() => {
    const isInUse = (by: AskedBy) => {
      const rows = list.current;

      if (rows === null) {
        return false;
      }

      return (
        rows.querySelector('[aria-expanded="true"]') !== null ||
        (by === "poll" &&
          (isOnRow(rows, pointed.current) ||
            isOnRow(rows, document.activeElement)))
      );
    };

    const ends = stores.map((store) => store.waitWhile(isInUse));

    return () => {
      for (const end of ends) {
        end();
      }
    };
  }, [list, stores]);

  useEffect(() => {
    if (focused.current === null || focused.current.isConnected) {
      return;
    }

    focused.current = null;

    if (document.activeElement === document.body) {
      list.current?.focus({ preventScroll: true });
    }
  });

  const catchUp = () => {
    setTimeout(() => {
      for (const store of stores) {
        store.catchUp();
      }
    }, 0);
  };

  return {
    onBlur: ({ target }: FocusEvent) => {
      queueMicrotask(() => {
        if (target.isConnected && focused.current === target) {
          focused.current = null;
        }
      });
      catchUp();
    },
    onFocus: ({ target }: FocusEvent) => {
      focused.current = target;
    },
    onPointerLeave: () => {
      pointed.current = null;
      catchUp();
    },
    onPointerOver: ({ pointerType, target }: PointerEvent) => {
      pointed.current =
        pointerType === "mouse" && target instanceof Element ? target : null;
      catchUp();
    },
  };
};
