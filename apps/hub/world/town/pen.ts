/** What the signs are drawn with. */
export type Pen = CanvasRenderingContext2D;

export const ROUND = Math.PI * 2;

const LETTERS = new Intl.Segmenter("th", { granularity: "grapheme" });
const BREAKS = new Intl.Segmenter("th", { granularity: "word" });

interface Written {
  readonly edge?: { readonly ink: string; readonly wide: number };
  readonly font: string;
  readonly ink: string;
  readonly size: number;
}

/** Writes `text` round a point. Its middle is that of the letters, without the marks Thai has over and under them. */
export const write = (
  pen: Pen,
  text: string,
  [x, y]: readonly [number, number],
  { edge, font, ink, size }: Written
) => {
  pen.font = `${size}px ${font}`;
  pen.textAlign = "center";
  pen.textBaseline = "alphabetic";
  pen.lineJoin = "round";

  const { actualBoundingBoxAscent, actualBoundingBoxDescent } =
    pen.measureText("H");

  const base = y + (actualBoundingBoxAscent - actualBoundingBoxDescent) / 2;

  if (edge !== undefined) {
    pen.strokeStyle = edge.ink;
    pen.lineWidth = edge.wide;
    pen.strokeText(text, x, base);
  }

  pen.fillStyle = ink;
  pen.fillText(text, x, base);
};

/** The size at which `text` is no wider than `wide`, and no larger than `most`. */
export const sizeFor = (
  pen: Pen,
  text: string,
  { font, most, wide }: { font: string; most: number; wide: number }
) => {
  pen.font = `${most}px ${font}`;

  const long = pen.measureText(text).width;

  return long <= wide ? most : (most * wide) / long;
};

const LONG = 15;
const MOST = 40;
const ACROSS = 0.58;

const lettersOf = (text: string) =>
  Array.from(LETTERS.segment(text), ({ segment }) => segment);

const wordsOf = (text: string) =>
  Array.from(BREAKS.segment(text), ({ index }) => index).filter(
    (index) => index > 0
  );

/**
 * `name` in one line, or in two where it is long. It breaks after a word or a hyphen that is close to the
 * middle, and never between a Thai letter and the marks that belong to it. Of a name that no sign has room
 * for, it keeps both ends, since machines are often told apart by the last letters.
 */
export const linesOf = (name: string) => {
  const letters = lettersOf(name);

  if (letters.length <= LONG) {
    return [name];
  }

  if (letters.length > MOST) {
    return [
      `${letters
        .slice(0, MOST / 2 - 1)
        .join("")
        .trim()}…`,
      letters
        .slice(-MOST / 2)
        .join("")
        .trim(),
    ];
  }

  const middle = name.length / 2;
  const half = letters.slice(0, Math.ceil(letters.length / 2)).join("").length;

  const best = wordsOf(name)
    .filter((at) => !/^[-_.\s]/u.test(name.slice(at)))
    .toSorted((one, other) => Math.abs(one - middle) - Math.abs(other - middle))
    .find((at) => Math.abs(at - middle) < name.length * 0.22);

  const at = best ?? half;

  return [name.slice(0, at).trim(), name.slice(at).trim()];
};

/** How high the letters of `name` are on a sign where one line of them is `high` and has `wide` to fit in. */
export const lettersOn = (
  name: string,
  { high, wide }: { readonly high: number; readonly wide: number }
) => {
  const lines = linesOf(name);
  const longest = Math.max(...lines.map((each) => lettersOf(each).length));

  return Math.min(high / lines.length, wide / (longest * ACROSS));
};

/** A line through `points`. */
export const line = (
  pen: Pen,
  points: readonly (readonly [number, number])[]
) => {
  pen.beginPath();

  for (const [index, [x, y]] of points.entries()) {
    if (index === 0) {
      pen.moveTo(x, y);
    } else {
      pen.lineTo(x, y);
    }
  }

  pen.stroke();
};

/** A filled oval, by its middle and how wide and high it is to each side. */
export const dot = (
  pen: Pen,
  [x, y, wide, high = wide]: readonly number[],
  ink: string
) => {
  pen.fillStyle = ink;
  pen.beginPath();
  pen.ellipse(x ?? 0, y ?? 0, wide ?? 0, high ?? 0, 0, 0, ROUND);
  pen.fill();
};
