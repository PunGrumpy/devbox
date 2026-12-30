/** Where a bot takes the mouse without a press: what brings a folded sidebar back, the sidebar, or the page. */
export const SPOTS = ["edge", "opener", "side", "page"] as const;

export type Spot = (typeof SPOTS)[number];

const OPENER = "main button[aria-keyshortcuts='[']";
const LISTS = ".side-list";
const COUNT = ".side-list .tabular-nums";
const COUNTS = ".side-list[data-level=areas]:not([inert]) .tabular-nums";
const PAGE_FROM_RIGHT = 60;
const LEAST_WIDE = 960;
const SAID = 40;

const moves: string[] = [];

interface Shift extends PerformanceEntry {
  readonly hadRecentInput: boolean;
  readonly sources: readonly {
    readonly currentRect: DOMRectReadOnly;
    readonly node: Node | null;
    readonly previousRect: DOMRectReadOnly;
  }[];
}

const isShift = (entry: PerformanceEntry): entry is Shift =>
  entry.entryType === "layout-shift";

type InSide = Shift["sources"][number] & { readonly node: Element };

const isInSide = (source: Shift["sources"][number]): source is InSide =>
  source.node instanceof Element &&
  source.node.closest(".side, .menu") !== null;

const KEPT = ["height", "right", "top"] as const;

const isWiderCount = ({ currentRect, node, previousRect }: InSide) =>
  node.matches(COUNT) &&
  currentRect.width !== previousRect.width &&
  KEPT.every((side) => currentRect[side] === previousRect[side]);

const said = ({ tagName, textContent }: Element) =>
  `${tagName.toLowerCase()} ${textContent.replaceAll(/\d+/gu, "0").slice(0, SAID)}`;

const SLIDES = new Set([
  "grid-template-columns",
  "margin-left",
  "transform",
  "translate",
]);

const onTransition = ({ propertyName, target }: TransitionEvent) => {
  if (
    SLIDES.has(propertyName) &&
    target instanceof Element &&
    target.matches(".shell, .sheet, .side, .side-list") &&
    matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    moves.push("the sidebar slides for a person who asked for less motion");
  }
};

const hiddenIn = () => (localStorage.getItem("devbox.hidden") ?? "").split(" ");

const GONE_MS = 500;

let gone = Number.NEGATIVE_INFINITY;

const onGone = ({ timeStamp }: Event) => {
  gone = timeStamp;
};

const INPUT_MS = 500;

let entered = Number.NEGATIVE_INFINITY;

const onInput = ({ timeStamp }: Event) => {
  entered = timeStamp;
};

const isAsked = ({ hadRecentInput, startTime }: Shift) =>
  hadRecentInput || startTime - entered < INPUT_MS;

const PLACES = ".side-list[data-level=places]";

const isGoneBack = ({ startTime }: Shift, { node }: InSide) =>
  startTime - gone < GONE_MS &&
  (hiddenIn()[0] !== "" || node.closest(PLACES) !== null);

/**
 * From now on, notes each time something in the sidebar moves that nobody moved, or moves for a person
 * who wants less of that. The row of a page that was taken out comes and goes with the page, also when
 * the browser's own Back changes it, which the browser does not count as a press. So does the list of
 * places when Back goes from a machine to a project. A count that gets a digit grows from its right
 * end, and nothing else in its row moves. What a bot pastes is input as well, which the browser counts
 * only when a key brings it.
 */
export const followMoves = () => {
  document.addEventListener("transitionrun", onTransition);
  window.addEventListener("popstate", onGone);
  window.addEventListener("input", onInput, true);

  const observer = new PerformanceObserver((list) => {
    for (const entry of list.getEntries().filter(isShift)) {
      const source = entry.sources
        .filter(isInSide)
        .find((each) => !isWiderCount(each) && !isGoneBack(entry, each));

      if (!isAsked(entry) && source !== undefined) {
        moves.push(`the sidebar moves by itself: ${said(source.node)}`);
      }
    }
  });

  observer.observe({ buffered: true, type: "layout-shift" });
};

const middleOf = (element: Element | null) => {
  if (element?.checkVisibility({ visibilityProperty: true }) !== true) {
    return null;
  }

  const { height, left, top, width } = element.getBoundingClientRect();

  return { x: left + width / 2, y: top + height / 2 };
};

/** Where a spot is, or null while it is not there. */
export const spotAt = (spot: Spot) => {
  const y = window.innerHeight / 2;

  switch (spot) {
    case "edge": {
      return { x: 2, y };
    }

    case "opener": {
      return middleOf(document.querySelector(OPENER));
    }

    case "side": {
      return middleOf(document.querySelector(".side"));
    }

    case "page": {
      return { x: window.innerWidth - PAGE_FROM_RIGHT, y };
    }

    default: {
      return spot satisfies never;
    }
  }
};

const isThere = (selector: string) => document.querySelector(selector) !== null;

const isAskedFor = () =>
  isThere(".side:hover, .side-edge:hover") ||
  isThere(`${OPENER}:hover`) ||
  isThere(
    ".side [aria-expanded=true], .side dialog[open], .side :focus-visible"
  );

const strays = () => {
  const hidden = hiddenIn();

  return [
    ...document.querySelectorAll(
      ".side-list[data-level=areas]:not([inert]) a:not([aria-current])"
    ),
  ].some((row) => hidden.includes(row.getAttribute("href") ?? ""));
};

/** What is wrong with the sidebar as it stands. Its time passes, so some of it is only wrong when it stays. */
export const wrongWithSide = () => {
  const shell = document.querySelector<HTMLElement>(".shell[data-side]");

  if (shell === null || window.innerWidth < LEAST_WIDE) {
    return moves;
  }

  const { peek, side } = shell.dataset;
  const list = document.querySelector<HTMLElement>(".side-list:not([inert])");
  const waits = document.querySelector(COUNTS) !== null;

  const shown = [...document.querySelectorAll(LISTS)].filter((each) =>
    each.checkVisibility({ visibilityProperty: true })
  );

  return [
    ...moves,
    ...(peek !== undefined && side === "shown"
      ? ["the sidebar is beside the page and over it"]
      : []),
    ...(peek === "open" && !isAskedFor()
      ? ["the sidebar stays over the page with no mouse on it"]
      : []),
    ...(shown.length > 1 ? ["the sidebar shows two lists"] : []),
    ...(strays()
      ? ["the sidebar lists a page that was taken out and is not open"]
      : []),
    ...(list?.dataset.level === "areas" &&
    waits !== isThere(`${OPENER} .rounded-full`)
      ? ["the button of a folded sidebar and its rows say different things"]
      : []),
  ];
};
