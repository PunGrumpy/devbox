const OVER = "[role=dialog], [role=menu], [role=listbox], dialog";
const TRACK = "[role=radiogroup]";
const AFLOAT = ".factory-name";
const SQUARE = new Set(["0px", "4px", "6px"]);
const LOWEST_PX = 20;
const HIGHEST_PX = 48;
const WIDEST_PX = 420;
const BESIDE_PX = 28;
const SAME_PX = 0.6;

const isControl = (element: Element) => {
  const { height, width } = element.getBoundingClientRect();

  return (
    height >= LOWEST_PX &&
    height <= HIGHEST_PX &&
    width <= WIDEST_PX &&
    !SQUARE.has(getComputedStyle(element).borderTopLeftRadius)
  );
};

const inOrder = (one: DOMRect, other: DOMRect) =>
  one.left <= other.left ? ([one, other] as const) : ([other, one] as const);

const areBeside = (one: Element, other: Element) => {
  if (one.closest(OVER) !== other.closest(OVER)) {
    return false;
  }

  const [left, right] = inOrder(
    one.getBoundingClientRect(),
    other.getBoundingClientRect()
  );

  const gap = right.left - left.right;

  const shared =
    Math.min(left.bottom, right.bottom) - Math.max(left.top, right.top);

  return (
    gap >= -1 &&
    gap <= BESIDE_PX &&
    shared > Math.min(left.height, right.height) / 2
  );
};

const heightOf = (element: Element) => element.getBoundingClientRect().height;

/**
 * The buttons, fields and menus that stand beside each other at two heights. A name over the Factory's
 * floor is beside nothing: it stands where the world has what it names.
 */
export const uneven = (elements: readonly Element[]) => {
  const inPlace = elements.filter((element) => !element.matches(AFLOAT));

  const controls = [
    ...new Set(inPlace.map((element) => element.closest(TRACK) ?? element)),
  ].filter(isControl);

  return controls.flatMap((one, index) =>
    controls
      .slice(index + 1)
      .flatMap((other) =>
        Math.abs(heightOf(one) - heightOf(other)) > SAME_PX &&
        areBeside(one, other)
          ? [[one, other] as const]
          : []
      )
  );
};
