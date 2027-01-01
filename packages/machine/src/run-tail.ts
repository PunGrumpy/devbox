// WARNING: the hub's page bundles this file, and the packages of the CLI are not installed there, so it imports nothing.

// WARNING: these are the words of packages/cli/src/machine/agree.ts, and the CLI's test page-copy.test.ts holds the two together.
const T3_RUNS_ON = "so T3 Code runs on as it was";

/** Whether a copy stopped because T3 Code has to restart there, with agent sessions open in it. */
export const waitsForRestart = (lines: readonly string[]) =>
  lines.some((line) => line.includes(T3_RUNS_ON));

// WARNING: `exitCodeOf` in packages/machine/src/output.ts writes an error and its hint like this, and page-copy.test.ts holds the two together.
const ERROR = "Error: ";
const HINT = "> ";

const sentence = (text: string) => {
  const said = `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

  return /[.!?]$/u.test(said) ? said : `${said}.`;
};

/**
 * Why a run stopped and what to do next, from the lines it printed, or null when it said nothing. The
 * first error is the reason: a run within a run ends with an error of its own that only says so.
 */
export const whyStopped = (lines: readonly string[]) => {
  const at = lines.findIndex((line) => line.startsWith(ERROR));
  const last = lines.findLast((line) => line.trim() !== "");
  const error = lines[at];

  if (error === undefined) {
    return last === undefined ? null : sentence(last);
  }

  const next = lines[at + 1] ?? "";

  return [
    sentence(error.slice(ERROR.length)),
    ...(next.startsWith(HINT) ? [sentence(next.slice(HINT.length))] : []),
  ].join(" ");
};
