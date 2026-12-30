interface CutOnPurpose {
  readonly at: string;
  readonly why: string;
}

/** The text that may be cut with no way to read the rest where it stands. */
export const CUT_ON_PURPOSE: readonly CutOnPurpose[] = [
  {
    at: ".factory-where, .factory-account",
    why: "a row of the Factory shows one tooltip, its title's, and the page it opens says the rest",
  },
  {
    at: ".factory-name, .factory-tag",
    why: "a name over the Factory's floor is in the list beside it",
  },
  {
    at: ".search-excerpt",
    why: "the page that a search result opens has the rest, and a tooltip would cover the results under it",
  },
  {
    at: ".dot-top",
    why: "the title of a shell's window is part of a picture",
  },
];

const LEAST_PX = 3;

const isCut = (element: Element) => {
  const { clientHeight, clientWidth, scrollHeight, scrollWidth } = element;
  const { textOverflow, webkitLineClamp } = getComputedStyle(element);

  return webkitLineClamp === "none"
    ? textOverflow === "ellipsis" && scrollWidth > clientWidth
    : scrollHeight > clientHeight + 1;
};

const isSeen = ({ clientHeight, clientWidth, textContent }: Element) =>
  Math.min(clientHeight, clientWidth) > LEAST_PX && textContent.trim() !== "";

/**
 * Text that ends in an ellipsis on the screen with no way to read the rest. `Clipped` is the way: it
 * shows all of its text on hover, focus and a held finger. What a field holds is read in the field.
 */
export const cutForGood = () => {
  const allowed = CUT_ON_PURPOSE.map(({ at }) => at).join(", ");
  const known = `[data-clipped], [data-clipped] *, [inert] *, :is(${allowed}), :is(${allowed}) *`;

  return [...document.querySelectorAll(`body :not(${known})`)].filter(
    (element) =>
      isSeen(element) &&
      isCut(element) &&
      element.checkVisibility({ visibilityProperty: true })
  );
};
