const MOVES = /^(?:transition|duration|ease|cursor|animate)(?:-|$)/u;

const STATES =
  /^(?:group-)?(?:hover|active|focus[\w-]*|after|before|data-open|aria-[^:]+|placeholder|disabled|motion-reduce)$/u;

/** The classes that give a part of the page its place and size, without those of a state it can be in. */
export const wordsOf = (from: Element) =>
  (from.getAttribute("class") ?? "").split(/\s+/u).filter((word) => {
    const parts = word.replaceAll(/\[[^[\]]*\]/gu, "[]").split(":");

    return (
      word !== "" &&
      !parts.slice(0, -1).some((part) => STATES.test(part)) &&
      !MOVES.test(parts.at(-1) ?? "")
    );
  });

export const named = (tag: string, words: readonly string[]) => {
  const made = document.createElement(tag);

  if (words.length > 0) {
    made.setAttribute("class", words.join(" "));
  }

  return made;
};

/** Letters as wide as those of `text`, with nothing left of what it says. */
export const mumbled = (text: string) =>
  text
    .replaceAll(/\p{Lu}/gu, "N")
    .replaceAll(/[ijl]/gu, "i")
    .replaceAll(/[frt]/gu, "t")
    .replaceAll(/[acekvx-z]/gu, "s")
    .replaceAll(/[mw]/gu, "m")
    .replaceAll(/[^Nimst\P{L}]/gu, "n")
    .replaceAll(/\p{N}/gu, "0");

export const lettered = (tag: string, text: string) => {
  const made = document.createElement(tag);
  made.textContent = text;

  return made;
};

const sideOf = (from: Element, side: "height" | "width") => {
  const given =
    from instanceof HTMLElement ? from.style.getPropertyValue(side) : "";

  const own = from.getAttribute(side);

  return given === "" && own !== null ? `${own}px` : given;
};

const ratioOf = (from: Element) =>
  from.getAttribute("viewBox")?.split(" ").slice(2).join(" / ") ?? "";

export const isSized = (from: Element) =>
  sideOf(from, "width") !== "" && sideOf(from, "height") !== "";

/** A block in the place of a picture or a field, as large as it is. */
export const markOf = (from: Element, words: readonly string[]) => {
  const made = named("b", words);

  const sizes = Object.entries({
    height: sideOf(from, "height"),
    width: sideOf(from, "width"),
    "aspect-ratio": isSized(from) ? "" : ratioOf(from),
  }).filter(([, size]) => size !== "");

  if (sizes.length > 1) {
    made.setAttribute("style", sizes.map((each) => each.join(":")).join(";"));
  }

  return made;
};

/** A field, as tall as the lines in it. */
export const fieldOf = (from: Element, words: readonly string[]) => {
  if (from instanceof HTMLInputElement && words.length === 0) {
    const made = named("code", []);

    made.append(lettered("i", mumbled(from.value)));

    return made;
  }

  const lines =
    from instanceof HTMLTextAreaElement
      ? Math.max(from.rows, from.value.split("\n").length)
      : 1;

  const made = markOf(from, words);

  made.append(
    ...Array.from({ length: lines }, () => document.createElement("br"))
  );

  return made;
};

const PICTURES = new Map([
  [".market-tile", "shrink-0 rounded-(--radius-icon)"],
  [".pic", "h-full"],
]);

/** A picture of a product as one block, or null for any other part. */
export const pictureOf = (from: Element) => {
  for (const [picture, words] of PICTURES) {
    if (from.matches(picture)) {
      return markOf(from, [words]);
    }
  }

  return null;
};
