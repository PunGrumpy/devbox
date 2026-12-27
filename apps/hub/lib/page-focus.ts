/** Gives focus to the page itself, where what had it is gone and nothing better can take it. */
export const focusPage = () => {
  document
    .querySelector<HTMLElement>("#content")
    ?.focus({ preventScroll: true });
};

/** Whether the browser dropped focus to nothing, as it does when what has it goes or is disabled. */
export const isFocusLost = () =>
  document.activeElement === null || document.activeElement === document.body;

const SETTLED_MS = 100;

const isGone = (element: Element) =>
  !element.isConnected || element.closest("[hidden]") !== null;

/**
 * Gives focus to the page when what had it leaves, as a row does with its machine, or is hidden, as
 * a tab's panel is. It waits a moment, so whoever knows a better place puts focus there first.
 * Returns how to stop.
 */
export const keepFocus = () => {
  let last: EventTarget | null = null;
  let soon: ReturnType<typeof setTimeout> | undefined;

  const onFocus = ({ target }: FocusEvent) => {
    last = target;
  };

  const watch = new MutationObserver(() => {
    if (!(last instanceof Element && isGone(last))) {
      return;
    }

    last = null;
    clearTimeout(soon);
    soon = setTimeout(() => {
      if (isFocusLost()) {
        focusPage();
      }
    }, SETTLED_MS);
  });

  document.addEventListener("focusin", onFocus);
  watch.observe(document.body, {
    attributeFilter: ["hidden"],
    childList: true,
    subtree: true,
  });

  return () => {
    clearTimeout(soon);
    watch.disconnect();
    document.removeEventListener("focusin", onFocus);
  };
};
