export const ADD_MACHINE = "add-machine";

/** Opens the modal dialog with this id from anywhere on the page, with its first field focused. */
export const openDialog = (id: string) => {
  const dialog = document.querySelector<HTMLDialogElement>(
    `#${CSS.escape(id)}`
  );

  dialog?.showModal();
  dialog?.querySelector("input")?.focus();
};
