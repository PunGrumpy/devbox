/** A line of a change: taken away, added, or there before and after, with its number on each side. */
export interface DiffRow {
  readonly now: number | null;
  readonly sign: "+" | "-" | " ";
  readonly text: string;
  readonly was: number | null;
}

const MOST_STEPS = 4_000_000;
const MOST_APART = 1500;

/** The lines of a file. The line end at the end of the last one starts no line of its own. */
export const linesOf = (text: string) => {
  const lines = text.split("\n");

  return lines.at(-1) === "" ? lines.slice(0, -1) : lines;
};

const isDown = (reach: Int32Array, at: number) =>
  (reach[at - 1] ?? -1) < (reach[at + 1] ?? -1);

const searched = (was: Int32Array, now: Int32Array) => {
  const middle = MOST_APART + 1;
  const reach = new Int32Array(2 * middle + 1).fill(-1);
  const trace: Int32Array[] = [];
  let steps = 0;

  reach[middle + 1] = 0;

  for (let apart = 0; apart <= MOST_APART && steps < MOST_STEPS; apart += 1) {
    trace.push(reach.slice(middle - apart - 1, middle + apart + 2));

    for (let k = -apart; k <= apart; k += 2) {
      const from = isDown(reach, middle + k)
        ? (reach[middle + k + 1] ?? 0)
        : (reach[middle + k - 1] ?? 0) + 1;

      let x = from;

      while (x < was.length && x - k < now.length && was[x] === now[x - k]) {
        x += 1;
      }

      steps += x - from + 1;
      reach[middle + k] = x;

      if (x >= was.length && x - k >= now.length) {
        return trace;
      }
    }
  }

  return null;
};

type Pair = readonly [was: number, now: number];

const walkedBack = (trace: readonly Int32Array[], ends: Pair) => {
  const same: Pair[] = [];
  let [x, y] = ends;

  for (const [index, reach] of trace.toReversed().entries()) {
    const apart = trace.length - 1 - index;
    const k = x - y;
    const fromK = isDown(reach, apart + 1 + k) ? k + 1 : k - 1;
    const fromX = reach[apart + 1 + fromK] ?? 0;

    while (x > fromX && y > fromX - fromK) {
      x -= 1;
      y -= 1;
      same.push([x, y]);
    }

    [x, y] = [fromX, fromX - fromK];
  }

  return same.toReversed();
};

const numbered = (was: readonly string[], now: readonly string[]) => {
  const numbers = new Map<string, number>();

  return [was, now].map((lines) =>
    Int32Array.from(lines, (line) => {
      const number = numbers.get(line) ?? numbers.size;
      numbers.set(line, number);

      return number;
    })
  );
};

const sameIn = (was: readonly string[], now: readonly string[]) => {
  const [a = new Int32Array(), b = new Int32Array()] = numbered(was, now);
  const trace = searched(a, b);

  return trace === null ? [] : walkedBack(trace, [a.length, b.length]);
};

const headOf = (was: readonly string[], now: readonly string[]) => {
  const at = was.findIndex((line, index) => line !== now[index]);

  return at === -1 ? was.length : at;
};

const tailOf = (
  was: readonly string[],
  now: readonly string[],
  head: number
) => {
  const most = Math.min(was.length, now.length) - head;
  let tail = 0;

  while (tail < most && was.at(-1 - tail) === now.at(-1 - tail)) {
    tail += 1;
  }

  return tail;
};

/**
 * What changes from `was` to `now`, line by line, with as few lines as it takes. Two files that share
 * next to nothing are one taken away and one added.
 */
export const diffRows = (was: string, now: string) => {
  const [a, b] = [linesOf(was), linesOf(now)];
  const head = headOf(a, b);
  const tail = tailOf(a, b, head);

  const middle = sameIn(
    a.slice(head, a.length - tail),
    b.slice(head, b.length - tail)
  ).map(([x, y]) => [x + head, y + head] satisfies Pair);

  const pairs: Pair[] = [
    ...Array.from({ length: head }, (_, i) => [i, i] satisfies Pair),
    ...middle,
    ...Array.from(
      { length: tail },
      (_, i) => [a.length - tail + i, b.length - tail + i] satisfies Pair
    ),
    [a.length, b.length],
  ];

  const rows: DiffRow[] = [];
  let [x, y] = [0, 0];

  for (const [nextX, nextY] of pairs) {
    for (; x < nextX; x += 1) {
      rows.push({ now: null, sign: "-", text: a[x] ?? "", was: x + 1 });
    }

    for (; y < nextY; y += 1) {
      rows.push({ now: y + 1, sign: "+", text: b[y] ?? "", was: null });
    }

    if (x < a.length && y < b.length) {
      rows.push({ now: y + 1, sign: " ", text: a[x] ?? "", was: x + 1 });
    }

    [x, y] = [x + 1, y + 1];
  }

  return rows;
};

/** How many lines a change adds and takes away. */
export const countsOf = (rows: readonly DiffRow[]) => ({
  added: rows.filter(({ sign }) => sign === "+").length,
  removed: rows.filter(({ sign }) => sign === "-").length,
});

/** A run of lines to show, and how many the page leaves out above it. */
export interface Hunk {
  readonly rows: readonly DiffRow[];
  readonly skipped: number;
}

/** The lines of a change with `near` on each side of them, and what is left out between. */
export const hunksOf = (rows: readonly DiffRow[], near = 2) => {
  const hunks: { from: number; to: number }[] = [];

  for (const [at, { sign }] of rows.entries()) {
    if (sign === " ") {
      continue;
    }

    const last = hunks.at(-1);
    const from = Math.max(0, at - near);

    if (last !== undefined && from <= last.to + 1) {
      last.to = at + near + 1;
    } else {
      hunks.push({ from, to: at + near + 1 });
    }
  }

  return hunks.map(
    ({ from, to }, index) =>
      ({
        rows: rows.slice(from, to),
        skipped: from - Math.min(hunks[index - 1]?.to ?? 0, rows.length),
      }) satisfies Hunk
  );
};
