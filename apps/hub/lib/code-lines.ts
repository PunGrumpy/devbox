const TAB = 4;
const WIDE_FROM = 0x11_00;

/** A line this long is drawn by the field alone, since a second copy of it would double each key press. */
export const LONGEST_COLORED = 5000;

const lettersIn = (line: string) => {
  let letters = 0;

  for (let at = 0; at < line.length; at += 1) {
    const code = line.codePointAt(at) ?? 0;

    if (code === 9) {
      letters += TAB;
    } else {
      letters += code < WIDE_FROM ? 1 : 2;
    }
  }

  return letters;
};

/** The lines of a text, and the room the longest of them takes in letters of one width. */
export const measured = (text: string) => {
  const lines = text.split("\n");
  let letters = 0;
  let longest = 0;

  for (const line of lines) {
    if (line.length * 2 > letters || line.includes("\t")) {
      letters = Math.max(letters, lettersIn(line));
    }

    longest = Math.max(longest, line.length);
  }

  return { letters, lines, isColored: longest <= LONGEST_COLORED };
};

/** Where line `line` of `text`, which counts from 1, starts and ends, with the line end after it. */
export const rangeOf = (text: string, line: number) => {
  let from = 0;

  for (let count = 1; count < line; count += 1) {
    const end = text.indexOf("\n", from);

    if (end === -1) {
      return { from: text.length, to: text.length };
    }

    from = end + 1;
  }

  const end = text.indexOf("\n", from);

  return { from, to: end === -1 ? text.length : end + 1 };
};
