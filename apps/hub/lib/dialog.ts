export const ADD_MACHINE = "add-machine";

/**
 * Opens the modal dialog with this id from anywhere on the page, with its `data-autofocus` field
 * focused, and gives focus back to what had it once the dialog closes.
 */
export const openDialog = (id: string) => {
  const dialog = document.querySelector<HTMLDialogElement>(
    `#${CSS.escape(id)}`
  );

  if (dialog === null || dialog.open) {
    return;
  }

  const opener = document.activeElement;

  dialog.addEventListener(
    "close",
    () => {
      if (opener instanceof HTMLElement && opener.isConnected) {
        opener.focus();
      }
    },
    { once: true }
  );
  dialog.showModal();
  dialog.querySelector<HTMLElement>("[data-autofocus]")?.focus();
};
