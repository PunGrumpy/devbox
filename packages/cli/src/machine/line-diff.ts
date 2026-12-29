/** One line of a change: taken away, added, or there before and after. */
export interface DiffLine {
  readonly sign: "-" | "+" | " ";
  readonly text: string;
}

const MOST_CELLS = 1_000_000;

const linesOf = (text: string) => {
  const lines = text.split("\n");

  return lines.at(-1) === "" ? lines.slice(0, -1) : lines;
};

const signed = (sign: DiffLine["sign"], lines: readonly string[]) =>
  lines.map((text) => ({ sign, text }) satisfies DiffLine);

const longestFrom = (a: readonly string[], b: readonly string[]) => {
  const width = b.length + 1;
  const table = new Uint32Array((a.length + 1) * width);
  const at = (i: number, j: number) => table[i * width + j] ?? 0;

  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      table[i * width + j] =
        a[i] === b[j]
          ? at(i + 1, j + 1) + 1
          : Math.max(at(i + 1, j), at(i, j + 1));
    }
  }

  return at;
};

const between = (a: readonly string[], b: readonly string[]) => {
  if (a.length * b.length > MOST_CELLS) {
    return [...signed("-", a), ...signed("+", b)];
  }

  const at = longestFrom(a, b);
  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;

  while (i < a.length || j < b.length) {
    const [old, next] = [a[i], b[j]];

    if (old !== undefined && old === next) {
      lines.push({ sign: " ", text: old });
      i += 1;
      j += 1;
    } else if (
      old !== undefined &&
      (next === undefined || at(i + 1, j) >= at(i, j + 1))
    ) {
      lines.push({ sign: "-", text: old });
      i += 1;
    } else {
      lines.push({ sign: "+", text: next ?? "" });
      j += 1;
    }
  }

  return lines;
};

/** What changes from `was` to `text`, line by line. */
export const diffLines = (was: string, text: string) => {
  const a = linesOf(was);
  const b = linesOf(text);
  const most = Math.min(a.length, b.length);
  const differs = a.findIndex((line, i) => line !== b[i]);
  const start = Math.min(differs === -1 ? a.length : differs, most);

  const tail = a
    .slice(start)
    .toReversed()
    .findIndex((line, i) => line !== b[b.length - 1 - i]);

  const end = Math.min(tail === -1 ? most : tail, most - start);

  return [
    ...signed(" ", a.slice(0, start)),
    ...between(a.slice(start, a.length - end), b.slice(start, b.length - end)),
    ...signed(" ", a.slice(a.length - end)),
  ] satisfies readonly DiffLine[];
};
