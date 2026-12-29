import { MODULES, readsOf } from "@/lib/starship-modules";
import type { Session } from "@/lib/starship-modules";
import { lookOf, paletteOf, PLAIN, settled } from "@/lib/starship-style";
import type { Look } from "@/lib/starship-style";
import { JOIN, valueIn } from "@/lib/toml";
import type { Toml } from "@/lib/toml";

/** A piece of a format string of Starship, and where in the string it is. */
export type Piece =
  | { readonly kind: "text"; readonly says: string }
  | {
      readonly from: number;
      readonly kind: "name";
      readonly name: string;
      readonly to: number;
    }
  | {
      readonly from: number;
      readonly kind: "group";
      readonly of: readonly Piece[];
      readonly to: number;
    }
  | {
      readonly from: number;
      readonly kind: "styled";
      readonly of: readonly Piece[];
      readonly style: string;
      readonly styleFrom: number;
      readonly to: number;
    };

const PLAIN_TEXT = /[^\\$[\]()]+/uy;
const NAME = /\$(?:\{(?<long>[^{}\n]+)\}|(?<short>\w+))/uy;
const STYLE = /\((?<style>[^()]*)\)/uy;

const MOST_DEPTH = 32;

const CLOSES = { group: ")", root: "", styled: "]" } as const;

type ReadPiece = (depth: number) => Piece | null;

type ReadUntil = (
  kind: keyof typeof CLOSES,
  depth: number
) => readonly Piece[] | null;

/** The pieces of a format string, or null where a bracket has no end or it nests without one. */
export const readFormat = (format: string) => {
  let at = 0;

  const match = (looks: RegExp) => {
    looks.lastIndex = at;
    const found = looks.exec(format);
    at = found === null ? at : looks.lastIndex;

    return found;
  };

  const readSymbol = () => {
    const escaped = format[at] === "\\" ? (format[at + 1] ?? "") : null;
    const says = escaped ?? format[at] ?? "";
    at += escaped === null ? 1 : 2;

    return { says, kind: "text" } satisfies Piece;
  };

  const readStyled = (from: number, of: readonly Piece[]) => {
    const styleFrom = at + 1;
    const style = match(STYLE)?.groups?.style;

    return style === undefined
      ? null
      : ({
          from,
          of,
          style,
          styleFrom,
          kind: "styled",
          to: at,
        } satisfies Piece);
  };

  const readNested = (kind: "group" | "styled", depth: number) => {
    const from = at;
    at += 1;
    const of = readUntil(kind, depth + 1);

    if (of === null) {
      return null;
    }

    return kind === "group"
      ? ({ from, kind, of, to: at } satisfies Piece)
      : readStyled(from, of);
  };

  const readPiece: ReadPiece = (depth) => {
    const from = at;
    const says = match(PLAIN_TEXT)?.[0];

    if (says !== undefined) {
      return { says, kind: "text" };
    }

    const name = match(NAME)?.groups;

    if (name !== undefined) {
      return {
        from,
        kind: "name",
        name: name.long ?? name.short ?? "",
        to: at,
      };
    }

    if (format[at] === "[") {
      return readNested("styled", depth);
    }

    return format[at] === "(" ? readNested("group", depth) : readSymbol();
  };

  const readUntil: ReadUntil = (kind, depth) => {
    const pieces: Piece[] = [];

    while (at < format.length) {
      if (format[at] === CLOSES[kind]) {
        at += 1;

        return pieces;
      }

      const piece = depth > MOST_DEPTH ? null : readPiece(depth);

      if (piece === null) {
        return null;
      }

      pieces.push(piece);
    }

    return kind === "root" ? pieces : null;
  };

  return readUntil("root", 0);
};

/** A piece of the prompt as it is drawn. */
export interface Span {
  /** A box stands for a part the page cannot draw, and a fill takes the room that is left. */
  readonly kind: "box" | "fill" | "text";
  readonly look: Look | null;
  /** Which part of the prompt it belongs to. */
  readonly part: string | null;
  readonly says: string;
}

