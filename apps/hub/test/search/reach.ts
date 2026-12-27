type Field = HTMLInputElement | HTMLTextAreaElement;

const PRESSED = "button,a[href],summary,[role=menuitem],[role=option]";

const FIELDS =
  "input:not([type=checkbox]):not([type=radio]):not([type=hidden]),textarea";

const labelledBy = (element: Element) =>
  (element.getAttribute("aria-labelledby") ?? "")
    .split(" ")
    .filter((id) => id !== "")
    .map((id) => document.querySelector(`#${CSS.escape(id)}`)?.textContent)
    .find((text) => text !== undefined && text !== "");

/** What a person, or a screen reader, calls a control. */
export const nameOf = (element: Element) =>
  (
    element.getAttribute("aria-label") ??
    labelledBy(element) ??
    element.textContent
  ).trim();

const isShut = (element: Element) =>
  element.closest("details:not([open])") !== null &&
  element.closest("summary") === null;

const isOff = (element: Element) =>
  element.closest("[hidden],[inert],:disabled,[aria-disabled=true]") !== null ||
  isShut(element);

/** Every control outside the sidebar that a person can press and that is no link. */
export const buttons = () =>
  [...document.querySelectorAll<HTMLElement>(PRESSED)].filter(
    (each) =>
      !isOff(each) &&
      !each.hasAttribute("href") &&
      each.closest("aside") === null
  );

/** The last control named `name` that a person can press, since what opened last is on top. */
export const pressable = (name: string) =>
  [...document.querySelectorAll<HTMLElement>(PRESSED)].findLast(
    (each) => nameOf(each) === name && !isOff(each)
  ) ?? null;

/** Every field that takes words, also one that is hidden now. */
export const fields = () => [...document.querySelectorAll<Field>(FIELDS)];

const wordsOf = (label: Element | undefined) => label?.textContent ?? "";

export const labelOf = (field: Field) =>
  (field.getAttribute("aria-label") ?? wordsOf(field.labels?.[0])).trim();

/** The field labelled `label` that a person can type in. */
export const writable = (label: string) =>
  fields().find(
    (each) => labelOf(each) === label && !isOff(each) && !each.readOnly
  ) ?? null;

/** Puts `text` in `field` as typing does, which React hears only through the element's own setter. */
export const write = (field: Field, text: string) => {
  const kind =
    field instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;

  Object.getOwnPropertyDescriptor(kind, "value")?.set?.call(field, text);
  field.dispatchEvent(new Event("input", { bubbles: true }));
};

/** The page as it is now, to tell whether a step changed it. */
export const pictureOf = () => document.body.cloneNode(true);

export const looksLike = (picture: Node) => document.body.isEqualNode(picture);
