/** Gives focus to the page itself, where what had it is gone and nothing better can take it. */
export const focusPage = () => {
  document
    .querySelector<HTMLElement>("#content")
    ?.focus({ preventScroll: true });
};

/** Whether the browser dropped focus to nothing, as it does when what has it goes or is disabled. */
export const isFocusLost = () =>
  document.activeElement === null || document.activeElement === document.body;
