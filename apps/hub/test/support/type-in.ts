/** Puts `text` in `field` as a person's keys do, so React hears of it. */
export const typeIn = (field: Element | null | undefined, text: string) => {
  if (!(field instanceof HTMLInputElement)) {
    throw new TypeError("no field to type in");
  }

  Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value"
  )?.set?.call(field, text);
  field.dispatchEvent(new Event("input", { bubbles: true }));
};
