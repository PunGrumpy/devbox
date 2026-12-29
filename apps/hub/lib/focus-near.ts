/**
 * Moves the keyboard from a row that is about to go to the one beside it, or to the list's section
 * where there is none, so it is not dropped to the top of the page.
 */
export const keepFocusNear = (row: Element | null) => {
  if (row === null || !row.contains(document.activeElement)) {
    return;
  }

  const beside = row.nextElementSibling ?? row.previousElementSibling;

  const place =
    beside?.querySelector<HTMLElement>("button, a, input") ??
    row.closest("section")?.querySelector<HTMLElement>("button, a, input");

  place?.focus({ preventScroll: true });
};
