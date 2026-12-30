import {
  fieldOf,
  isSized,
  lettered,
  markOf,
  mumbled,
  named,
  pictureOf,
  wordsOf,
} from "./marks";

const SAID =
  "h2:not([data-line-title]), thead th, [data-tab], nav[aria-label=Breadcrumb] li:nth-child(-n + 2)";

const LEFT_OUT = [
  "script, style, template, option, dialog, [popover], [hidden], .sr-only",
  "input[type=radio], input.absolute, .absolute.inset-0:empty",
  "svg[preserveAspectRatio], svg.absolute, .factory-opening",
  "nav[aria-label=Breadcrumb] li.-ml-1",
].join(", ");

const MARK = "svg, img, canvas, .dot-switch";
const FIELD = "input, select, textarea";
const SCREEN = ".dot-ground";
const DRAWN_ALREADY = ".topology-bones, nav[aria-label=Breadcrumb] li > svg";

const KEPT = [
  "colspan",
  "data-beside",
  "data-chosen",
  "data-narrow",
  "data-tab",
  "open",
  "role",
  "style",
];

const PRESSED = new Set(["A", "BUTTON", "LABEL"]);
const INLINE = new Set(["A", "B", "CODE", "EM", "SPAN", "STRONG", "TIME"]);

/** How many rows of a list are drawn. How many there are, only the hub knows. */
export const ROWS = 8;

const MOST = new Map([
  ["LI", ROWS],
  ["TBODY", 1],
  ["TR", ROWS],
]);

const GROUP = "[data-line-group]";

const PILL = /^rounded-(?:full|chip)$/u;
const GROUND = /^(?:bg-.*|edge|shadow-\[inset.*)$/u;
const DOT = /^size-(?:1|1\.5|2|2\.5)$/u;

const LAID =
  /^(?:\S+:)?(?:(?:inline-)?(?:flex|grid|block)|absolute|m\w?-\S+)$/u;

const SIZED = "size-";
const CUT = "truncate";

const isRun = (from: Element, words: readonly string[]) =>
  from.children.length > 0 &&
  !words.some((word) => LAID.test(word) || PILL.test(word)) &&
  [...from.querySelectorAll("*")].every(
    (part) =>
      part.matches(LEFT_OUT) ||
      (INLINE.has(part.tagName) &&
        !wordsOf(part).some(
          (word) => LAID.test(word) || word === CUT || word.startsWith(SIZED)
        ))
  );

const isIn = (from: Node, around: string) =>
  (from.parentElement?.closest(around) ?? null) !== null;

const tagOf = ({ tagName }: Element) =>
  PRESSED.has(tagName) ? "span" : tagName;

const isEmpty = (from: Element) =>
  from.textContent.trim() === "" &&
  from.querySelector(`${MARK}, ${FIELD}`) === null;

const mostOf = (child: Element) =>
  child.matches(GROUP) ? 1 : (MOST.get(child.tagName) ?? Infinity);

const isMore = (child: Node, before: readonly Node[]) =>
  child instanceof Element &&
  child.closest("ol, thead") === null &&
  before.filter(
    (each) => each instanceof Element && each.tagName === child.tagName
  ).length >= mostOf(child);

const ofText = (text: string, isSaid: boolean, isLaidOut: boolean) => {
  const shown = isLaidOut ? text : text.replaceAll(/\s+/gu, " ");

  if (shown.trim() === "") {
    return shown === "" ? null : document.createTextNode(shown);
  }

  if (isSaid) {
    return lettered("em", shown);
  }

  return lettered("i", mumbled(isLaidOut ? shown : shown.trim()));
};

const ofSaid = (from: Element, words: readonly string[]) => {
  if (from.matches("svg")) {
    return from.closest("ol") === null ? null : document.importNode(from, true);
  }

  return words.some((word) => DOT.test(word)) ? null : undefined;
};

const ofUnsaid = (from: Element, words: readonly string[]) => {
  if (words.some((word) => DOT.test(word))) {
    return markOf(from, [...words, "invisible"]);
  }

  if (
    from.matches(MARK) ||
    isSized(from) ||
    words.some((word) => word.startsWith(SIZED))
  ) {
    return markOf(from, words);
  }

  return words.some((word) => GROUND.test(word)) && isEmpty(from)
    ? markOf(from, words)
    : undefined;
};

const isSolid = (words: readonly string[]) =>
  words.some((word) => PILL.test(word)) &&
  words.some((word) => GROUND.test(word));

const keepOn = (made: HTMLElement, from: Element) => {
  for (const name of KEPT) {
    const value = from.getAttribute(name);

    if (value !== null) {
      made.setAttribute(name, value);
    }
  }
};

const wholeOf = (from: Element, words: readonly string[], isSaid: boolean) => {
  if (from.matches(DRAWN_ALREADY)) {
    return document.importNode(from, true);
  }

  if (from.matches(FIELD)) {
    return fieldOf(from, words);
  }

  return pictureOf(from) ?? (isSaid ? ofSaid : ofUnsaid)(from, words);
};

const letterOf = (from: Node, wasSaid: boolean) => {
  if (from.nodeType !== Node.TEXT_NODE) {
    return null;
  }

  const text = from.textContent ?? "";
  const isAlways = !/\d/u.test(text) || isIn(from, "thead");

  return ofText(text, wasSaid && isAlways, isIn(from, "pre"));
};

const fill = (made: Element, from: Element, inside: readonly Node[]) => {
  if (from.matches(SCREEN)) {
    for (const part of inside) {
      if (part instanceof Element) {
        part.classList.add("invisible");
      }
    }
  }

  made.append(...inside);
};

const drawn: (from: Node, wasSaid: boolean) => Node | null = (
  from,
  wasSaid
) => {
  if (!(from instanceof Element)) {
    return letterOf(from, wasSaid);
  }

  if (from.matches(LEFT_OUT)) {
    return null;
  }

  const words = wordsOf(from);
  const isSaid = wasSaid || from.matches(SAID);
  const whole = wholeOf(from, words, isSaid);

  if (whole !== undefined) {
    return whole;
  }

  const isBlock = from.matches(SCREEN) || (!isSaid && isSolid(words));
  const made = named(isBlock ? "u" : tagOf(from), words);
  const children = [...from.childNodes];

  const inside = children.flatMap((child, at) =>
    isMore(child, children.slice(0, at)) ? [] : (drawn(child, isSaid) ?? [])
  );

  keepOn(made, from);

  if (!isSaid && isRun(from, words)) {
    const run = document.createElement("i");

    run.append(...inside);
    made.append(run);
  } else {
    fill(made, from, inside);
  }

  return made;
};

/**
 * A part of the page as blocks: a bar for a line of text, a mark for a picture, a pill for a button,
 * each in the place and the size the page's own classes give it. What the page says whatever the hub
 * answers stays as words, and no word of the made-up fleet is left in the rest.
 */
export const bonesOf = (part: Element) => {
  const made = drawn(part, false);

  return made instanceof Element ? made.outerHTML : "";
};