/** A prompt as the page draws it. */
export interface Drawn {
  /** The parts whose format has a bracket without an end. */
  readonly broken: readonly string[];
  /** Whether Starship leaves a line free above each prompt. */
  readonly isApart: boolean;
  readonly lines: readonly (readonly Span[])[];
  /** The parts that are boxes. */
  readonly odd: readonly string[];
  readonly right: readonly Span[];
}

const NO_SPANS: readonly Span[] = [];

const MOST_SPANS = 400;
const MOST_LETTERS = 400;
const MOST_LINES = 8;
const MOST_BOXES = 3;

const PARTS = [...MODULES.keys()];

export const isOff = (toml: Toml, part: string) => {
  const says = valueIn(toml, part, "disabled");

  return says === undefined ? MODULES.get(part)?.isOff === true : says === true;
};

const MADE = new Set(["custom", "env_var"]);

const madeIn = ({ tables }: Toml) =>
  [...new Set(tables.map(({ key }) => key))].flatMap((key) => {
    const [kind = "", name, ...more] = key.split(JOIN);

    return MADE.has(kind) && name !== undefined && more.length === 0
      ? [`${kind}.${name}`]
      : [];
  });

type NamesIn = (pieces: readonly Piece[]) => readonly string[];

/** The names in a format, in their order. */
export const namesIn: NamesIn = (pieces) =>
  pieces.flatMap((piece) => {
    if (piece.kind === "text") {
      return [];
    }

    return piece.kind === "name" ? [piece.name] : namesIn(piece.of);
  });

interface Scope {
  readonly isShown: (name: string) => boolean;
  readonly part: string | null;
  readonly say: (name: string) => readonly Span[];
  readonly style: (name: string) => string;
}

type Paint = (pieces: readonly Piece[], scope: Scope) => readonly Span[];

const STYLE_NAME = /\$(?:\{(?<long>[^{}]+)\}|(?<short>\w+))/gu;

const spansOf = (says: string, part: string | null) =>
  says === ""
    ? NO_SPANS
    : [
        {
          part,
          kind: "text",
          look: null,
          says: says.slice(0, MOST_LETTERS),
        } satisfies Span,
      ];

const painterOf = (toml: Toml) => {
  const palette = paletteOf(toml);
  let room = MOST_SPANS;

  const paint: Paint = (pieces, scope) =>
    pieces.flatMap((piece) => {
      if (piece.kind === "text" || piece.kind === "name") {
        const spans =
          piece.kind === "text"
            ? spansOf(piece.says, scope.part)
            : scope.say(piece.name);

        const taken = spans.slice(0, room);
        room -= taken.length;

        return taken;
      }

      if (piece.kind === "group") {
        return namesIn(piece.of).some(scope.isShown)
          ? paint(piece.of, scope)
          : [];
      }

      const style = piece.style.replaceAll(
        STYLE_NAME,
        (_, long?: string, short?: string) => scope.style(long ?? short ?? "")
      );

      const look = lookOf(style, palette);

      return paint(piece.of, scope).map((span) => ({
        ...span,
        look: span.look ?? look,
      }));
    });

  return paint;
};

const once = <Value>(make: (name: string) => Value) => {
  const made = new Map<string, Value>();

  return (name: string) => {
    const value = made.get(name) ?? make(name);
    made.set(name, value);

    return value;
  };
};

const boxOf = (name: string) =>
  ({ kind: "box", look: null, part: null, says: name }) satisfies Span;

