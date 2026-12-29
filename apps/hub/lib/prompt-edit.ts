import { isOff, namesIn, readFormat } from "@/lib/starship";
import type { Piece } from "@/lib/starship";
import { MODULES } from "@/lib/starship-modules";
import { MARKS } from "@/lib/starship-style";
import { entryIn, placesIn, readToml, valueIn, withValue } from "@/lib/toml";
import type { Toml } from "@/lib/toml";

/** The parts of a prompt that have a control, in the order they stand in one. */
export const PROMPT_PARTS = [
  "hostname",
  "directory",
  "git_branch",
  "git_status",
  "line_break",
  "character",
  "status",
  "cmd_duration",
] as const;

export type PromptPart = (typeof PROMPT_PARTS)[number];

export const PART_LABEL = {
  character: "Where you type",
  cmd_duration: "How long it took",
  directory: "Folder",
  git_branch: "Branch",
  git_status: "Changes",
  hostname: "Machine name",
  line_break: "Type on a second line",
  status: "Exit code",
} satisfies Record<PromptPart, string>;

export const isPromptPart = (part: string | null): part is PromptPart =>
  PROMPT_PARTS.some((each) => each === part);

type Side = "format" | "right_format";

const SIDES: readonly Side[] = ["format", "right_format"];

const formatOf = (toml: Toml, side: Side) =>
  String(valueIn(toml, side) ?? (side === "format" ? "$all" : ""));

const piecesOf = (toml: Toml, side: Side) =>
  readFormat(formatOf(toml, side)) ?? [];

const namedIn = (toml: Toml) =>
  new Set(SIDES.flatMap((side) => namesIn(piecesOf(toml, side))));

const lastBreak = (toml: Toml) => {
  const format = formatOf(toml, "format");
  const at = format.lastIndexOf("\n");

  return format.slice(0, Math.max(at, 0)).includes("$") ? at : -1;
};

/** Whether the prompt has `part`, as the file has it now. */
export const isPartOn = (toml: Toml, part: PromptPart) => {
  if (part === "line_break" && lastBreak(toml) !== -1) {
    return true;
  }

  const named = namedIn(toml);

  return !isOff(toml, part) && (named.has(part) || named.has("all"));
};

interface Range {
  readonly from: number;
  readonly to: number;
}

type RangesOf = (pieces: readonly Piece[], part: string) => readonly Range[];

const rangesOf: RangesOf = (pieces, part) =>
  pieces.flatMap((piece) => {
    if (piece.kind === "text") {
      return [];
    }

    if (piece.kind === "name") {
      return piece.name === part ? [piece] : [];
    }

    const names = namesIn(piece.of);

    return names.length > 0 && names.every((name) => name === part)
      ? [piece]
      : rangesOf(piece.of, part);
  });

const spliced = (text: string, { from, to }: Range, put: string) =>
  `${text.slice(0, from)}${put}${text.slice(to)}`;

const FOLD_ALONE = /^[ \t]*\\[ \t]*$/u;

const withoutRange = (text: string, range: Range) => {
  const next = spliced(text, range, "");
  const from = next.lastIndexOf("\n", range.from - 1) + 1;
  const end = next.indexOf("\n", range.from);

  return from > 0 && end !== -1 && FOLD_ALONE.test(next.slice(from, end))
    ? spliced(next, { from, to: end + 1 }, "")
    : next;
};

const writtenAt = (
  toml: Toml,
  path: readonly string[],
  ranges: readonly Range[]
) => {
  const entry = entryIn(toml, ...path);
  const places = entry === undefined ? [] : placesIn(toml.text, entry);

  return ranges.flatMap(({ from, to }) => {
    const [start, end] = [places[from], places[to]];

    return start === undefined || end === undefined
      ? []
      : [{ from: start, to: end } satisfies Range];
  });
};

const without = (toml: Toml, side: Side, ranges: readonly Range[]) => {
  let { text } = toml;

  for (const range of writtenAt(toml, [side], ranges).toReversed()) {
    text = withoutRange(text, range);
  }

  return readToml(text);
};

const RIGHT = new Set<PromptPart>(["cmd_duration", "status"]);

const withName = (toml: Toml, part: PromptPart) => {
  const side = RIGHT.has(part) ? "right_format" : "format";
  const pieces = piecesOf(toml, side);
  const later = PROMPT_PARTS.slice(PROMPT_PARTS.indexOf(part) + 1);

  const next = pieces.find(
    (piece) =>
      piece.kind !== "text" &&
      namesIn([piece]).some((name) => later.some((each) => each === name))
  );

  const format = formatOf(toml, side);

  const at =
    next === undefined || next.kind === "text" ? format.length : next.from;

  const [place] = writtenAt(toml, [side], [{ from: at, to: at }]);

  return readToml(
    place === undefined
      ? withValue(toml, [side], `${format}$${part}`)
      : spliced(toml.text, place, `$${part}`)
  );
};

const withOff = (toml: Toml, part: PromptPart, isNowOff: boolean) =>
  isOff(toml, part) === isNowOff
    ? toml
    : readToml(withValue(toml, [part, "disabled"], isNowOff));

/** The file with `part` in its prompt, or without it. */
export const withPart = (toml: Toml, part: PromptPart, isWanted: boolean) => {
  if (isWanted) {
    const on = withOff(toml, part, false);

    return isPartOn(on, part) ? on.text : withName(on, part).text;
  }

  let next = toml;

  for (const side of SIDES) {
    next = without(next, side, rangesOf(piecesOf(next, side), part));
  }

  const at = part === "line_break" ? lastBreak(next) : -1;

  if (at !== -1) {
    next = without(next, "format", [{ from: at, to: at + 1 }]);
  }

  return (namedIn(next).has("all") ? withOff(next, part, true) : next).text;
};

