import { MAX_FRAME_BYTES } from "@devbox/machine/wire.ts";

/** The most characters of one line of a log an answer carries. */
export const MAX_LINE_CHARS = 1000;

/**
 * The most bytes an answer, such as a log read's, takes inside the frame that carries it, which leaves
 * room in `MAX_FRAME_BYTES` for the frame's id, of up to 200 bytes, and its status.
 */
export const MAX_LOG_BYTES = MAX_FRAME_BYTES - 256;

/** The bytes `json` takes as a string inside the frame that carries it. */
export const inFrame = (json: string) =>
  new TextEncoder().encode(JSON.stringify(json)).length - 2;

const shortened = (line: string) => line.slice(0, MAX_LINE_CHARS);

/**
 * The newest of `lines`, as many as fit in `MAX_LOG_BYTES` with `around`, the answer's JSON with no
 * lines in it, each at most `MAX_LINE_CHARS` long, and whether any was left out or shortened. A line
 * costs its bytes as the frame carries them and one for the comma after it, which counts one comma
 * more than there is.
 */
export const fitted = (lines: readonly string[], around: string) => {
  const kept = lines.map(shortened);
  const costs = kept.map((line) => inFrame(JSON.stringify(line)) + 1);
  let bytes = inFrame(around);
  let from = 0;

  for (const cost of costs) {
    bytes += cost;
  }

  while (from < kept.length && bytes > MAX_LOG_BYTES) {
    bytes -= costs[from] ?? 0;
    from += 1;
  }

  return {
    lines: kept.slice(from),
    cut: from > 0 || kept.some((line, i) => line !== lines[i]),
  };
};
