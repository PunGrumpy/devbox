import type { Log } from "@/lib/install";

/** A stretch of a line, and whether it is what the person is finding. */
export interface LogPiece {
  readonly found: boolean;
  readonly text: string;
}

/** One line to show, under the number it has in the whole log. */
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

  const wanted = new RegExp(find.replaceAll(SPECIAL, String.raw`\$&`), "giu");

  return numbered.flatMap(({ number, text }) => {
    const pieces = piecesOf(text, wanted);

    return pieces.length === 0 ? [] : [{ number, pieces } satisfies LogRow];
  });
};

/** Where a scroller stands: how far it has moved, and how tall its content and its window are. */
export interface Scrolled {
  readonly clientHeight: number;
  readonly scrollHeight: number;
  readonly scrollTop: number;
}

const FADE_REM = 2.5;

const FADE_OVER_PX = 48;

const fade = (hidden: number) =>
  `${Math.min(1, Math.max(0, hidden) / FADE_OVER_PX) * FADE_REM}rem`;

/**
 * How much of each edge of a scroller to fade: nothing at an edge with nothing behind it, growing
 * to the whole fade as more is hidden there.
 */
export const fadesOf = ({
  clientHeight,
  scrollHeight,
  scrollTop,
}: Scrolled) => ({
  end: fade(scrollHeight - clientHeight - scrollTop),
  start: fade(scrollTop),
});

const lines = (count: number) => (count === 1 ? "1 line" : `${count} lines`);

/** How many lines the log has, and how many of them hold what the person is finding. */
export const lineCount = (shown: number, all: number, finding: boolean) =>
  finding ? `${shown} of ${lines(all)}` : lines(all);