/** The colors a control offers, as Starship names them. */
export const SWATCHES = [
  { label: "Plain", name: "none" },
  { label: "Gray", name: "bright-black" },
  { label: "Red", name: "red" },
  { label: "Yellow", name: "yellow" },
  { label: "Green", name: "green" },
  { label: "Cyan", name: "cyan" },
  { label: "Blue", name: "blue" },
  { label: "Purple", name: "purple" },
] as const;

export type Swatch = (typeof SWATCHES)[number]["name"];

const STYLED: ReadonlySet<string> = new Set(MARKS);

const isInk = (word: string) => !STYLED.has(word) && !word.startsWith("bg:");

const wordsOf = (style: string) => style.split(/\s+/u).filter(Boolean);

const styleFrom = (words: readonly string[]) => words.join(" ") || "none";

const withInk = (style: string, ink: Swatch) => {
  const words = wordsOf(style);
  const at = words.findIndex(isInk);
  const others = words.filter((word) => !isInk(word));

  if (ink === "none") {
    return styleFrom(others);
  }

  return styleFrom(others.toSpliced(at === -1 ? others.length : at, 0, ink));
};

const withBoldWord = (style: string, isBold: boolean) => {
  const words = wordsOf(style).filter(
    (word) => word !== "bold" && word !== "none"
  );

  return styleFrom(isBold ? ["bold", ...words] : words);
};

type StyledPieces = (
  pieces: readonly Piece[]
) => readonly Extract<Piece, { kind: "styled" }>[];

const styledPieces: StyledPieces = (pieces) =>
  pieces.flatMap((piece) => {
    if (piece.kind === "text" || piece.kind === "name") {
      return [];
    }

    return piece.kind === "styled" && namesIn(piece.of).length > 0
      ? [piece]
      : styledPieces(piece.of);
  });

const OWN_STYLE = /\$(?:style\b|\{style\})/u;

const styleSpot = (toml: Toml, part: PromptPart) => {
  const known = MODULES.get(part);
  const format = String(valueIn(toml, part, "format") ?? known?.format ?? "");
  const [piece] = styledPieces(readFormat(format) ?? []);

  if (piece === undefined) {
    return null;
  }

  if (OWN_STYLE.test(piece.style)) {
    const style = valueIn(toml, part, "style") ?? known?.styles.style ?? "";

    return { range: null, style: String(style) };
  }

  return piece.style.includes("$")
    ? null
    : {
        range: {
          from: piece.styleFrom,
          to: piece.styleFrom + piece.style.length,
        },
        style: piece.style,
      };
};

/** The color of a part, or null where the file has none that a control could change. */
export const colorOf = (toml: Toml, part: PromptPart) => {
  const spot = styleSpot(toml, part);

  if (spot === null) {
    return null;
  }

  const words = wordsOf(spot.style);
  const ink = words.findLast(isInk)?.replace(/^fg:/u, "") ?? "none";

  return {
    isBold: words.includes("bold"),
    style: spot.style,
    swatch: SWATCHES.find(({ name }) => name === ink)?.name ?? null,
  };
};

const withStyle = (
  toml: Toml,
  part: PromptPart,
  change: (style: string) => string
) => {
  const spot = styleSpot(toml, part);

  if (spot === null) {
    return toml.text;
  }

  if (spot.range === null) {
    return withValue(toml, [part, "style"], change(spot.style));
  }

  const [range] = writtenAt(toml, [part, "format"], [spot.range]);

  return range === undefined
    ? toml.text
    : spliced(toml.text, range, change(spot.style));
};

export const withSwatch = (toml: Toml, part: PromptPart, ink: Swatch) =>
  withStyle(toml, part, (style) => withInk(style, ink));

export const withBold = (toml: Toml, part: PromptPart, isBold: boolean) =>
  withStyle(toml, part, (style) => withBoldWord(style, isBold));

const marked = (sign: string, says: string) => ({
  says,
  bad: `[${sign}](bold red)`,
  good: `[${sign}](bold green)`,
});

/** What a control offers to stand where a person types. */
export const PROMPT_MARKS = [
  {
    bad: String.raw`[\[](bright-black)[•](red)[\]](bright-black)`,
    good: String.raw`[\[](bright-black)•[\]](bright-black)`,
    says: "[•]",
  },
  marked("❯", "❯"),
  marked(String.raw`\$`, "$"),
  marked("→", "→"),
] as const;

type SaysOf = (pieces: readonly Piece[]) => string;

const saysOf: SaysOf = (pieces) =>
  pieces
    .map((piece) => {
      if (piece.kind === "text") {
        return piece.says;
      }

      return piece.kind === "name" ? "" : saysOf(piece.of);
    })
    .join("");

/** What stands where a person types, by the file. */
export const markOf = (toml: Toml) => {
  const symbol = valueIn(toml, "character", "success_symbol");

  return saysOf(readFormat(String(symbol ?? "❯")) ?? []).trim();
};

export const withMark = (toml: Toml, says: string) => {
  const mark = PROMPT_MARKS.find((each) => each.says === says);

  if (mark === undefined) {
    return toml.text;
  }

  const good = withValue(toml, ["character", "success_symbol"], mark.good);

  return withValue(readToml(good), ["character", "error_symbol"], mark.bad);
};
