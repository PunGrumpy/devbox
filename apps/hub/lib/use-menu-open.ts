import type { MenuProps } from "@ui-sdk/react/menu";
import { useEffect, useRef, useState } from "react";

import { isFocusLost } from "@/lib/page-focus";

type OnOpenChange = NonNullable<MenuProps["onOpenChange"]>;

/**
 * Whether one menu is open, for its `Menu`. The library drops focus to nothing when a press beside a
 * menu closes it, so this gives it back to the button once the press ends, unless the press put it
 * elsewhere. `refuses` says when it must stay closed.
 */
export const useMenuOpen = (refuses?: () => boolean) => {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLElement | null>(null);
  const press = useRef<AbortController | null>(null);

  useEffect(
    () => () => {
      press.current?.abort();
    },
    []
  );

  const onOpenChange: OnOpenChange = (next, details) => {
    if (next && refuses?.() === true) {
      details.cancel();

      return;
    }

    setOpen(next);
    press.current?.abort();

    if (next && details.event?.target instanceof Element) {
      opener.current = details.event.target.closest("button");
    }

    if (next || details.reason !== "outside-press") {
      return;
    }

    const ending = new AbortController();

    const giveBack = () => {
      ending.abort();
      setTimeout(() => {
        if (isFocusLost()) {
          opener.current?.focus({ preventScroll: true });
        }
      }, 0);
    };

    press.current = ending;
    window.addEventListener("pointerup", giveBack, { signal: ending.signal });
    window.addEventListener("pointercancel", giveBack, {
      signal: ending.signal,
    });
  };

  return { onOpenChange, open };
};
