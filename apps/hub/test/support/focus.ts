/**
 * Leaves focus on nothing, as a browser does once the button that has it is disabled. A browser
 * tells nobody of that, so the field that takes it for a moment here keeps quiet.
 */
export const loseFocus = () => {
  const field = document.createElement("input");

  field.addEventListener("focusin", (event) => {
    event.stopPropagation();
  });
  document.body.append(field);
  field.focus();
  field.remove();
};
