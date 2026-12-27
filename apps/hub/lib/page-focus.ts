/** Gives focus to the page itself, where what had it is gone and nothing better can take it. */
export const focusPage = () => {
  document
    .querySelector<HTMLElement>("#content")
    ?.focus({ preventScroll: true });
};

/** Whether the browser dropped focus to nothing, as it does when what has it goes or is disabled. */
export const isFocusLost = () =>
  document.activeElement === null || document.activeElement === document.body;

/**
 * Gives focus to the page when what had it inside `within` leaves, as a row does with its machine.
 * It waits a task, so whoever knows a better place puts focus there first. Returns how to stop.
 */
export const keepFocus = (within: HTMLElement) => {
  let last: EventTarget | null = null;
  let soon: ReturnType<typeof setTimeout> | undefined;

  const onFocus = ({ target }: FocusEvent) => {
    last = target;
  };

  const watch = new MutationObserver(() => {
    if (!(last instanceof Element) || last.isConnected) {
      return;
    }

    last = null;
    clearTimeout(soon);
    soon = setTimeout(() => {
      if (isFocusLost()) {
        focusPage();
      }
    }, 0);
  });

  within.addEventListener("focusin", onFocus);
  watch.observe(within, { childList: true, subtree: true });

  return () => {
    clearTimeout(soon);
    watch.disconnect();
    within.removeEventListener("focusin", onFocus);
  };
};
