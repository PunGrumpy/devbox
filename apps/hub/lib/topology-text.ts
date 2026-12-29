/** The five ways the map writes words, each with a size and a weight of its own. */
export type Face = "cap" | "mono" | "name" | "title" | "zone";

/** How wide `text` is in `face`, in px at the usual letter size. */
export type Measure = (text: string, face: Face) => number;

// WARNING: app/topology.css writes the map in these sizes. Words are cut here and never measured on the page.
const FACES = {
  cap: { family: "sans", size: 12, weight: 400 },
  mono: { family: "mono", size: 12, weight: 400 },
  name: { family: "sans", size: 14, weight: 500 },
  title: { family: "sans", size: 14, weight: 550 },
  zone: { family: "sans", size: 12, weight: 500 },
} as const satisfies Record<
  Face,
  { family: "mono" | "sans"; size: number; weight: number }
>;

/** The fonts of the page, as CSS lists them. */
export interface Families {
  readonly mono: string;
  readonly sans: string;
}

const ownOf = (families: string) => families.split(",", 1)[0] ?? families;

/**
 * The fonts the map waits for, as `document.fonts` names them. Each is the page's own, without its
 * stand-in, as that is a font of the computer and the wait would fail at once where it is missing.
 */
export const fontsOf = (families: Families) =>
  Object.values(FACES).map(
    ({ family, size, weight }) =>
      `${weight} ${size}px ${ownOf(families[family])}`
  );

const remembering = (measure: Measure) => {
  const known = new Map<string, number>();

  return ((text, face) => {
    const key = `${face} ${text}`;
    const had = known.get(key);

    if (had !== undefined) {
      return had;
    }

    const width = Math.ceil(measure(text, face));

    known.set(key, width);

    return width;
  }) satisfies Measure;
};

/** Measures with the canvas `pen`, each word once. */
export const measuredBy = (
  pen: Pick<CanvasRenderingContext2D, "font" | "measureText">,
  families: Families
) =>
  remembering((text, face) => {
    const { family, size, weight } = FACES[face];

    pen.font = `${weight} ${size}px ${families[family]}`;

    return pen.measureText(text).width;
  });

const NARROW = /[ .,:;'|!ijlft()[\]]/u;
const BROAD = /[mw@%A-Z\u{2E80}-\u{FFEF}]/u;
const ABOVE = /\p{M}/u;

const shareOf = (letter: string) => {
  if (ABOVE.test(letter)) {
    return 0;
  }

  if (NARROW.test(letter)) {
    return 0.32;
  }

  return BROAD.test(letter) ? 0.74 : 0.57;
};

const MONO_SHARE = 0.6;

/** A guess by the letters, for where there is no canvas. */
export const guessed = remembering((text, face) => {
  const { family, size } = FACES[face];

  let width = 0;

  for (const letter of text) {
    width += size * (family === "mono" ? MONO_SHARE : shareOf(letter));
  }

  return width;
});

const letters = new Intl.Segmenter("en");
const words = new Intl.Segmenter("th", { granularity: "word" });

const piecesOf = (segmenter: Intl.Segmenter, text: string) =>
  [...segmenter.segment(text)].map(({ segment }) => segment);

/** `text` as much of it as `width` has room for, with an ellipsis where it is cut. */
export const cutTo = (
  text: string,
  width: number,
  face: Face,
  measure: Measure
) => {
  if (measure(text, face) <= width) {
    return text;
  }

  const pieces = piecesOf(letters, text);
  let [fits, over] = [1, pieces.length];

  while (over - fits > 1) {
    const middle = Math.floor((fits + over) / 2);
    const isIn = measure(`${pieces.slice(0, middle).join("")}…`, face) <= width;

    [fits, over] = isIn ? [middle, over] : [fits, middle];
  }

  return `${pieces.slice(0, fits).join("").trimEnd()}…`;
};

const PARTS = /\s+|[^\s-]+-*|-+/gu;

const HAS_NO_SPACES =
  /[\u{E00}-\u{EFF}\u{1000}-\u{109F}\u{1780}-\u{17FF}\u{3040}-\u{9FFF}]/u;

const partsOf = (text: string) =>
  (text.match(PARTS) ?? [text]).flatMap((part) =>
    HAS_NO_SPACES.test(part) ? piecesOf(words, part) : [part]
  );

/**
 * `text` on as many as `most` lines of `width`: broken at a space, after a hyphen, or between the
 * words of a language that writes none, and never inside a word. A word or a last line that is too
 * long is still whole here, and the page cuts it.
 */
export const linesOf = (
  text: string,
  width: number,
  face: Face,
  measure: Measure,
  most = 2
) => {
  const lines = [""];

  for (const part of partsOf(text.trim())) {
    const last = lines.at(-1) ?? "";
    const isIn = measure(`${last}${part}`.trim(), face) <= width;

    if (isIn || last === "" || lines.length === most) {
      lines[lines.length - 1] = `${last}${part}`;
    } else {
      lines.push(part.trimStart());
    }
  }

  return lines.map((line) => line.trim());
};
