import { useEffect, useEffectEvent, useRef } from "react";
import type { RefObject } from "react";

/** Waits for a dialog to finish leaving. */
export const settled = async (dialog: HTMLDialogElement) => {
  await Promise.allSettled(
    dialog.getAnimations().map(async ({ finished }) => await finished)
  );
};

/** Hears a press that starts and ends beside a dialog, on what it stands over. */
export const usePressBeside = (
  dialog: RefObject<HTMLDialogElement | null>,
  onPress: () => void
) => {
  const from = useRef<EventTarget | null>(null);
  const tell = useEffectEvent(onPress);

  useEffect(() => {
    const panel = dialog.current;

    const onDown = ({ target }: Event) => {
      from.current = target;
    };

    const onClick = ({ target }: Event) => {
      if (target === panel && from.current === panel) {
        tell();
      }
    };

    panel?.addEventListener("pointerdown", onDown);
    panel?.addEventListener("click", onClick);

    return () => {
      panel?.removeEventListener("pointerdown", onDown);
      panel?.removeEventListener("click", onClick);
    };
  }, [dialog]);
};