const partsOf = (toml: Toml, session: Session, broken: Set<string>) => {
  const paint = painterOf(toml);

  const paintPart = (part: string) => {
    const known = MODULES.get(part);
    const reads = readsOf(toml, part);

    if (part === "fill") {
      const look = lookOf(reads.text("style", "bold black"), paletteOf(toml));
      const says = reads.text("symbol", ".").slice(0, MOST_LETTERS);

      return [{ look, part, says, kind: "fill" } satisfies Span];
    }

    if (known === undefined) {
      return [boxOf(part)];
    }

    const names = isOff(toml, part) ? null : known.names(reads, session);

    if (names === null) {
      return NO_SPANS;
    }

    const style = (name: string) => {
      const own = reads.text(name, known.styles[name] ?? "");
      const wins = name === "style" ? known.wins?.(session.code) : undefined;

      return wins === undefined ? own : reads.text(wins, own);
    };

    const drawn = (format: string, scope: Pick<Scope, "isShown" | "say">) => {
      const pieces = readFormat(format);

      if (pieces === null) {
        broken.add(part);
      }

      return paint(pieces ?? [], { ...scope, part, style });
    };

    const saidOf = (name: string) =>
      Object.hasOwn(names, name) ? (names[name] ?? "") : "";

    const isShown = (name: string) => {
      const said = saidOf(name);

      return said instanceof Object && said.isLoose === true
        ? namesIn(readFormat(said.format) ?? []).some(
            (inner) => say(inner).length > 0
          )
        : say(name).length > 0;
    };

    const inner = (name: string) => {
      const said = saidOf(name);

      return said instanceof Object && said.isLoose === true
        ? NO_SPANS
        : say(name);
    };

    const say: Scope["say"] = once((name) => {
      const said = saidOf(name);

      return said instanceof Object
        ? drawn(said.format, { say: inner, isShown: () => true })
        : spansOf(said, part);
    });

    const format =
      part === "line_break" ? "\n" : reads.text("format", known.format);

    return drawn(format, { isShown, say });
  };

  return once(paintPart);
};

const boxesIn = (spans: readonly Span[]) =>
  spans.flatMap(({ kind, says }) => (kind === "box" ? [says] : []));

const fewBoxes = (spans: readonly Span[]) => {
  const more = boxesIn(spans).length - MOST_BOXES;
  let seen = 0;

  return spans.flatMap((span) => {
    seen += Number(span.kind === "box");

    if (span.kind !== "box" || seen <= MOST_BOXES) {
      return [span];
    }

    return seen === MOST_BOXES + 1 ? [boxOf(`${more} more`)] : [];
  });
};

const settledAll = (spans: readonly Span[]) => {
  let before = PLAIN;

  return spans.map((span) => {
    const look = span.look === null ? null : settled(span.look, before);
    before = look ?? PLAIN;

    return { ...span, look };
  });
};

const linesOf = (spans: readonly Span[]) => {
  const lines: Span[][] = [[]];

  for (const span of spans) {
    for (const [index, says] of span.says.split("\n").entries()) {
      if (index > 0) {
        lines.push([]);
      }

      if (says !== "") {
        lines.at(-1)?.push({ ...span, says });
      }
    }
  }

  return lines.slice(0, MOST_LINES);
};

/**
 * Draws the prompt that Starship makes of `toml` at the moment `session` is of. It runs nothing. A
 * part it does not know is a box, and what a file repeats without end is cut.
 */
export const drawPrompt = (toml: Toml, session: Session) => {
  const broken = new Set<string>();
  const paint = painterOf(toml);
  const part = partsOf(toml, session, broken);

  const read = (key: "format" | "right_format", or: string) => {
    const pieces = readFormat(String(valueIn(toml, key) ?? or));

    if (pieces === null) {
      broken.add(key);
    }

    return pieces ?? [];
  };

  const [main, aside] = [read("format", "$all"), read("right_format", "")];
  const named = new Set(namesIn([...main, ...aside]));

  const all = once(() =>
    [...madeIn(toml), ...PARTS].flatMap((name) =>
      named.has(name) || named.has(name.split(".", 1)[0] ?? "")
        ? NO_SPANS
        : part(name)
    )
  );

  const say = (name: string) => (name === "all" ? all(name) : part(name));

  const painted = (pieces: readonly Piece[]) =>
    paint(pieces, {
      say,
      isShown: (name) => say(name).length > 0,
      part: null,
      style: () => "",
    });

  const [left, right] = [painted(main), painted(aside)];

  return {
    broken: [...broken],
    isApart: valueIn(toml, "add_newline") !== false,
    lines: linesOf(fewBoxes(settledAll(left))),
    odd: [...new Set(boxesIn([...left, ...right]))],
    right: linesOf(fewBoxes(settledAll(right))).flat(),
  } satisfies Drawn;
};
