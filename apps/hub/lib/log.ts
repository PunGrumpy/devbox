import type { Log } from "@/lib/install";

interface LogPiece {
  readonly found: boolean;
  readonly text: string;
}

/** One line of a log, cut where it holds what is wanted. */
export interface LogRow {
  readonly number: number;
  readonly pieces: readonly LogPiece[];
}

const SPECIAL = /[.*+?^${}()|[\]\\]/gu;

/** Every line the page holds of a log, the one still being written last. */
export const linesOf = ({ lines, live }: Log) =>
  live === null ? lines : [...lines, live];

const piecesOf = (text: string, wanted: RegExp) => {
  const pieces: LogPiece[] = [];
  let from = 0;

  for (const match of text.matchAll(wanted)) {
    if (match.index > from) {
      pieces.push({ found: false, text: text.slice(from, match.index) });
    }

    pieces.push({ found: true, text: match[0] });
    from = match.index + match[0].length;
  }

  if (pieces.length > 0 && from < text.length) {
    pieces.push({ found: false, text: text.slice(from) });
  }

  return pieces;
};

/**
 * The lines to show. With nothing to find that is every line. With something to find it is the
 * lines that hold it, in any case, each cut where it matches. A line keeps its number either way,
 * counted from the first line the machine wrote, so a found line can be found again in the whole.
 * A browser throws on a pattern of some 32,000 characters, and a paste may be one, so what is longer
 * than every line is never made a pattern.
 */
export const logRows = (log: Log, find: string) => {
  const numbered = linesOf(log).map((text, index) => ({
    number: log.dropped + index + 1,
    text,
  }));

  if (find === "") {
    return numbered.map(
      ({ number, text }) =>
        ({ number, pieces: [{ found: false, text }] }) satisfies LogRow
    );
  }

  if (numbered.every(({ text }) => text.length < find.length)) {
    return [];
  }

  const wanted = new RegExp(find.replaceAll(SPECIAL, String.raw`\$&`), "giu");

  return numbered.flatMap(({ number, text }) => {
    const pieces = piecesOf(text, wanted);

    return pieces.length === 0 ? [] : [{ number, pieces } satisfies LogRow];
  });
};

/** Whether two rows are the same line and mark the same parts of it. */
export const isSameRow = (one: LogRow, other: LogRow) =>
  one.number === other.number &&
  one.pieces.length === other.pieces.length &&
  one.pieces.every(
    ({ found, text }, at) =>
      found === other.pieces[at]?.found && text === other.pieces[at].text
  );

const lines = (count: number) => (count === 1 ? "1 line" : `${count} lines`);

/** How many lines the log has, and how many of them hold what the person is finding. */
export const lineCount = (shown: number, all: number, finding: boolean) =>
  finding ? `${shown} of ${lines(all)}` : lines(all);
