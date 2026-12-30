const SAID =
  "h2, thead th, [data-tab], nav[aria-label=Breadcrumb] li:nth-child(-n + 2)";

const LEFT_OUT =
  "script, style, dialog, [popover], [hidden], output, template, option, .sr-only, .absolute.inset-0:empty, svg[preserveAspectRatio], svg.absolute, nav[aria-label=Breadcrumb] li.-ml-1";

const MARK = "svg, img, canvas, input, select, textarea";
const DRAWN_ALREADY = ".topology-bones, nav[aria-label=Breadcrumb] li > svg";
const KEPT = ["colspan", "data-narrow", "role", "style"];
const PRESSED = new Set(["A", "BUTTON", "LABEL", "SUMMARY"]);
const LISTED = new Set(["LI", "TR"]);
const INLINE = new Set(["A", "B", "CODE", "EM", "SPAN", "STRONG", "TIME"]);
const ROWS = 8;

const PILL = /^rounded-(?:full|chip)$/u;
const GROUND = /^(?:bg-.*|edge|shadow-\[inset.*)$/u;
const SIZED = "size-";
const DOT = /^size-(?:1|1\.5|2|2\.5)$/u;
const LAID = /^(?:inline-)?(?:flex|grid|block)$|^absolute$|^m\w?-/u;
const CUT = "truncate";
const MOVES = /^(?:transition|duration|ease|cursor|animate)(?:-|$)/u;

const STATES =
  /^(?:group-)?(?:hover|active|focus[\w-]*|after|before|data-open|aria-[^:]+|placeholder|disabled|motion-reduce)$/u;

const wordsOf = (from: Element) =>
  (from.getAttribute("class") ?? "").split(/\s+/u).filter((word) => {
    const parts = word.replaceAll(/\[[^[\]]*\]/gu, "[]").split(":");

    return (
      word !== "" &&
      !parts.slice(0, -1).some((part) => STATES.test(part)) &&
      !MOVES.test(parts.at(-1) ?? "")
    );
  });

const named = (tag: string, words: readonly string[]) => {
  const made = document.createElement(tag);

  if (words.length > 0) {
    made.setAttribute("class", words.join(" "));
  }

  return made;
};

const mumbled = (text: string) =>
  text
    .replaceAll(/\s+/gu, " ")
    .replaceAll(/\p{Lu}/gu, "N")
    .replaceAll(/[fijlrt]/gu, "i")
    .replaceAll(/[mw]/gu, "m")
    .replaceAll(/[^NimM\P{L}]/gu, "n")
    .replaceAll(/\p{N}/gu, "0");

const lettered = (tag: string, text: string) => {
  const made = document.createElement(tag);
  made.textContent = text;

  return made;
};

const markOf = (from: Element, words: readonly string[]) => {
  const made = named("b", words);

  const [width, height] = ["width", "height"].map((side) =>
    from.getAttribute(side)
  );

  if (width !== null && height !== null) {
    made.setAttribute("style", `width:${width}px;height:${height}px`);
  }

  return made;
};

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

const isEmpty = (from: Element) =>
  from.textContent.trim() === "" && from.querySelector(MARK) === null;

const isMore = (child: Node, before: readonly Node[]) =>
  child instanceof Element &&
  LISTED.has(child.tagName) &&
  child.closest("ol, thead") === null &&
  before.filter(
    (each) => each instanceof Element && each.tagName === child.tagName
  ).length >= ROWS;

const ofText = (text: string, isSaid: boolean) => {
  if (text.trim() === "") {
    return text === "" ? null : document.createTextNode(" ");
  }

  return isSaid ? lettered("em", text) : lettered("i", mumbled(text).trim());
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

  if (from.matches(MARK) || words.some((word) => word.startsWith(SIZED))) {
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
  if (from.matches("[role=tab][data-chosen]")) {
    made.dataset.chosen = "";
  }

  for (const name of KEPT) {
    const value = from.getAttribute(name);

    if (value !== null && value !== "") {
      made.setAttribute(name, value);
    }
  }
};

const drawn: (from: Node, wasSaid: boolean) => Node | null = (
  from,
  wasSaid
) => {
  if (!(from instanceof Element)) {
    const text = from.textContent ?? "";
    const isHead = from.parentElement?.closest("thead") !== null;

    return from.nodeType === Node.TEXT_NODE
      ? ofText(text, wasSaid && (isHead || !/\d/u.test(text)))
      : null;
  }

  if (from.matches(LEFT_OUT)) {
    return null;
  }

  if (from.matches(DRAWN_ALREADY)) {
    return document.importNode(from, true);
  }

  const words = wordsOf(from);
  const isSaid = wasSaid || from.matches(SAID);
  const whole = (isSaid ? ofSaid : ofUnsaid)(from, words);

  if (whole !== undefined) {
    return whole;
  }

  const tag = PRESSED.has(from.tagName) ? "span" : from.tagName;
  const made = named(!isSaid && isSolid(words) ? "u" : tag, words);
  const children = [...from.childNodes];

  keepOn(made, from);

  const inside = children.flatMap((child, at) =>
    isMore(child, children.slice(0, at)) ? [] : (drawn(child, isSaid) ?? [])
  );

  if (!isSaid && isRun(from, words)) {
    const run = document.createElement("i");
    run.append(...inside);
    made.append(run);
  } else {
    made.append(...inside);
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
