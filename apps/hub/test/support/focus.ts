/** Leaves focus on nothing, as a browser does once the button that has it is disabled. */
export const loseFocus = () => {
  const field = document.createElement("input");

  document.body.append(field);
  field.focus();
  field.remove();
};
